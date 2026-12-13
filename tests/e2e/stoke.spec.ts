import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import {
  createDevRoom,
  devVerb,
  joinDevRoom,
  pauseConfirmed,
  pinClockWhilePaused,
  runLiveBurst,
  unpauseConfirmed,
} from './dev-fixtures';

const FIRE_X = 640;
const FIRE_Y = 380;
const STOKE_RANGE_PX = 40;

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

/** The local avatar's distance from the fire, read from the interpolated debug roster. */
async function distanceToFire(page: Page): Promise<number> {
  const self = (await page.evaluate(() => window.__emberfallDebug?.players() ?? [])).find(
    (player: DebugPlayer) => player.self,
  );
  if (self === undefined) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.hypot(self.x - FIRE_X, self.y - FIRE_Y);
}

/**
 * Walks the local avatar onto the fire. A dev teleport only moves the server's
 * copy: the client keeps reporting its own position and snaps back, so real
 * movement is the only way to arm the stoke prompt.
 */
async function walkToFire(page: Page): Promise<void> {
  const self = (await page.evaluate(() => window.__emberfallDebug?.players() ?? [])).find(
    (player: DebugPlayer) => player.self,
  );
  if (self === undefined) {
    throw new Error('the local player is missing from the debug roster');
  }
  if ((await distanceToFire(page)) <= STOKE_RANGE_PX) {
    return;
  }

  const dx = FIRE_X - self.x;
  const dy = FIRE_Y - self.y;
  const keys: string[] = [];
  if (dy < 0) keys.push('w');
  if (dy > 0) keys.push('s');
  if (dx < 0) keys.push('a');
  if (dx > 0) keys.push('d');

  // The canvas must hold focus before any keyboard input reaches the game.
  await page.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
  try {
    for (const key of keys) {
      await page.keyboard.down(key);
    }
    // At ~150 px/s an 80 px walk needs well under a second locally; the
    // condition poll carries the 10s rung (T-1, table (c)) as its budget.
    // Expiry without reaching the fire throws instead of returning silently,
    // which hid starved walks behind the caller's later prompt assertion
    // (diagnostics defect) — preserved by the range re-check below.
    try {
      await expect
        .poll(() => distanceToFire(page), { timeout: 10_000, intervals: [100] })
        .toBeLessThanOrEqual(30);
    } catch {
      // Poll budget spent: fall through to the range re-check, which either
      // accepts the walk or throws the original diagnostic.
    }
    if ((await distanceToFire(page)) <= STOKE_RANGE_PX) {
      return;
    }
    throw new Error('walkToFire did not reach the fire within 10s');
  } finally {
    for (const key of keys) {
      await page.keyboard.up(key);
    }
  }
}

/** Charge in the latest snapshot, i.e. the server's view rather than the local gauge. */
async function flareCharge(page: Page): Promise<number> {
  return page.evaluate(() => window.__emberfallDebug?.getDebugState().flareCharge ?? Number.NaN);
}

/** Reads `Fire <hp>/<max>` from the HUD; a stale label parses as NaN and fails the poll. */
async function fireHp(page: Page): Promise<number> {
  const label = (await page.locator('#fire-label').textContent()) ?? '';
  return Number(/^Fire (\d+)\//.exec(label)?.[1] ?? Number.NaN);
}

/**
 * The dawn toast is transient. Record its text mutations before the skip so a
 * slow runner cannot miss it between two one-shot reads.
 */
async function recordToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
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
}

async function toastLog(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __toastLog?: string[] }).__toastLog ?? []);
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
    // The second active join clears the room pause; re-pause (confirmed)
    // before pinning the clock so no setup sim time burns, and leave the
    // room paused for the caller's first burst.
    await joinDevRoom(bram, 'Bram', code, false, { invulnerable: true, pause: true });
    await pinClockWhilePaused(aria);

    // T-6: roster convergence is a cross-client setup wait at the unified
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
 * AC-13 / AC-7 tier 2 / AC-8: a real 3 s hold at the fire reaches a full gauge,
 * the server credits it, and the dawn flare removes both Brutes and broadcasts
 * the same toast to every client. Each in-tier clear pays one ember, so two
 * Brutes at fire 40 heal exactly 10 and the toast reads `fire +10` on both.
 */
test('a real stoke hold clears heavies at dawn on both clients', async ({ browser }) => {
  // CI-derived budget (runs 48966696158/48970563384/48976841348/48979342864):
  // passes 60s/84s/96-102s; censored >106s x2 (48979342864 a2);
  // cap = ceil5(1.5x106s bound).
  test.setTimeout(160_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram } = duo;

  try {
    await recordToasts(aria);
    await recordToasts(bram);

    // Walk onto the fire inside a controlled burst: from the paused room the
    // clock is re-pinned at 3600 s (a late startCombat report can otherwise
    // reset a long night), the timescale is set to 1 while paused, and the
    // room is confirmed running only for the walk, then re-paused. The walk
    // itself is real held input from the spawn start: a dev teleport would
    // move only the server copy and snap back on the next client position
    // report, leaving the player a full 80 px away.
    await runLiveBurst(
      aria,
      async () => {
        await walkToFire(aria);
        await expect
          .poll(() => distanceToFire(aria), { timeout: 10_000 })
          .toBeLessThanOrEqual(STOKE_RANGE_PX);
        await expect(aria.locator('#stoke-prompt')).toBeVisible({ timeout: 10_000 });
        await expect(aria.locator('#stoke-prompt-text')).toHaveText('Hold E to stoke the fire', {
          timeout: 10_000,
        });
      },
      { timeScale: 1, clockSeconds: 3600, fireHp: 100 },
    );

    // The E channel bills on wall time, so the hold runs at timescale 1 with
    // the 3600 s pin held — dawn cannot interrupt it however long the wall
    // hold takes (frame throttling cannot slow the gauge). Release, then
    // wait for the server to echo the credited charge before ending the night.
    await unpauseConfirmed(aria, { timeScale: 1 });
    try {
      await aria.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
      await aria.keyboard.down('e');
      try {
        await expect(aria.locator('#flare-value')).toHaveText('100%', { timeout: 20_000 });
      } finally {
        await aria.keyboard.up('e');
      }
      await expect.poll(() => flareCharge(bram), { timeout: 10_000 }).toBe(100);
    } finally {
      await pauseConfirmed(aria);
    }

    // Freeze the wave and leave exactly two in-tier heavies for the flare, so
    // the cleared count cannot be inflated by the night's own spawns. The
    // room is confirmed paused (above) before every edit.
    await devVerb(aria, 'clear');
    await devVerb(aria, 'set fire - hp 40');
    await expect.poll(() => fireHp(aria), { timeout: 10_000 }).toBe(40);
    const before = await fireHp(aria);
    expect(Number.isFinite(before)).toBe(true);
    await devVerb(aria, 'spawn brute 2');

    // `skip` ends the night and resolves the flare; it is a dev verb, so the
    // paused clock is irrelevant here.
    await devVerb(aria, 'skip');

    const flareToast = /^Dawn flare: cleared 2 — fire \+10\.$/;
    await expect
      .poll(async () => (await toastLog(aria)).some((text) => flareToast.test(text)), {
        timeout: 15_000,
      })
      .toBe(true);
    await expect
      .poll(async () => (await toastLog(bram)).some((text) => flareToast.test(text)), {
        timeout: 15_000,
      })
      .toBe(true);
    // The two-Brute payout must land on the fire on top of the run's dawn heal.
    await expect.poll(() => fireHp(aria), { timeout: 10_000 }).toBeGreaterThanOrEqual(before + 10);
    // The charge is spent exactly once and the local gauge follows the snapshot.
    await expect.poll(() => flareCharge(aria), { timeout: 10_000 }).toBe(0);
    await expect
      .poll(async () => (await aria.locator('#flare-value').textContent())?.trim() ?? '', {
        timeout: 10_000,
      })
      .toBe('0%');

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});

/**
 * AC-7 tier 0: a sub-34 charge clears trash but must not pay for a Brute. With
 * the field reduced to one Brute and two Swarmlings, a `cleared 2` toast proves
 * the above-tier Brute was removed without entering the count or the heal.
 */
test('a sub-34 charge clears only trash and does not pay for a heavy', async ({ browser }) => {
  // CI-derived budget (runs 48966696158/48970563384/48976841348/48979342864):
  // passes 26.1s/34.8s/39.2s; censored >40s x2 (48979342864 a1);
  // cap = ceil5(1.5x40s bound).
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram } = duo;

  try {
    await recordToasts(aria);
    await recordToasts(bram);

    // Set up a deterministic field: no scripted spawns, one Brute above the
    // tier, two Swarmlings inside it, and a damaged fire to make the dawn heal
    // observable. The charge is set directly because this case is about tier
    // gating, not about the hold (which test 1 proves). Every edit is a dev
    // verb against the confirmed-paused room (the clock pin re-confirms it).
    await pinClockWhilePaused(aria);
    await devVerb(aria, 'clear');
    await devVerb(aria, 'spawn brute 1');
    await devVerb(aria, 'spawn swarmling 2');
    await devVerb(aria, 'set fire - hp 40');
    await expect.poll(() => fireHp(aria), { timeout: 10_000 }).toBe(40);
    const before = await fireHp(aria);
    expect(Number.isFinite(before)).toBe(true);
    await devVerb(aria, 'charge 20');
    await expect.poll(() => flareCharge(bram), { timeout: 10_000 }).toBe(20);

    await devVerb(aria, 'skip');

    // Two cleared, not three: the Brute is removed by dawn but pays nothing.
    const flareToast = /^Dawn flare: cleared 2 — fire \+10\.$/;
    await expect
      .poll(async () => (await toastLog(aria)).some((text) => flareToast.test(text)), {
        timeout: 15_000,
      })
      .toBe(true);
    await expect
      .poll(async () => (await toastLog(bram)).some((text) => flareToast.test(text)), {
        timeout: 15_000,
      })
      .toBe(true);
    await expect.poll(() => fireHp(aria), { timeout: 10_000 }).toBeGreaterThan(before);
    await expect.poll(() => flareCharge(aria), { timeout: 10_000 }).toBe(0);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});
