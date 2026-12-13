import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { decodeMessage } from '@emberfall/shared';

import {
  armInvulnerableWhilePaused,
  devVerb,
  joinDevRoom,
  makeInvulnerable,
  pinClockWhilePaused,
  rearmAfterRestartWhilePaused,
  runLiveBurst,
  runSteppedBurst,
  steppedTimeoutMs,
} from './dev-fixtures';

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
  // Joint sequencing (row #1-3 conversion): the second join clears any room
  // pause and resets nothing else, so arm invulnerability on both surfaces
  // while confirmed paused, then pin clock (3600 s) and fire before any
  // probe. The roster polls below and the arena-entry polls in each test run
  // against this paused room — snapshots keep flowing while paused, which is
  // what those assertions read. Movement segments release the pause only
  // inside `runLiveBurst` (see below).
  await armInvulnerableWhilePaused(aria, [aria, bram], { playerCount: 2 });
  await pinClockWhilePaused(aria, { seconds: 3600, fireHp: 100, invulnerablePlayerCount: 2 });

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
 * Fire stoking, server invulnerability arming and the paused-roster confirm
 * are shared helpers in `dev-fixtures.ts` (`pinClockWhilePaused` with
 * `fireHp`, `armInvulnerableWhilePaused`, `confirmServerPaused`); the local
 * copies that used to live here were removed so no arena path keeps its own
 * ad-hoc clock handling (rows #1-3).
 */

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
    let pos = await selfPosition(page);
    let stalledPolls = 0;
    try {
      await expect
        .poll(
          async (): Promise<boolean | string> => {
            const next = await selfPosition(page);
            if (pos.y > minY && Math.abs(next.y - pos.y) < 1) {
              stalledPolls += 1;
            } else {
              stalledPolls = 0;
            }
            pos = next;
            return stalledPolls >= 2 ? true : `hold-stalled: y=${next.y} polls=${stalledPolls}`;
          },
          { timeout: timeoutMs, intervals: [150] },
        )
        .toBe(true);
    } catch (error) {
      // Deadline passed without a stall (or the poll errored): return the last
      // observed position so the caller's range assertion reports it, exactly
      // as the loop did. Log it — swallowing silently hides evaluate failures.
      console.warn(`holdKeyUntilStalled poll ended early: ${String(error)}`);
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
    let pos = await selfPosition(page);
    try {
      await expect
        .poll(
          async (): Promise<boolean | string> => {
            pos = await selfPosition(page);
            return reached(pos) ? true : `hold-key: x=${pos.x} y=${pos.y}`;
          },
          { timeout: timeoutMs, intervals: [150] },
        )
        .toBe(true);
    } catch (error) {
      // Deadline passed without reaching the target (or the poll errored):
      // return the last observed position so the caller's assertion reports
      // it. Log it — swallowing silently hides evaluate failures.
      console.warn(`holdKeyUntil poll ended early: ${String(error)}`);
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
  // Burst composition (row #2): each steering round runs unpaused inside
  // `runLiveBurst` — clock/fire pinned while confirmed paused, timescale
  // set while paused (timescale 1 during the wall-clock holds; client
  // movement itself is frame-driven and unaffected) — and the burst
  // re-pauses after every round, so re-steer setup costs no sim/fire time.
  // The holds themselves always run on a running room, so the movement
  // proof (real steering into the pine band) is unchanged.
  for (let round = 0; round < 4; round += 1) {
    end = await runLiveBurst(
      page,
      async () => {
        let pos = await holdKeyUntil(page, 'w', (candidate) => candidate.y <= 355, 15_000);
        if (pos.y > 385) {
          pos = await holdKeyUntil(page, 'w', (candidate) => candidate.y <= 365, 15_000);
        } else if (pos.y < 320) {
          pos = await holdKeyUntil(page, 's', (candidate) => candidate.y >= 335, 15_000);
        }
        return holdKeyUntil(page, 'a', (candidate) => candidate.x <= 198, 20_000);
      },
      { timeScale: 1, clockSeconds: 3600, fireHp: 100 },
    );
    if (end.x > 160 && end.x <= 215) break;
  }
  expect(end.x).toBeGreaterThan(160);
  expect(end.x).toBeLessThan(230);
  expect(end.y).toBeGreaterThan(300);
  expect(end.y).toBeLessThan(395);
}

test('creator-picked chapel: both clients play the chapel, restart keeps it', async ({
  browser,
}) => {
  // Phase-3 evidence budget: worst observed 168 s x2 headroom.
  test.setTimeout(505_000);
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
    // Burst composition (row #1): each client's hold runs unpaused inside
    // `runLiveBurst` controlled from Aria's page (the room pause is global,
    // so Bram's keyboard segment is released by the same burst) — clock/fire
    // pinned while confirmed paused, timescale set while paused (timescale
    // 1 during the wall holds; client movement is frame-driven and
    // unaffected), re-paused confirmed after each hold. The holds
    // themselves always run on a running room, so the collision proof is
    // unchanged; stretched test-side waits between segments cost no sim time.
    await runLiveBurst(aria, () => expectBlockedByChapelPews(aria), {
      timeScale: 1,
      clockSeconds: 3600,
      fireHp: 100,
    });
    await runLiveBurst(aria, () => expectBlockedByChapelPews(bram), {
      timeScale: 1,
      clockSeconds: 3600,
      fireHp: 100,
    });

    // Wipe both clients; only the creator clicks the real restart (FR-10).
    // Stepped clock (Phase 3): the defeat transition needs ticks, so it runs
    // as a timescale-4 stepped burst and is left running (ended) for the
    // restart click below. Sim budget: defeat is evaluated per sim tick
    // (`evaluateEnd`/`checkDefeat`), so 1,000 ms sim (20 ticks; 250 ms wall
    // at timescale 4, plus confirm/delivery allowances via
    // `steppedTimeoutMs`) covers the dev-verb downs, the server defeat
    // check, and the ended snapshot reaching both clients — replacing the
    // former flat 60 s polls, which were wall-clock stretch.
    await runSteppedBurst(
      aria,
      async () => {
        // Client `down()` only flips local health and server-invulnerable
        // reports are ignored server-side, so also force the downs through
        // the dev verb (deterministic, server-side).
        await bram.evaluate(() => window.__emberfallDebug?.down());
        await aria.evaluate(() => window.__emberfallDebug?.down());
        await devVerb(bram, 'down');
        await devVerb(aria, 'down');
        await Promise.all([
          expect(aria.locator('#ended')).toBeVisible({ timeout: steppedTimeoutMs(1_000, 4) }),
          expect(bram.locator('#ended')).toBeVisible({ timeout: steppedTimeoutMs(1_000, 4) }),
        ]);
      },
      { simMs: 1_000, timeScale: 4, clockSeconds: 3600, fireHp: 100, leaveRunning: true },
    );

    ariaCapture.lastArenaId = undefined;
    bramCapture.lastArenaId = undefined;
    await aria.locator('#ended-restart').click();

    // Shared restart re-arm handshake (P2.T1.2, extracted from the former
    // Rework-3 inline block): pause attempt, bounded `#ended`-hidden wait on
    // both clients with the server dev readback surfaced on failure, then
    // invulnerability re-arm on both surfaces while confirmed paused and a
    // 3600 s clock / full-fire re-pin. It ends confirmed paused; the fresh-run
    // assertions below read snapshots/DOM only, so they run paused — no live
    // tick can deal damage before they read HP 100, however long the reads
    // take on a slow runner (the kill window Rework 3 closed).
    await rearmAfterRestartWhilePaused({
      controlPage: aria,
      pages: [aria, bram],
      clockSeconds: 3600,
      fireHp: 100,
      playerCount: 2,
    });
    // The locked creation-time arena survives the in-place restart on both
    // clients (AC-7, read while paused), and the creator still collides with
    // the pews inside a burst exactly as before the restart. The capture
    // polls run first: snapshot capture is Node-side (routeWebSocket), so it
    // proves fresh-run snapshots flow even when the page main thread is
    // starved by software rendering on a loaded runner — the DOM reads below
    // lag behind it (chapel investigation, run 49060017675: HP stayed 0 for
    // the full former 60 s rung in docker CI; reproduced at 2-core local
    // pressure, where the reset processed within 240 s).
    await Promise.all([
      expect.poll(() => ariaCapture.lastArenaId, { timeout: 60_000 }).toBe('chapel'),
      expect.poll(() => bramCapture.lastArenaId, { timeout: 60_000 }).toBe('chapel'),
    ]);
    await expect(aria.locator('#night-label')).toContainText('Night 1', {
      timeout: 60_000,
    });
    await expect(aria.locator('#hp-label')).toContainText('HP 100', { timeout: 180_000 });
    await expect(aria.locator('#room-code-display')).toHaveText(code);
    await expect(bram.locator('#room-code-display')).toHaveText(code);
    await runLiveBurst(aria, () => expectBlockedByChapelPews(aria), {
      timeScale: 1,
      clockSeconds: 3600,
      fireHp: 100,
    });

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});

test('creator-picked pond: both clients play the pond, thin ice telegraphs', async ({
  browser,
}) => {
  // Phase-3 evidence budget: worst observed 102 s (phase 1) x2 headroom.
  // The 4-round steering loop keeps its internal budgets; the cap prices
  // them from measurement instead of the former ~410 s ceiling.
  test.setTimeout(220_000);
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
    // The telegraph is a sim-scheduled hazard, so it is proven inside a
    // timescale-1 burst (pinned clock/fire held); the 60 s poll budget is
    // unchanged and the radius reads below use the captures recorded during
    // the burst.
    await runLiveBurst(
      aria,
      async () => {
        await expect
          .poll(() => sawThinIce(ariaCapture) || sawThinIce(bramCapture), { timeout: 60_000 })
          .toBe(true);
      },
      { timeScale: 1, clockSeconds: 3600, fireHp: 100 },
    );
    expect(ariaCapture.thinIceRadiusPx).toBeGreaterThan(0);
    expect(bramCapture.thinIceRadiusPx).toBeGreaterThan(0);

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});

test('default picker path still lands on the campsite', async ({ browser }) => {
  // CI-derived budget (run 48966696158): passed CI at 57.2 s; cap = ceil5(1.5x57.2s).
  test.setTimeout(90_000);
  const duo = await prepareDuo(browser, undefined);
  const { aria, ariaCapture, bramCapture, pageErrors } = duo;
  try {
    await Promise.all([
      expect.poll(() => ariaCapture.lastArenaId, { timeout: 15_000 }).toBe('campsite'),
      expect.poll(() => bramCapture.lastArenaId, { timeout: 15_000 }).toBe('campsite'),
    ]);

    // Same southbound hold that the chapel pews stop: free on the campsite.
    // Run as a burst (row #3) exactly like the chapel hold.
    await runLiveBurst(aria, () => expectFreeSouthOnCampsite(aria), {
      timeScale: 1,
      clockSeconds: 3600,
      fireHp: 100,
    });

    expect(pageErrors).toEqual([]);
  } finally {
    await closeDuo(duo);
  }
});
