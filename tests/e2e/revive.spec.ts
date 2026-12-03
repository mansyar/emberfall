import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { createDevRoom, joinDevRoom } from './dev-fixtures';

interface DebugPlayer {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly downed: boolean;
  readonly self: boolean;
}

interface Duo {
  readonly aria: Page;
  readonly bram: Page;
  readonly contexts: readonly BrowserContext[];
}

async function debugPlayers(page: Page): Promise<DebugPlayer[]> {
  return page.evaluate(() => window.__emberfallDebug?.players() ?? []);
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
    const code = await createDevRoom(aria, 'Aria', false);
    await joinDevRoom(bram, 'Bram', code, false);

    for (const page of [aria, bram]) {
      await expect
        .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 5000 })
        .toBe(true);
      await page.evaluate(() => window.__emberfallDebug?.invulnerable());
      await expect(page.locator('.hud-roster-name')).toHaveCount(2, { timeout: 5000 });
    }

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
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram } = duo;

  try {
    // The local countdown is advanced by the page's frame loop; keep the page we
    // read it from in front so CI cannot throttle it behind the second client.
    await aria.bringToFront();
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
      .poll(() => distanceBetween(bram, 'Aria', 'Bram'), { timeout: 5000 })
      .toBeLessThanOrEqual(20);

    // Down proof: the local overlay counts down and Bram's snapshot agrees.
    await aria.evaluate(() => window.__emberfallDebug?.down());
    await expect(aria.locator('#downed')).toBeVisible({ timeout: 5000 });
    const timer = aria.locator('#downed-timer');
    await expect(timer).toHaveText(/^Bleedout \d+\.\ds$/);
    const readSeconds = async (): Promise<number> => {
      const label = (await timer.textContent()) ?? '';
      return Number(/^Bleedout (\d+\.\d)s$/.exec(label)?.[1] ?? Number.NaN);
    };
    const before = await readSeconds();
    expect(Number.isNaN(before)).toBe(false);
    // The label is frame-driven and only repaints when the frame loop runs, so
    // wait for the decrease instead of sampling twice inside a fixed window.
    await expect.poll(readSeconds, { timeout: 5000 }).toBeLessThan(before);
    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.downed ?? false, {
        timeout: 5000,
      })
      .toBe(true);

    // Revive proof: Bram holds E for the two-player 1.5 s channel. The channel
    // advances on frames, Pixi clamps deltaMS, and CI thins the background page,
    // so poll the result instead of releasing after a fixed wall-clock hold.
    await bram.bringToFront();
    await bram.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
    await bram.keyboard.down('e');
    try {
      await expect(aria.locator('#downed')).toBeHidden({ timeout: 15_000 });
    } finally {
      await bram.keyboard.up('e');
    }
    const hpLabel = (await aria.locator('#hp-label').textContent()) ?? '';
    const revivedHp = Number(/^HP (\d+)$/.exec(hpLabel)?.[1] ?? Number.NaN);
    expect(revivedHp).toBeGreaterThanOrEqual(50);
    // The server sends `revived` to the target and then broadcasts
    // `reviveBurst` to the room; the target keeps its personal toast.
    await expect(aria.locator('#hud-toast')).toHaveText(/Bram revived you — \d+ HP/, {
      timeout: 5000,
    });
    await expect
      .poll(async () => playerNamed(await debugPlayers(aria), 'Aria')?.downed ?? true, {
        timeout: 5000,
      })
      .toBe(false);
    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.downed ?? true, {
        timeout: 5000,
      })
      .toBe(false);

    // Movement proof: the revive restored input, not just health.
    await aria.bringToFront();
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
        { timeout: 5000 },
      )
      .toBeGreaterThanOrEqual(10);

    // The server ignores a down report that races the revive grace window, so
    // let it clear before the wipe.
    await aria.waitForTimeout(1_200);

    // Summary proof: every roster player down ends the run; only the reviver
    // is credited. Down the reviver first so the downed player can still report.
    await bram.evaluate(() => window.__emberfallDebug?.down());
    await aria.evaluate(() => window.__emberfallDebug?.down());
    await expect(bram.locator('#ended')).toBeVisible({ timeout: 5000 });
    await expect(aria.locator('#ended')).toBeVisible({ timeout: 5000 });
    await expect(bram.locator('#ended-summary')).toHaveText('Revives 1', { timeout: 5000 });
    await expect(aria.locator('#ended-summary')).toHaveText('Revives 0', { timeout: 5000 });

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
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram } = duo;

  try {
    await aria.bringToFront();
    await aria.evaluate(() => window.__emberfallDebug?.down());
    await expect(aria.locator('#downed')).toBeVisible({ timeout: 5000 });

    // The ping is only accepted once the server has the down report.
    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.downed ?? false, {
        timeout: 5000,
      })
      .toBe(true);

    await aria.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
    await aria.keyboard.press('q');

    for (const page of [aria, bram]) {
      await expect(page.locator('#hud-toast')).toHaveText(/needs help/, { timeout: 5000 });
    }

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});
