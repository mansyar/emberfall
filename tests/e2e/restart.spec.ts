import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { createDevRoom, joinDevRoom } from './dev-fixtures';

interface DebugPlayer {
  readonly id: string;
  readonly name: string;
  readonly downed: boolean;
  readonly self: boolean;
}

interface DebugState {
  readonly night: number;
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
    // `dev()` and the read-only helpers are available on either page.
    await Promise.all([aria.goto(urls.aria ?? '/?dev=1'), bram.goto(urls.bram ?? '/?dev=1')]);
    const code = await createDevRoom(aria, 'Aria', false);
    await joinDevRoom(bram, 'Bram', code, false);

    for (const page of [aria, bram]) {
      await expect
        .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 5000 })
        .toBe(true);
      // Contact damage would down a spectator before the scripted wipe; the
      // guard is the same E2E-only switch the other two-client specs use.
      await page.evaluate(() => window.__emberfallDebug?.invulnerable());
      await expect(page.locator('.hud-roster-name')).toHaveCount(2, { timeout: 5000 });
    }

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
  await duo.bram.evaluate(() => window.__emberfallDebug?.down());
  await duo.aria.evaluate(() => window.__emberfallDebug?.down());
  for (const page of [duo.aria, duo.bram]) {
    await expect(page.locator('#ended')).toBeVisible({ timeout: 15_000 });
  }
}

/**
 * AC-6 / AC-11: both clients leave the defeat card for a fresh night one in the
 * same room without a reload. HP is client-owned, so it is read from the HUD;
 * night and downed state come from the server snapshot behind the debug state.
 */
async function expectFreshRun(duo: Duo): Promise<void> {
  for (const page of [duo.aria, duo.bram]) {
    await expect(page.locator('#ended')).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('#victory')).toBeHidden();
    await expect(page.locator('#night-label')).toHaveText(/^Night 1$/, { timeout: 15_000 });
    await expect(page.locator('#hp-label')).toHaveText('HP 100', { timeout: 15_000 });
    await expect(page.locator('#room-code-display')).toHaveText(duo.code);

    await expect
      .poll(async () => (await debugState(page))?.night ?? -1, { timeout: 15_000 })
      .toBe(1);
    await expect
      .poll(
        async () => {
          const players = await debugPlayers(page);
          return players.length === 2 && players.every((player) => !player.downed);
        },
        { timeout: 15_000 },
      )
      .toBe(true);

    const state = await debugState(page);
    expect(state?.downed).toBe(false);
    expect(state?.spectating).toBe(false);

    // The restart re-used the live renderer: the canvas never unmounted.
    const canvas = await page.locator('.playfield-canvas').boundingBox();
    expect(canvas?.width ?? 0).toBeGreaterThan(0);
    expect(canvas?.height ?? 0).toBeGreaterThan(0);
  }
}

/**
 * AC-6 / AC-11: a wipe ends the run on both clients, one player restarts from
 * the defeat card, and both land on night one at full HP in the same room.
 */
test('a wipe restarts in place on both clients with the same room code', async ({ browser }) => {
  test.setTimeout(90_000);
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
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors);
  const { aria, bram, code } = duo;

  try {
    await wipe(duo);
    await aria.locator('#ended-restart').click();
    await expectFreshRun(duo);

    // A restart arms the 1,000 ms stale-report grace for every roster player so
    // an in-flight down cannot re-down anyone. Let it pass, then wipe the fresh
    // run for a real second defeat (tested server-side in restart-leave.test.ts).
    await aria.waitForTimeout(1_300);
    await wipe(duo);

    await aria.locator('#ended-lobby').click();

    await expect(aria.locator('#lobby')).toBeVisible({ timeout: 15_000 });
    await expect(aria.locator('#game')).toBeHidden({ timeout: 15_000 });
    await expect(aria.locator('#room-code')).toHaveValue('');
    await expect(aria.locator('#ended')).toBeHidden();

    // Bram keeps playing alone: the server broadcast the one-player roster.
    await expect(bram.locator('.hud-roster-name')).toHaveCount(1, { timeout: 15_000 });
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
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  const duo = await prepareDuo(browser, pageErrors, {
    aria: '/?dev=1&camera=fixed',
    bram: '/?dev=1',
  });

  try {
    await expect
      .poll(async () => (await debugState(duo.aria))?.camera.mode ?? '', { timeout: 5000 })
      .toBe('fixed');
    await expect
      .poll(async () => (await debugState(duo.aria))?.camera.zoom ?? 0, { timeout: 5000 })
      .toBe(1);

    await expect
      .poll(async () => (await debugState(duo.bram))?.camera.mode ?? '', { timeout: 5000 })
      .toBe('follow');
    await expect
      .poll(async () => (await debugState(duo.bram))?.camera.zoom ?? 0, { timeout: 5000 })
      .toBe(1.75);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});
