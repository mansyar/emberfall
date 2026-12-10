import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { decodeMessage } from '@emberfall/shared';

import { joinDevRoom, makeInvulnerable, setLongClock, setPaused } from './dev-fixtures';

/**
 * Two-client arena proof (FR-10/AC-6/AC-7): the room creator picks an arena in
 * the lobby picker, a second client joins by code, and both clients must play
 * on that arena. Arena identity and hazards are asserted on the binary
 * snapshots each client actually receives (decoded with the shared codec);
 * obstacle identity is asserted with movement probes against the debug hook,
 * the same client-observable state the smoke spec uses for movement.
 *
 * Spawn is (640, 460) on every arena (SET_CENTER offsets in run-controller):
 * - chapel broken pews {x:550, y:490, w:180, h:32} block a southbound avatar
 *   at y ~= 484, while the campsite south obstacle (top y:610) lets it pass.
 * - pond west pine {x:120, y:300, w:60, h:90} blocks a westbound avatar at
 *   x ~= 186 once the avatar is steered into the pine's y-band.
 */

interface SnapshotCapture {
  /** Newest snapshot arena id seen by this client, if any snapshot decoded. */
  lastArenaId: string | undefined;
  /** `<kind>:<phase>` keys for every hazard entry seen in snapshots. */
  hazardsSeen: Set<string>;
  /** Last thin-ice radiusPx seen (0 when no thin-ice hazard was decoded). */
  thinIceRadiusPx: number;
}

function newCapture(): SnapshotCapture {
  return { lastArenaId: undefined, hazardsSeen: new Set(), thinIceRadiusPx: 0 };
}

/**
 * Records the arena id and hazard entries of every binary snapshot delivered
 * to this page. Playwright auto-forwards server frames unless the server-side
 * route sets `onMessage`; registering one opts into manual forwarding, so the
 * handler sends each frame on to the page unchanged after decoding it.
 */
async function installSnapshotCapture(page: Page, capture: SnapshotCapture): Promise<void> {
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (route) => {
      const server = route.connectToServer();
      server.onMessage((message) => {
        route.send(message);
        if (typeof message === 'string') return;
        const decoded = decodeMessage(message);
        if (!decoded.ok || decoded.message.type !== 'snapshot') return;
        const snapshot = decoded.message;
        if (snapshot.arenaId !== undefined) capture.lastArenaId = snapshot.arenaId;
        for (const hazard of snapshot.hazards ?? []) {
          capture.hazardsSeen.add(`${hazard.kind}:${hazard.phase}`);
          if (hazard.kind === 'thinIce') capture.thinIceRadiusPx = hazard.radiusPx;
        }
      });
    },
  );
}

interface Duo {
  readonly context: BrowserContext;
  readonly aria: Page;
  readonly bram: Page;
  readonly ariaCapture: SnapshotCapture;
  readonly bramCapture: SnapshotCapture;
  readonly pageErrors: string[];
  readonly code: string;
}

/** Creates a room on `aria` (optionally via the arena picker) and joins `bram`. */
async function prepareDuo(
  browser: import('@playwright/test').Browser,
  arena: 'campsite' | 'chapel' | 'pond' | undefined,
): Promise<Duo> {
  const context = await browser.newContext();
  const aria = await context.newPage();
  const bram = await context.newPage();
  const ariaCapture = newCapture();
  const bramCapture = newCapture();
  const pageErrors: string[] = [];
  aria.on('pageerror', (error) => pageErrors.push(`aria: ${error.message}`));
  bram.on('pageerror', (error) => pageErrors.push(`bram: ${error.message}`));

  await installSnapshotCapture(aria, ariaCapture);
  await installSnapshotCapture(bram, bramCapture);

  // Both clients load the lobby before either creates, so Bram never waits on
  // a cold page while Aria's room ticks unattended (restart.spec pattern).
  await aria.goto('/?dev=1');
  await bram.goto('/?dev=1');

  await aria.getByLabel('Name').fill('Aria');
  if (arena !== undefined) {
    await aria.locator('#arena-select').selectOption(arena);
  }
  await aria.getByRole('button', { name: 'Create room' }).click();
  await makeInvulnerable(aria);
  await expect(aria.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });
  const code = (await aria.locator('#room-code-display').textContent())?.trim() ?? '';
  expect(code).toMatch(/^[A-Z2-9]{4}$/);

  await joinDevRoom(bram, 'Bram', code, false, { invulnerable: true });
  await setLongClock(aria);

  await Promise.all([
    expect(aria.locator('.hud-roster-name')).toHaveCount(2),
    expect(bram.locator('.hud-roster-name')).toHaveCount(2),
  ]);

  return { context, aria, bram, ariaCapture, bramCapture, pageErrors, code };
}

async function closeDuo(duo: Duo): Promise<void> {
  // Two leaked WebGL pages starve the next spec's renderer.
  await duo.context.close().catch(() => undefined);
}

async function selfPosition(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const self = window.__emberfallDebug?.players().find((player) => player.self);
    return { x: self?.x ?? Number.NaN, y: self?.y ?? Number.NaN };
  });
}

async function focusCanvas(page: Page): Promise<void> {
  await page.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
}

/**
 * Keep-run-alive (rework 2): restore the shared fire to full HP via the
 * programmatic dev verb (`set fire - hp 100`, the same debug channel
 * `setLongClock` uses for `clock`). Sim clocks run in real time while a
 * slow CI runner stretches wall-clock phases between probes, so enemies
 * can drain the unattended fire to an ended run mid-probe (`#ended` then
 * intercepts canvas clicks). Called only between phases / before probe
 * sequences — never while a movement hold is being driven — and paired
 * with a pause/unpause around the between-probe waits. This changes no
 * assertion: probes still prove real movement against real obstacles on a
 * live run.
 */
async function stokeFireFull(page: Page): Promise<void> {
  const result = await page.evaluate(async () =>
    window.__emberfallDebug?.dev?.('set fire - hp 100'),
  );
  expect(result?.ok, result?.error ?? 'set fire - hp 100 was rejected').toBe(true);
}

/**
 * Arms server-side invulnerability for the calling player via the dev
 * `invuln on` verb. This is distinct from `makeInvulnerable` (the client
 * debug hook sets only a client-local damage gate that `DebugState` does
 * not expose and the server never sees); the dev verb sets the server
 * player's `invulnerable` flag, which is what `pausedWithInvulnerableRoster`
 * below confirms.
 */
async function armServerInvulnerable(page: Page): Promise<void> {
  const result = await page.evaluate(async () => window.__emberfallDebug?.dev?.('invuln on'));
  expect(result?.ok, result?.error ?? 'invuln on was rejected').toBe(true);
}

/**
 * Rework 3 confirmation: the server dev `state` verb's data carries both
 * `paused` and per-player `invulnerable` (`stateData` in server/src/dev.ts),
 * so one read proves the pause handshake and the re-arm actually landed
 * server-side. The client `DebugState` exposes neither flag.
 */
async function pausedWithInvulnerableRoster(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const result = await window.__emberfallDebug?.dev?.('state');
    const data = result?.data as
      | {
          readonly paused?: boolean;
          readonly players?: ReadonlyArray<{ readonly invulnerable?: boolean }>;
        }
      | undefined;
    return (
      data?.paused === true &&
      data.players !== undefined &&
      data.players.length === 2 &&
      data.players.every((player) => player.invulnerable === true)
    );
  });
}

/**
 * Holds a movement key until the avatar stops moving (two consecutive
 * position polls within 1px on y, past `minY`), or the deadline passes.
 * A-4/A-5: this replaces the fixed 1400ms hold + 250ms settle sleeps, which
 * travelled less on a slow runner; movement is now proven by position.
 */
async function holdKeyUntilStalled(
  page: Page,
  key: string,
  minY: number,
  timeoutMs: number,
): Promise<{ x: number; y: number }> {
  await focusCanvas(page);
  await page.keyboard.down(key);
  try {
    const deadline = Date.now() + timeoutMs;
    let pos = await selfPosition(page);
    let stalledPolls = 0;
    while (Date.now() < deadline && stalledPolls < 2) {
      await page.waitForTimeout(150);
      const next = await selfPosition(page);
      if (pos.y > minY && Math.abs(next.y - pos.y) < 1) {
        stalledPolls += 1;
      } else {
        stalledPolls = 0;
      }
      pos = next;
    }
    return pos;
  } finally {
    await page.keyboard.up(key);
  }
}

/** Holds a movement key until the avatar position satisfies `reached`. */
async function holdKeyUntil(
  page: Page,
  key: string,
  reached: (pos: { x: number; y: number }) => boolean,
  timeoutMs: number,
): Promise<{ x: number; y: number }> {
  await focusCanvas(page);
  await page.keyboard.down(key);
  try {
    const deadline = Date.now() + timeoutMs;
    let pos = await selfPosition(page);
    while (!reached(pos) && Date.now() < deadline) {
      await page.waitForTimeout(150);
      pos = await selfPosition(page);
    }
    return pos;
  } finally {
    await page.keyboard.up(key);
  }
}

/**
 * Chapel pews probe: from spawn (640, 460) a southbound avatar stops against
 * the broken-pews rectangle (top edge y:490, avatar radius 6) instead of
 * travelling on. On the campsite the same hold sails past y:540.
 */
async function expectBlockedByChapelPews(page: Page): Promise<void> {
  const start = await selfPosition(page);
  expect(start.y).toBeGreaterThan(430);
  expect(start.y).toBeLessThan(490);
  const end = await holdKeyUntilStalled(page, 's', 465, 9000);
  expect(end.y).toBeGreaterThan(465);
  expect(end.y).toBeLessThan(496);
}

/** Campsite probe: the same southbound steer from spawn must travel freely. */
async function expectFreeSouthOnCampsite(page: Page): Promise<void> {
  const start = await selfPosition(page);
  expect(start.y).toBeGreaterThan(430);
  expect(start.y).toBeLessThan(490);
  // Poll-based hold: a fixed wall-clock hold travels less on a slow runner
  // (fewer rendered frames per second), so keep steering south until the
  // avatar actually clears y:540 instead of asserting after 1400ms.
  const end = await holdKeyUntil(page, 's', (pos) => pos.y > 540, 9000);
  expect(end.y).toBeGreaterThan(540);
}

/**
 * Pond west-pine probe: steer north into the pine's y-band (300..390), then
 * west until the frozen pine (x:120..180) blocks the avatar at x ~= 186.
 * Enemy contact can shove the avatar out of line, so allow a few re-steers.
 */
async function expectBlockedByPondPine(page: Page): Promise<void> {
  let end = await selfPosition(page);
  // Keep-run-alive (rework 2): the same unattended-run exposure as the
  // chapel probes, but worse — up to four live steering rounds. Stoke the
  // fire full before the sequence, and between rounds pause (test-side
  // waits then cost no sim/fire time), re-pin the long clock (the 300s pin
  // from prepareDuo itself expires under stretched wall-clock rounds —
  // dawn ends the run mid-probe), stoke, and unpause before driving again.
  // Never paused during a hold, so movement proofs stay real.
  await stokeFireFull(page);
  for (let round = 0; round < 4; round += 1) {
    end = await holdKeyUntil(page, 'w', (pos) => pos.y <= 355, 15_000);
    if (end.y > 385) {
      end = await holdKeyUntil(page, 'w', (pos) => pos.y <= 365, 15_000);
    } else if (end.y < 320) {
      end = await holdKeyUntil(page, 's', (pos) => pos.y >= 335, 15_000);
    }
    end = await holdKeyUntil(page, 'a', (pos) => pos.x <= 198, 20_000);
    if (end.x > 160 && end.x <= 215) break;
    if (round < 3) {
      await setPaused(page, true);
      await setLongClock(page);
      await stokeFireFull(page);
      await setPaused(page, false);
    }
  }
  expect(end.x).toBeGreaterThan(160);
  expect(end.x).toBeLessThan(230);
  expect(end.y).toBeGreaterThan(300);
  expect(end.y).toBeLessThan(395);
}

test('creator-picked chapel: both clients play the chapel, restart keeps it', async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const duo = await prepareDuo(browser, 'chapel');
  const { aria, bram, ariaCapture, bramCapture, pageErrors, code } = duo;
  try {
    // Both clients receive chapel snapshots (creator-picked arena, AC-6).
    // A-10: the two clients' entry polls are independent; run them together.
    await Promise.all([
      expect.poll(() => ariaCapture.lastArenaId, { timeout: 15_000 }).toBe('chapel'),
      expect.poll(() => bramCapture.lastArenaId, { timeout: 15_000 }).toBe('chapel'),
    ]);

    // Both clients physically collide with the chapel pews (rendered arena).
    // Keep-run-alive (rework 2): stoke the fire full before the probe
    // sequence (it may have ticked during Bram's join and the arena polls;
    // setLongClock pins the night length only, not fire fuel), and between
    // the two sequential probes pause the sim so stretched test-side waits
    // cost no fire time, stoke, then unpause before Bram's hold. The holds
    // themselves always run live.
    await stokeFireFull(aria);
    await expectBlockedByChapelPews(aria);
    await setPaused(aria, true);
    await stokeFireFull(aria);
    await setPaused(aria, false);
    await expectBlockedByChapelPews(bram);

    // Wipe both clients; only the creator clicks the real restart (FR-10).
    await bram.evaluate(() => window.__emberfallDebug?.down());
    await aria.evaluate(() => window.__emberfallDebug?.down());
    await Promise.all([
      expect(aria.locator('#ended')).toBeVisible({ timeout: 60_000 }),
      expect(bram.locator('#ended')).toBeVisible({ timeout: 60_000 }),
    ]);

    ariaCapture.lastArenaId = undefined;
    bramCapture.lastArenaId = undefined;
    await aria.locator('#ended-restart').click();

    // Rework 3 pause handshake (closes the kill-window rework 2 left open:
    // CI runs 48516049086/48519492769 still read HP 0/50 at the HP-100
    // assert below, because the avatar is killable from restartRun's reset
    // until the invulnerability evaluate lands, and invulnerability does
    // not restore HP already lost). Semantics relied on, read-only:
    // restartRun resets paused=false (server/src/sim/world.ts) and clears
    // enemies, then the restart handler broadcasts the post-reset snapshot
    // (server/src/handlers.ts); a paused stepWorld returns before any
    // clock/entity/damage processing while snapshots keep flowing
    // (world.ts: "freezes every clock and entity without stopping
    // snapshots"). Ordering:
    //  1. Pause attempt immediately after the click. The restart frame and
    //     this dev frame travel the same socket in order, so this normally
    //     lands just after restartRun's paused=false and freezes the
    //     freshly reset world within one roundtrip of the reset.
    //  2. Await #ended hidden on BOTH clients (60s budgets unchanged) —
    //    Reachable only via the post-reset broadcast, i.e. proof the reset
    //     landed even if step 1 was wiped by it.
    //  3. Pause again (idempotent; now certainly post-reset, with no
    //     further restartRun to wipe it), re-arm invulnerability on both
    //     clients while paused — no live tick can deal damage however long
    //     the evaluates take on a slow runner — then confirm server-side
    //     via dev `state` (paused && both players invulnerable) before
    //     unpausing into the assertions below.
    await setPaused(aria, true);
    await Promise.all([
      expect(aria.locator('#ended')).toBeHidden({ timeout: 60_000 }),
      expect(bram.locator('#ended')).toBeHidden({ timeout: 60_000 }),
    ]);
    await setPaused(aria, true);
    await Promise.all([makeInvulnerable(aria), makeInvulnerable(bram)]);
    await Promise.all([armServerInvulnerable(aria), armServerInvulnerable(bram)]);
    await expect.poll(() => pausedWithInvulnerableRoster(aria), { timeout: 15_000 }).toBe(true);
    await setPaused(aria, false);
    await expect(aria.locator('#night-label')).toContainText('Night 1', {
      timeout: 60_000,
    });
    await expect(aria.locator('#hp-label')).toContainText('HP 100', { timeout: 60_000 });
    await expect(aria.locator('#room-code-display')).toHaveText(code);
    await expect(bram.locator('#room-code-display')).toHaveText(code);

    // The locked creation-time arena survives the in-place restart on both
    // clients (AC-7), and the creator still collides with the pews.
    await Promise.all([
      expect.poll(() => ariaCapture.lastArenaId, { timeout: 60_000 }).toBe('chapel'),
      expect.poll(() => bramCapture.lastArenaId, { timeout: 60_000 }).toBe('chapel'),
    ]);
    await expectBlockedByChapelPews(aria);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});

test('creator-picked pond: both clients play the pond, thin ice telegraphs', async ({
  browser,
}) => {
  // A-8 fallback pricing (table (c)): the 4-round steering loop keeps its
  // observed-worst internal budgets, so the cap prices them (R-C ≈410s)
  // instead of cutting rounds the contended CI runner needs.
  test.setTimeout(410_000);
  const duo = await prepareDuo(browser, 'pond');
  const { aria, ariaCapture, bramCapture, pageErrors } = duo;
  try {
    await Promise.all([
      expect.poll(() => ariaCapture.lastArenaId, { timeout: 15_000 }).toBe('pond'),
      expect.poll(() => bramCapture.lastArenaId, { timeout: 15_000 }).toBe('pond'),
    ]);

    // The pond's frozen pine blocks the creator's avatar (rendered arena).
    await expectBlockedByPondPine(aria);

    // Thin-ice patches start rested and staggered (first crack within ~10 s
    // of night time); poll generously for a crack or open entry on either
    // client's snapshots (AC-6). The joiner observing it too proves the
    // hazard block rides the shared snapshot on every client.
    const sawThinIce = (capture: SnapshotCapture) =>
      capture.hazardsSeen.has('thinIce:crack') || capture.hazardsSeen.has('thinIce:open');
    await expect
      .poll(() => sawThinIce(ariaCapture) || sawThinIce(bramCapture), { timeout: 60_000 })
      .toBe(true);
    expect(ariaCapture.thinIceRadiusPx).toBeGreaterThan(0);
    expect(bramCapture.thinIceRadiusPx).toBeGreaterThan(0);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});

test('default picker path still lands on the campsite', async ({ browser }) => {
  test.setTimeout(150_000);
  const duo = await prepareDuo(browser, undefined);
  const { aria, ariaCapture, bramCapture, pageErrors } = duo;
  try {
    await Promise.all([
      expect.poll(() => ariaCapture.lastArenaId, { timeout: 15_000 }).toBe('campsite'),
      expect.poll(() => bramCapture.lastArenaId, { timeout: 15_000 }).toBe('campsite'),
    ]);

    // Same southbound hold that the chapel pews stop: free on the campsite.
    await expectFreeSouthOnCampsite(aria);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});
