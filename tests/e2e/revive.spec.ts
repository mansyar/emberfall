import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import {
  createDevRoom,
  joinDevRoom,
  pinClockWhilePaused,
  runLiveBurst,
  runSteppedBurst,
  steppedTimeoutMs,
} from './dev-fixtures';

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

/**
 * Sim-clock state (V-7 grace waits poll this). `phase` (0 = night, per
 * dev-fixtures `setLongClock`) is read together with `remainingMs`: the
 * server zeroes `remainingMs` outside night/dawn, so a drop-only condition
 * is unsatisfiable once the run has ended.
 */
async function nightClock(
  page: Page,
): Promise<{ readonly remainingMs: number; readonly phase: number }> {
  return page.evaluate(() => {
    const state = window.__emberfallDebug?.getDebugState();
    return { remainingMs: state?.remainingMs ?? Number.NaN, phase: state?.phase ?? Number.NaN };
  });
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
    // The second join clears the room pause; re-pause (confirmed) and pin the
    // clock while paused, leaving the room paused for the first burst.
    await joinDevRoom(bram, 'Bram', code, false, { invulnerable: true, pause: true });
    await pinClockWhilePaused(aria);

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
  // CI-derived budget (run 48966696158): passed CI at 96.0 s attempt 2;
  // cap = ceil5(1.5x96s).
  test.setTimeout(145_000);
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
    // Stepped clock (Phase 3): the down + bleedout drain run inside a
    // timescale-4 stepped burst (clock pinned at 3600 s while confirmed
    // paused first), so dawn cannot revive the player mid-proof however long
    // the wall polls take. Sim budget: a >=1,000 ms bleedout drop needs
    // >=2,000 ms sim inside the fire light (`revive.lightDrainFactor` 0.5;
    // full-speed drain outside the light needs only 1,000 ms), so the stepped
    // budget is 4,000 ms sim (2x the inside-light minimum, covering tick
    // rounding) = 1,000 ms wall at timescale 4, plus confirm/delivery
    // allowances via `steppedTimeoutMs`.
    await runSteppedBurst(
      aria,
      async () => {
        await aria.evaluate(() => window.__emberfallDebug?.down());
        await expect(aria.locator('#downed')).toBeVisible({ timeout: 15_000 });
        await expect(aria.locator('#downed-timer')).toHaveText(/^Bleedout \d+\.\ds$/);
        const readBleedout = async (): Promise<number> =>
          playerNamed(await debugPlayers(bram), 'Aria')?.bleedoutMs ?? Number.NaN;
        const before = await readBleedout();
        expect(Number.isNaN(before)).toBe(false);
        await expect
          .poll(readBleedout, { timeout: steppedTimeoutMs(4_000, 4) })
          .toBeLessThanOrEqual(before - 1_000);
        await expect
          .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.downed ?? false, {
            timeout: 15_000,
          })
          .toBe(true);
      },
      { simMs: 4_000, timeScale: 4, clockSeconds: 3600, fireHp: 100 },
    );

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
    // The hold, its server echo, and the movement proof run inside one
    // controlled burst at timescale 1 (clock pinned while paused), so the
    // 1.5 s channel and the position polls are sim-paced, not wall-paced;
    // the burst re-pauses on exit.
    await runLiveBurst(
      aria,
      async () => {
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
        // Hold the key until the movement condition itself is observed
        // (instead of a fixed hold), then release; the ≥10 px polls below
        // remain as the assertion.
        await aria.keyboard.down(key);
        try {
          await expect
            .poll(
              async () => {
                const x =
                  playerNamed(await debugPlayers(aria), 'Aria')?.x ?? Number.NEGATIVE_INFINITY;
                return key === 'd' ? x - startX : startX - x;
              },
              { timeout: 15_000 },
            )
            .toBeGreaterThanOrEqual(10);
        } finally {
          await aria.keyboard.up(key);
        }
        await expect
          .poll(
            async () => {
              const x =
                playerNamed(await debugPlayers(aria), 'Aria')?.x ?? Number.NEGATIVE_INFINITY;
              return key === 'd' ? x - startX : startX - x;
            },
            { timeout: 15_000 },
          )
          .toBeGreaterThanOrEqual(10);
      },
      { timeScale: 1, clockSeconds: 3600, fireHp: 100 },
    );

    // The server ignores a down report that races the revive grace window
    // (1,000 ms of sim time), so let it clear before the wipe. V-7: poll the
    // sim clock (night remainingMs) instead of a fixed 1200 ms wall sleep,
    // which races tick starvation (FLAKE-1 pattern); 15s rung per table (c).
    // The phase is read with remainingMs because the server zeroes
    // remainingMs outside night/dawn: if the run already ended unattended
    // during the revive proof above (fire died under load), the baseline
    // is remainingMs=0 in a non-night phase and a drop-only condition can
    // never pass — the grace wait is moot there (the #ended/summary
    // assertions below are the proof), so the poll is skipped. A mid-poll
    // phase exit also passes for the same reason. The pre-conversion fixed
    // sleep was end-state-agnostic; this preserves that property.
    const graceBaseline = await nightClock(aria);
    if (graceBaseline.phase === 0) {
      expect(Number.isFinite(graceBaseline.remainingMs)).toBe(true);
      // FR-5: non-passing samples return a diagnostic string carrying the
      // last observed sim state, so the poll timeout error surfaces
      // remainingMs/phase vs baseline as the received value. Returning
      // (not throwing) is deliberate: this Playwright version propagates a
      // callback throw immediately, failing the first not-yet-ready sample.
      // Pass semantics unchanged for a live night: previously NaN never
      // satisfied <= target; now a NaN phase/remainingMs is returned and
      // retried alike (the finite-phase guard only excludes missing state).
      // Stepped burst (Phase 3, no re-pin, so the baseline above stays the
      // reference): timescale set while paused, confirmed unpause, this poll,
      // confirmed re-pause. Sim budget: the 1,200 ms remainingMs drop needs
      // >=1,200 ms sim (remainingMs decrements 1:1 with sim ticks), so the
      // stepped budget is 2,400 ms sim (2x margin) = 600 ms wall at timescale
      // 4, plus confirm/delivery allowances via `steppedTimeoutMs`. The
      // 1,200 ms threshold still exceeds the 1,000 ms revive grace
      // (`REVIVE_STALE_REPORT_GRACE_MS`), so passing proves the grace window
      // cleared in sim time.
      await runSteppedBurst(
        aria,
        async () => {
          await expect
            .poll(
              async (): Promise<boolean | string> => {
                const observed = await nightClock(aria);
                if (
                  (Number.isFinite(observed.phase) && observed.phase !== 0) ||
                  observed.remainingMs <= graceBaseline.remainingMs - 1200
                ) {
                  return true;
                }
                return (
                  `V-7 revive-grace poll: remainingMs=${String(observed.remainingMs)} ` +
                  `phase=${String(observed.phase)} baselineMs=${String(graceBaseline.remainingMs)} ` +
                  `baselinePhase=${String(graceBaseline.phase)} ` +
                  `targetMs=${graceBaseline.remainingMs - 1200}`
                );
              },
              { timeout: steppedTimeoutMs(2_400, 4) },
            )
            .toBe(true);
        },
        { simMs: 2_400, timeScale: 4 },
      );
    }

    // Summary proof: every roster player down ends the run; only the reviver
    // is credited. Down the reviver first so the downed player can still report.
    // Stepped clock (Phase 3): the wipe runs inside a timescale-4 stepped
    // burst and stays running at the ended state (the run is over; nothing
    // re-pauses it). Sim budget: defeat is evaluated per sim tick
    // (`evaluateEnd`/`checkDefeat`), so 1,000 ms sim (20 ticks; 250 ms wall at
    // timescale 4, plus confirm/delivery allowances via `steppedTimeoutMs`)
    // covers the down reports reaching the server and the ended snapshot
    // coming back — no live waiting, and the 3,600 s pin still covers the
    // paused setup so dawn cannot race the wipe.
    //
    // Diagnosed hazard (Phase 3, run 2): if the run already ended unattended
    // during the revive proof above (fire died under load — the V-7 comment
    // anticipates exactly this), the wipe burst's clock pin would RESTART the
    // room (`setLongClock` restarts an ended run to pin a fresh night),
    // resetting combat stats, so the re-wiped summaries read Revives 0/0 and
    // the credit proof is lost. When the run is already ended, assert the
    // summaries directly: same surfaces, same expected values, no restart.
    const summaryClock = await nightClock(aria);
    // Only victory (2) / defeat (3) mean the run ended; dawn (1) must still
    // take the wipe burst below.
    const alreadyEnded =
      Number.isFinite(summaryClock.phase) && (summaryClock.phase === 2 || summaryClock.phase === 3);
    const expectSummaries = async (): Promise<void> => {
      // V-8: both clients' ended/summary waits observed-failed at 5s; they are
      // independent pages, so run them concurrently. Each wait keeps its
      // sim-derived budget (`steppedTimeoutMs`) rather than a flat rung.
      await Promise.all([
        expect(bram.locator('#ended')).toBeVisible({ timeout: steppedTimeoutMs(1_000, 4) }),
        expect(aria.locator('#ended')).toBeVisible({ timeout: steppedTimeoutMs(1_000, 4) }),
        expect(bram.locator('#ended-summary')).toContainText('Revives 1', {
          timeout: steppedTimeoutMs(1_000, 4),
        }),
        expect(aria.locator('#ended-summary')).toContainText('Revives 0', {
          timeout: steppedTimeoutMs(1_000, 4),
        }),
      ]);
    };
    if (alreadyEnded) {
      await expectSummaries();
    } else {
      await runSteppedBurst(
        aria,
        async () => {
          await bram.evaluate(() => window.__emberfallDebug?.down());
          await aria.evaluate(() => window.__emberfallDebug?.down());
          await expectSummaries();
        },
        { simMs: 1_000, timeScale: 4, clockSeconds: 3600, fireHp: 100, leaveRunning: true },
      );
    }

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
  // Phase-3 evidence budget: worst observed 23.6 s x2 headroom.
  test.setTimeout(48_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram } = duo;

  try {
    // The down and the Q ping run inside a controlled burst at timescale 1
    // (clock pinned at 3600 s while paused first), so the ping's server
    // cooldown and the toast reads are sim-paced; the burst re-pauses on exit.
    await runLiveBurst(
      aria,
      async () => {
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
      },
      { timeScale: 1, clockSeconds: 3600, fireHp: 100 },
    );

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});
