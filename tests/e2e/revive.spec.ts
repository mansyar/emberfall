import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { createDevRoom, joinDevRoom, setLongClock, setPaused } from './dev-fixtures';

interface DebugPlayer {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly downed: boolean;
  readonly self: boolean;
  readonly bleedoutMs: number;
}

interface Duo {
  readonly aria: Page;
  readonly bram: Page;
  readonly contexts: readonly BrowserContext[];
}

async function debugPlayers(page: Page): Promise<DebugPlayer[]> {
  return page.evaluate(() => window.__emberfallDebug?.players() ?? []);
}

/** Sim-clock milliseconds left in the night (V-7 grace waits poll this). */
async function remainingMs(page: Page): Promise<number> {
  return page.evaluate(() => window.__emberfallDebug?.getDebugState().remainingMs ?? Number.NaN);
}

function playerNamed(players: readonly DebugPlayer[], name: string): DebugPlayer | undefined {
  return players.find((player) => player.name === name);
}

/** Distance between two roster names as the given page's avatar sees them. */
async function distanceBetween(page: Page, first: string, second: string): Promise<number> {
  const players = await debugPlayers(page);
  const a = playerNamed(players, first);
  const b = playerNamed(players, second);
  if (a === undefined || b === undefined) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Loads both browsers before the room exists, then joins Aria and Bram. */
async function prepareDuo(browser: Browser, pageErrors: string[]): Promise<Duo> {
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });

  try {
    const aria = await contextA.newPage();
    const bram = await contextB.newPage();
    for (const page of [aria, bram]) {
      page.on('pageerror', (error) => pageErrors.push(error.message));
    }

    // `?dev=1` installs the debug hook and the dev console together, so both
    // `dev()` and the read-only helpers are available on either page.
    await Promise.all([aria.goto('/?dev=1'), bram.goto('/?dev=1')]);
    const code = await createDevRoom(aria, 'Aria', false, { invulnerable: true, pause: true });
    await joinDevRoom(bram, 'Bram', code, false, { invulnerable: true });
    // Pin the clock while paused, then resume with both clients at full HP.
    await setLongClock(aria);
    await setPaused(aria, false);

    // V-1: roster convergence is a cross-client setup wait at the unified
    // 15s rung, and the two pages wait concurrently.
    await Promise.all(
      [aria, bram].map((page) =>
        expect(page.locator('.hud-roster-name')).toHaveCount(2, { timeout: 15_000 }),
      ),
    );

    return { aria, bram, contexts: [contextA, contextB] };
  } catch (error) {
    await Promise.all([contextA.close(), contextB.close()]);
    throw error;
  }
}

async function closeDuo(duo: Duo): Promise<void> {
  // Two leaked WebGL pages starve the next spec's renderer.
  await Promise.all(duo.contexts.map((context) => context.close()));
}

/**
 * AC-13 / FR-1-FR-9: a downed player is found by an ally, revived at half HP,
 * and counted in the defeat summary. Two real clients, one room, no cheats
 * beyond the E2E-only invulnerability guard.
 */
test('a downed player is revived by an ally and the summary counts the revive', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram } = duo;

  try {
    // The local countdown is advanced by the page's frame loop; keep the page we
    // read it from in front so CI cannot throttle it behind the second client.
    // Both clients spawn on the fire, so they are already inside revive range.
    // The teleport keeps the check explicit and would fix a future offset.
    const ariaSeenByBram = playerNamed(await debugPlayers(bram), 'Aria');
    if (ariaSeenByBram === undefined) {
      throw new Error('Bram never saw Aria in the snapshot.');
    }
    const moved = await bram.evaluate(
      ({ x, y }) => window.__emberfallDebug?.dev?.(`teleport ${x + 8} ${y}`),
      { x: ariaSeenByBram.x, y: ariaSeenByBram.y },
    );
    expect(moved?.ok, moved?.error ?? 'the teleport dev verb was rejected').toBe(true);
    await expect
      .poll(() => distanceBetween(bram, 'Aria', 'Bram'), { timeout: 15_000 })
      .toBeLessThanOrEqual(20);

    // Down proof: the overlay appears and the server clock drains. Read the
    // remaining time from Bram's snapshot: the local label is frame-driven and
    // re-paints too slowly on a loaded runner for a fixed 500 ms sample.
    // A late startCombat report can reset the clock after the first pin; re-pin
    // immediately before the down so dawn cannot revive the player mid-proof.
    await setLongClock(aria);
    await aria.evaluate(() => window.__emberfallDebug?.down());
    await expect(aria.locator('#downed')).toBeVisible({ timeout: 15_000 });
    await expect(aria.locator('#downed-timer')).toHaveText(/^Bleedout \d+\.\ds$/);
    const readBleedout = async (): Promise<number> =>
      playerNamed(await debugPlayers(bram), 'Aria')?.bleedoutMs ?? Number.NaN;
    const before = await readBleedout();
    expect(Number.isNaN(before)).toBe(false);
    await expect.poll(readBleedout, { timeout: 10_000 }).toBeLessThan(before);
    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.downed ?? false, {
        timeout: 15_000,
      })
      .toBe(true);

    // Revive proof: Bram holds E for the two-player 1.5 s channel. The channel
    // advances on frames, Pixi clamps deltaMS, and CI thins the background page,
    // so poll the result instead of releasing after a fixed wall-clock hold.
    // The toast is transient, so record what it shows instead of sampling it.
    await aria.evaluate(() => {
      const toast = document.querySelector('#hud-toast');
      if (toast === null) {
        throw new Error('#hud-toast is missing');
      }
      const log: string[] = [];
      (window as unknown as { __toastLog?: string[] }).__toastLog = log;
      new MutationObserver(() => {
        const text = toast.textContent?.trim() ?? '';
        if (text !== '') {
          log.push(text);
        }
      }).observe(toast, { childList: true, characterData: true, subtree: true });
    });
    await bram.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
    await bram.keyboard.down('e');
    try {
      await expect(aria.locator('#downed')).toBeHidden({ timeout: 15_000 });
    } finally {
      await bram.keyboard.up('e');
    }
    // `#downed` hides from the `revived` handler, while `#hp-label` is written by the next
    // rendered frame, so a one-shot read can catch the pre-revive value.
    await expect
      .poll(
        async () => {
          const hpLabel = (await aria.locator('#hp-label').textContent()) ?? '';
          return Number(/^HP (\d+)$/.exec(hpLabel)?.[1] ?? Number.NaN);
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(50);
    // The server sends `revived` to the target and then broadcasts
    // `reviveBurst` to the room; the target keeps its personal toast.
    await expect
      .poll(
        () =>
          aria.evaluate(
            () =>
              (window as unknown as { __toastLog?: string[] }).__toastLog?.some((text) =>
                /Bram revived you/.test(text),
              ) ?? false,
          ),
        { timeout: 10_000 },
      )
      .toBe(true);
    await expect
      .poll(async () => playerNamed(await debugPlayers(aria), 'Aria')?.downed ?? true, {
        timeout: 15_000,
      })
      .toBe(false);
    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.downed ?? true, {
        timeout: 15_000,
      })
      .toBe(false);

    // Movement proof: the revive restored input, not just health.
    const startX = playerNamed(await debugPlayers(aria), 'Aria')?.x ?? Number.NaN;
    expect(Number.isFinite(startX)).toBe(true);
    await aria.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
    const key = startX > 640 ? 'a' : 'd';
    await aria.keyboard.down(key);
    await aria.waitForTimeout(300);
    await aria.keyboard.up(key);
    await expect
      .poll(
        async () => {
          const x = playerNamed(await debugPlayers(aria), 'Aria')?.x ?? Number.NEGATIVE_INFINITY;
          return key === 'd' ? x - startX : startX - x;
        },
        { timeout: 15_000 },
      )
      .toBeGreaterThanOrEqual(10);

    // The server ignores a down report that races the revive grace window
    // (1,000 ms of sim time), so let it clear before the wipe. V-7: poll the
    // sim clock (night remainingMs) instead of a fixed 1200 ms wall sleep,
    // which races tick starvation (FLAKE-1 pattern); 15s rung per table (c).
    const graceBaselineMs = await remainingMs(aria);
    expect(Number.isFinite(graceBaselineMs)).toBe(true);
    await expect
      .poll(() => remainingMs(aria), { timeout: 15_000 })
      .toBeLessThanOrEqual(graceBaselineMs - 1200);

    // Summary proof: every roster player down ends the run; only the reviver
    // is credited. Down the reviver first so the downed player can still report.
    await bram.evaluate(() => window.__emberfallDebug?.down());
    await aria.evaluate(() => window.__emberfallDebug?.down());
    // V-8: both clients' ended/summary waits observed-failed at 5s; they are
    // independent pages, so run them concurrently at the 15s rung.
    await Promise.all([
      expect(bram.locator('#ended')).toBeVisible({ timeout: 15_000 }),
      expect(aria.locator('#ended')).toBeVisible({ timeout: 15_000 }),
      expect(bram.locator('#ended-summary')).toContainText('Revives 1', { timeout: 15_000 }),
      expect(aria.locator('#ended-summary')).toContainText('Revives 0', { timeout: 15_000 }),
    ]);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});

/**
 * AC-8 / FR-8: a downed player's Q tap broadcasts one Help ping, and the same
 * event handler raises the toast on both clients. The marker itself is a Pixi
 * object; the server cooldown is covered by the integration suite and the 3 s
 * marker TTL by the `helpPingRemainingMs` unit test.
 */
test('a downed player Help ping reaches both clients', async ({ browser }) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram } = duo;

  try {
    await setLongClock(aria);
    await aria.evaluate(() => window.__emberfallDebug?.down());
    await expect(aria.locator('#downed')).toBeVisible({ timeout: 15_000 });

    // The ping is only accepted once the server has the down report.
    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.downed ?? false, {
        timeout: 15_000,
      })
      .toBe(true);

    await aria.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
    await aria.keyboard.press('q');

    for (const page of [aria, bram]) {
      await expect(page.locator('#hud-toast')).toHaveText(/needs help/, { timeout: 10_000 });
    }

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});
