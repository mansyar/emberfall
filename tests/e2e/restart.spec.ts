import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import {
  armInvulnerableWhilePaused,
  createDevRoom,
  devVerb,
  joinDevRoom,
  pinClockWhilePaused,
  rearmAfterRestartWhilePaused,
  runLiveBurst,
} from './dev-fixtures';

interface DebugPlayer {
  readonly id: string;
  readonly name: string;
  readonly downed: boolean;
  readonly self: boolean;
}

interface DebugState {
  readonly night: number;
  readonly phase: number;
  readonly remainingMs: number;
  readonly downed: boolean;
  readonly spectating: boolean;
  readonly camera: {
    readonly mode: 'follow' | 'fixed';
    readonly zoom: number;
  };
}

interface Duo {
  readonly aria: Page;
  readonly bram: Page;
  readonly contexts: readonly BrowserContext[];
  readonly code: string;
}

async function debugPlayers(page: Page): Promise<DebugPlayer[]> {
  return page.evaluate(() => window.__emberfallDebug?.players() ?? []);
}

async function debugState(page: Page): Promise<DebugState | null> {
  return page.evaluate(() => window.__emberfallDebug?.getDebugState() ?? null);
}

/**
 * Loads both browsers before the room exists, then joins Aria and Bram. The
 * per-page URLs let the camera test open the same room through the fixed-view
 * fallback on one client only.
 */
async function prepareDuo(
  browser: Browser,
  pageErrors: string[],
  urls: { readonly aria?: string; readonly bram?: string } = {},
): Promise<Duo> {
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });

  try {
    const aria = await contextA.newPage();
    const bram = await contextB.newPage();
    for (const page of [aria, bram]) {
      page.on('pageerror', (error) => pageErrors.push(error.message));
    }

    // `?dev=1` installs the debug hook and the dev console together, so both
    // `dev()` and the read-only helpers are available on either page. The
    // room is created paused and re-paused (confirmed) after the second join
    // clears the pause, so setup burns no sim time.
    await Promise.all([aria.goto(urls.aria ?? '/?dev=1'), bram.goto(urls.bram ?? '/?dev=1')]);
    const code = await createDevRoom(aria, 'Aria', false, { invulnerable: true, pause: true });
    await joinDevRoom(bram, 'Bram', code, false, { invulnerable: true, pause: true });

    // Contact damage would down a spectator before the scripted wipe; arm the
    // guard on both surfaces while confirmed paused, then pin the clock/fire.
    await armInvulnerableWhilePaused(aria, [aria, bram], { playerCount: 2 });
    await pinClockWhilePaused(aria, { fireHp: 100, invulnerablePlayerCount: 2 });

    // R-1: the two pages' roster waits run concurrently at the unified 15s
    // setup rung (S-rows/R-A). Snapshots flow while paused, so the roster
    // converges without unpausing.
    await Promise.all(
      [aria, bram].map((page) =>
        expect(page.locator('.hud-roster-name')).toHaveCount(2, { timeout: 15_000 }),
      ),
    );

    return { aria, bram, contexts: [contextA, contextB], code };
  } catch (error) {
    await Promise.all([contextA.close(), contextB.close()]);
    throw error;
  }
}

async function closeDuo(duo: Duo): Promise<void> {
  // Two leaked WebGL pages starve the next spec's renderer.
  await Promise.all(duo.contexts.map((context) => context.close()));
}

/** Downs both avatars; the last report ends the run and shows the defeat card. */
async function wipe(duo: Duo): Promise<void> {
  // The downs run inside a controlled burst at timescale 1 (clock/fire pinned
  // while paused first), so the run ends by scripted reports rather than by
  // whatever the wall clock happens to do. The burst stays running at the
  // ended state; the post-restart re-arm owns the pause from there.
  await runLiveBurst(
    duo.aria,
    async () => {
      // Client `down()` only flips local health; with server invulnerability
      // armed, the server ignores reported HP/downed pairs, so the wipe
      // also force-downs through the dev verb (server-side, deterministic).
      await duo.bram.evaluate(() => window.__emberfallDebug?.down());
      await duo.aria.evaluate(() => window.__emberfallDebug?.down());
      await devVerb(duo.bram, 'down');
      await devVerb(duo.aria, 'down');
      // Re-issue a down only for a player the SERVER still sees alive (read
      // through the teammate's view, whose roster entry is the server copy):
      // a single down claim can be dropped on a contended runner, which
      // otherwise leaves one client locally downed while the run never ends.
      const deadline = Date.now() + 60_000;
      for (;;) {
        const bramView = await debugPlayers(duo.bram);
        const ariaView = await debugPlayers(duo.aria);
        const ariaAlive = bramView.find((player) => player.name === 'Aria');
        const bramAlive = ariaView.find((player) => player.name === 'Bram');
        if (ariaAlive?.downed === true && bramAlive?.downed === true) break;
        if (Date.now() >= deadline) break;
        if (ariaAlive !== undefined && ariaAlive.downed !== true) {
          await duo.aria.evaluate(() => window.__emberfallDebug?.down());
          await devVerb(duo.aria, 'down');
        }
        if (bramAlive !== undefined && bramAlive.downed !== true) {
          await duo.bram.evaluate(() => window.__emberfallDebug?.down());
          await devVerb(duo.bram, 'down');
        }
        await duo.aria.waitForTimeout(500);
      }
      // R-2: the 15s restart-class budget observed-failed in CI; the 60s rung is
      // the one b20f6bc already applied in arenas (R-A). Both pages independently.
      await Promise.all(
        [duo.aria, duo.bram].map((page) =>
          expect(page.locator('#ended')).toBeVisible({ timeout: 60_000 }),
        ),
      );
    },
    { timeScale: 1, clockSeconds: 3600, fireHp: 100, leaveRunning: true },
  );
}

/**
 * AC-6 / AC-11: both clients leave the defeat card for a fresh night one in the
 * same room without a reload. HP is client-owned, so it is read from the HUD;
 * night and downed state come from the server snapshot behind the debug state.
 */
async function expectFreshRun(duo: Duo): Promise<void> {
  // R-3: the two pages' fresh-run chains are independent, so they run
  // concurrently (Promise.all) instead of summing sequentially. The 15s
  // restart-class budgets observed-failed in CI (the HP assertion failed at
  // 60s in arenas), so every explicit poll here takes the 60s rung (R-A);
  // the per-page chain stays sequential within a page.
  const expectFreshRunOnPage = async (page: Page): Promise<void> => {
    await expect(page.locator('#ended')).toBeHidden({ timeout: 60_000 });
    await expect(page.locator('#victory')).toBeHidden();
    await expect(page.locator('#night-label')).toHaveText(/^Night 1$/, { timeout: 60_000 });
    await expect(page.locator('#hp-label')).toHaveText('HP 100', { timeout: 60_000 });
    await expect(page.locator('#room-code-display')).toHaveText(duo.code);

    await expect
      .poll(async () => (await debugState(page))?.night ?? -1, { timeout: 60_000 })
      .toBe(1);
    await expect
      .poll(
        async () => {
          const players = await debugPlayers(page);
          return players.length === 2 && players.every((player) => !player.downed);
        },
        { timeout: 60_000 },
      )
      .toBe(true);

    const state = await debugState(page);
    expect(state?.downed).toBe(false);
    expect(state?.spectating).toBe(false);

    // The restart re-used the live renderer: the canvas never unmounted.
    const canvas = await page.locator('.playfield-canvas').boundingBox();
    expect(canvas?.width ?? 0).toBeGreaterThan(0);
    expect(canvas?.height ?? 0).toBeGreaterThan(0);
  };
  await Promise.all([expectFreshRunOnPage(duo.aria), expectFreshRunOnPage(duo.bram)]);
}

/**
 * AC-6 / AC-11: a wipe ends the run on both clients, one player restarts from
 * the defeat card, and both land on night one at full HP in the same room.
 */
test('a wipe restarts in place on both clients with the same room code', async ({ browser }) => {
  test.setTimeout(360_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram, code } = duo;

  try {
    for (const page of [aria, bram]) {
      await expect(page.locator('#room-code-display')).toHaveText(code);
    }

    await wipe(duo);
    for (const page of [aria, bram]) {
      await expect(page.locator('#ended-summary')).toBeVisible();
    }

    // Only one client asks; the reset is room-wide and the room code survives.
    await aria.locator('#ended-restart').click();
    // The restart resets pause/timescale/players; re-arm both invuln surfaces
    // while confirmed paused and re-pin before any fresh-run read.
    await rearmAfterRestartWhilePaused({
      controlPage: aria,
      pages: [aria, bram],
      clockSeconds: 3600,
      fireHp: 100,
      playerCount: 2,
    });
    await expectFreshRun(duo);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});

/**
 * AC-8 / AC-11: Back to lobby runs after a restart, not from a page reload. The
 * caller returns to the lobby with the room code cleared while the teammate
 * stays in the room and sees the smaller roster.
 */
test('Back to lobby returns the caller to the lobby and shrinks the roster', async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram, code } = duo;

  try {
    await wipe(duo);
    await aria.locator('#ended-restart').click();
    // The restart resets pause/timescale/players; re-arm both invuln surfaces
    // while confirmed paused and re-pin before any fresh-run read.
    await rearmAfterRestartWhilePaused({
      controlPage: aria,
      pages: [aria, bram],
      clockSeconds: 3600,
      fireHp: 100,
      playerCount: 2,
    });
    await expectFreshRun(duo);

    // A restart arms the 1,000 ms stale-report grace for every roster player so
    // an in-flight down cannot re-down anyone (FLAKE-1: the grace is sim time,
    // so a fixed wall-clock sleep races tick starvation). Poll the sim clock
    // instead: the night's remainingMs must drop a full grace window past the
    // baseline read here, which proves at least 1,000 ms of sim time elapsed
    // since the restart (R-6, 60s rung per table (c)).
    // Phase is read with remainingMs (identical treatment to revive V-7):
    // the server zeroes remainingMs outside night/dawn, so a drop-only
    // condition is unsatisfiable once the run has ended. Latent here (this
    // runs on a fresh restarted night), but the exit keeps the poll honest:
    // a non-night baseline skips the wait, and a mid-poll phase exit passes.
    const baselineState = await debugState(aria);
    const graceBaselineMs = baselineState?.remainingMs;
    const graceBaselinePhase = baselineState?.phase;
    if (graceBaselinePhase === 0) {
      expect(Number.isFinite(graceBaselineMs)).toBe(true);
      // The drop is proven inside a controlled burst at timescale 1 (no
      // re-pin, so the baseline above stays the reference): the helper sets
      // the timescale while paused, unpauses confirmed, and re-pauses after
      // the poll, so the grace window is sim time by construction here too.
      await runLiveBurst(
        aria,
        async () => {
          await expect
            .poll(
              async (): Promise<boolean | string> => {
                const observed = await debugState(aria);
                const observedMs = observed?.remainingMs;
                const observedPhase = observed?.phase;
                if (
                  (observedPhase !== undefined && observedPhase !== 0) ||
                  (observedMs !== undefined && observedMs <= (graceBaselineMs ?? 0) - 1000)
                ) {
                  return true;
                }
                return (
                  `R-6 restart-grace poll: remainingMs=${String(observedMs)} ` +
                  `phase=${String(observedPhase)} baselineMs=${String(graceBaselineMs)} ` +
                  `baselinePhase=${String(graceBaselinePhase)} ` +
                  `targetMs=${(graceBaselineMs ?? 0) - 1000}`
                );
              },
              { timeout: 60_000 },
            )
            .toBe(true);
        },
        { timeScale: 1 },
      );
    }
    await wipe(duo);

    await aria.locator('#ended-lobby').click();

    await expect(aria.locator('#lobby')).toBeVisible({ timeout: 60_000 });
    await expect(aria.locator('#game')).toBeHidden({ timeout: 60_000 });
    await expect(aria.locator('#room-code')).toHaveValue('');
    await expect(aria.locator('#ended')).toBeHidden();

    // Bram keeps playing alone: the server broadcast the one-player roster.
    await expect(bram.locator('.hud-roster-name')).toHaveCount(1, { timeout: 60_000 });
    await expect(bram.locator('#room-code-display')).toHaveText(code);
    await expect(bram.locator('#ended')).toBeVisible();

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});

/**
 * AC-12 (runtime half): the default view follows at the shipping zoom and
 * `?camera=fixed` restores the shipped 1280x720 view. Presentation only: the
 * same room and gameplay values serve both pages.
 */
test('the camera reports follow by default and the fixed fallback on demand', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors, {
    aria: '/?dev=1&camera=fixed',
    bram: '/?dev=1',
  });

  try {
    // R-9: the two clients' camera polls are independent and take the 15s
    // failed-class rung; mode and zoom on one page run concurrently too.
    await Promise.all([
      expect
        .poll(async () => (await debugState(duo.aria))?.camera.mode ?? '', { timeout: 15_000 })
        .toBe('fixed'),
      expect
        .poll(async () => (await debugState(duo.aria))?.camera.zoom ?? 0, { timeout: 15_000 })
        .toBe(1),
      expect
        .poll(async () => (await debugState(duo.bram))?.camera.mode ?? '', { timeout: 15_000 })
        .toBe('follow'),
      expect
        .poll(async () => (await debugState(duo.bram))?.camera.zoom ?? 0, { timeout: 15_000 })
        .toBe(1.75),
    ]);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});
