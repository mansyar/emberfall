import { expect, test, type Page } from '@playwright/test';

import {
  confirmServerPaused,
  createDevRoom,
  joinDevRoom,
  pauseConfirmed,
  pinClockWhilePaused,
  runLiveBurst,
} from './dev-fixtures';

interface DebugPlayer {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly downed: boolean;
  readonly self: boolean;
}

interface DebugEnemy {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
}

interface DebugState {
  readonly night: number;
  readonly phase: number;
  readonly remainingMs: number;
  readonly lightRadiusPx: number;
  readonly ammoRounds: number;
  readonly ammoMagazineSize: number;
  readonly insideLight: boolean;
}

async function debugPlayers(page: Page): Promise<DebugPlayer[]> {
  return page.evaluate(() => window.__emberfallDebug?.players() ?? []);
}

async function debugEnemies(page: Page): Promise<DebugEnemy[]> {
  return page.evaluate(() => window.__emberfallDebug?.enemies() ?? []);
}

async function debugState(page: Page): Promise<DebugState | null> {
  return page.evaluate(() => window.__emberfallDebug?.getDebugState() ?? null);
}

function playerNamed(players: readonly DebugPlayer[], name: string): DebugPlayer | undefined {
  return players.find((player) => player.name === name);
}

async function enemyCount(page: Page): Promise<string> {
  return (await page.locator('#enemy-count').textContent())?.trim() ?? '';
}

/**
 * Polls until the healthiest enemy in the room is within `maxDistancePx` of the
 * page's avatar, so the debug shot starts from the real muzzle inside pistol
 * range. Night one's Shade has more HP than the Swarmlings, so a damage target
 * survives more than one validated hit; the condition poll carries the 15 s
 * ceiling (a missing self/enemy reads as +∞, never as a throw, which would
 * abort the poll at once).
 */
async function waitForEnemyNear(page: Page, maxDistancePx: number): Promise<number> {
  const healthiestNear = async (): Promise<DebugEnemy | undefined> => {
    const self = (await debugPlayers(page)).find((player) => player.self);
    if (self === undefined) return undefined;
    return (await debugEnemies(page)).reduce<DebugEnemy | undefined>(
      (best, candidate) => (best === undefined || candidate.hp > best.hp ? candidate : best),
      undefined,
    );
  };
  // Capture the satisfying enemy inside the successful rung: re-reading after
  // the poll could return a different (possibly out-of-range) healthiest enemy.
  let satisfyingId: number | undefined;
  await expect
    .poll(
      async () => {
        const self = (await debugPlayers(page)).find((player) => player.self);
        const healthiest = await healthiestNear();
        if (self === undefined || healthiest === undefined) return Number.POSITIVE_INFINITY;
        const distance = Math.hypot(healthiest.x - self.x, healthiest.y - self.y);
        if (distance <= maxDistancePx) satisfyingId = healthiest.id;
        return distance;
      },
      { timeout: 15_000 },
    )
    .toBeLessThanOrEqual(maxDistancePx);
  if (satisfyingId === undefined) {
    throw new Error(`No enemy came within ${maxDistancePx} px of the avatar.`);
  }
  return satisfyingId;
}

const MISSING = Number.NEGATIVE_INFINITY;

/** Comfortably inside pistol range, so the debug muzzle shot is accepted. */
const ATTACK_RANGE_PX = 450;

test('two players share a room, see each other move, kill the same Shade, and see a downed teammate', async ({
  browser,
}) => {
  // CI-derived budget (run 48966696158): censored >112 s attempt 1, passed
  // 72.0 s attempt 2; cap = ceil5(1.5x112s). Cold container startup is outside
  // this cap: the runner waits for /health before spawning Playwright.
  test.setTimeout(245_000);
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const aria = await contextA.newPage();
  const bram = await contextB.newPage();
  const pageErrors: string[] = [];

  for (const page of [aria, bram]) {
    page.on('pageerror', (error) => pageErrors.push(error.message));
  }

  try {
    // Load both browsers before the room exists. A cold second page otherwise
    // leaves Aria's fire alone long enough for night one to end before Bram joins.
    await Promise.all([aria.goto('/?dev=1'), bram.goto('/?dev=1')]);

    const code = await createDevRoom(aria, 'Aria', false, { invulnerable: true, pause: true });
    // The second active join clears the room pause; re-pause (confirmed)
    // before pinning so no setup sim time burns, and leave the room paused
    // for the setup reads below (snapshots/HUD flow while paused).
    await joinDevRoom(bram, 'Bram', code, false, { invulnerable: true, pause: true });
    // Pin the clock at the 3600 s maximum and the shared fire full while
    // confirmed paused; a late startCombat report can otherwise reset a long
    // night, and unattended enemies can drain the fire before the reads.
    await pinClockWhilePaused(aria, { fireHp: 100 });

    await expect(aria.locator('#room-code-display')).toHaveText(code);
    await expect(bram.locator('#room-code-display')).toHaveText(code);
    await expect(aria.locator('.hud-roster-name')).toHaveCount(2);
    await expect(bram.locator('.hud-roster-name')).toHaveCount(2);
    expect((await bram.locator('.hud-roster-name').allTextContents()).sort()).toEqual([
      'Aria',
      'Bram',
    ]);

    // Combat parity: both tabs report the same opening pack and the same fire.
    // The setup pin above already holds the night and stokes the fire full, so
    // both clients read the same fire HP > 0 with no live window between reads.
    await expect(aria.locator('#enemy-count')).toHaveText(/^Enemies [1-9]\d*$/);
    await expect(bram.locator('#enemy-count')).toHaveText(/^Enemies [1-9]\d*$/);
    expect(await enemyCount(bram)).toBe(await enemyCount(aria));

    // The fire meter is painted after the first snapshot; poll it into shape
    // before parsing so a slow runner cannot fail this on an empty label.
    for (const page of [aria, bram]) {
      await expect(page.locator('#fire-label')).toHaveText(/^Fire \d+\/100$/, {
        timeout: 15_000,
      });
    }
    const fireAria = (await aria.locator('#fire-label').textContent())?.trim() ?? '';
    const fireBram = (await bram.locator('#fire-label').textContent())?.trim() ?? '';
    const fireValue = (label: string): number =>
      Number(/^Fire (\d+)\/100$/.exec(label)?.[1] ?? NaN);
    const fireAriaHp = fireValue(fireAria);
    const fireBramHp = fireValue(fireBram);
    expect(Number.isNaN(fireAriaHp)).toBe(false);
    expect(Number.isNaN(fireBramHp)).toBe(false);
    expect(fireAriaHp).toBeGreaterThan(0);
    expect(Math.abs(fireAriaHp - fireBramHp)).toBeLessThanOrEqual(10);

    // M1b HUD parity: night number, a running m:ss clock, and a full magazine
    // before the focus click below can consume the first round.
    for (const page of [aria, bram]) {
      await expect(page.locator('#night-label')).toHaveText(/^Night 1$/);
      await expect(page.locator('#night-timer')).toHaveText(/^\d+:\d{2}$/);
      await expect(page.locator('#ammo-label')).toHaveText(/^Ammo 12\/12$/);
    }

    // Read-only telemetry proves the light and magazine without timing a hold.
    await expect
      .poll(async () => (await debugState(aria))?.lightRadiusPx ?? 0, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const state = await debugState(aria);
    expect(state).not.toBeNull();
    if (state === null) {
      throw new Error('The debug state getter is not installed');
    }
    expect(state.night).toBe(1);
    expect(state.phase).toBe(0); // NIGHT_PHASE.night
    expect(state.remainingMs).toBeGreaterThan(0);
    expect(state.ammoRounds).toBe(12);
    expect(state.ammoMagazineSize).toBe(12);
    expect(state.insideLight).toBe(true);

    // Movement proof: Bram's sampled view of Aria must move, not just pixels.
    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.name ?? '', {
        timeout: 15_000,
      })
      .toBe('Aria');
    const ariaStart = playerNamed(await debugPlayers(aria), 'Aria')?.x ?? Number.NaN;
    const bramStart = playerNamed(await debugPlayers(bram), 'Aria')?.x ?? Number.NaN;
    expect(Number.isFinite(ariaStart)).toBe(true);
    expect(Number.isFinite(bramStart)).toBe(true);

    // Movement and kill run as one controlled burst at timescale 1: the
    // clock/fire are re-pinned while paused and the timescale is set while
    // paused before the confirmed unpause, so the night cannot end mid-fight
    // however long the wall polls take; the burst re-pauses on exit. The
    // movement hold and the enemy approach are real held simulation — only
    // the wall-clock budget around them is controlled.
    const targetId = await runLiveBurst(
      aria,
      async () => {
        await aria.bringToFront();
        await aria.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
        // Hold until Bram's view itself shows the +30 px displacement the
        // assertions below require, instead of a fixed hold duration; the
        // key is always released (finally), and both polls stay asserted.
        await aria.keyboard.down('d');
        try {
          await expect
            .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.x ?? MISSING, {
              timeout: 15_000,
            })
            .toBeGreaterThanOrEqual(bramStart + 30);
        } finally {
          await aria.keyboard.up('d');
        }

        await expect
          .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.x ?? MISSING, {
            timeout: 15_000,
          })
          .toBeGreaterThanOrEqual(bramStart + 30);
        await expect
          .poll(async () => playerNamed(await debugPlayers(aria), 'Aria')?.x ?? MISSING, {
            timeout: 15_000,
          })
          .toBeGreaterThanOrEqual(ariaStart + 30);

        // Kill proof: the healthiest target in pistol range is night one's
        // Shade, which two-player HP scaling leaves above three pistol hits.
        // Fire spaced validated shots until it dies, then assert the id, not
        // the count, is gone.
        const huntedId = await waitForEnemyNear(aria, ATTACK_RANGE_PX);
        let acceptedShots = 0;

        for (let shot = 0; shot < 6; shot += 1) {
          const before = (await debugEnemies(aria)).find((enemy) => enemy.id === huntedId);
          if (before === undefined) {
            break;
          }
          const accepted = await aria.evaluate(
            (enemyId) => window.__emberfallDebug?.attackEnemy(enemyId) ?? false,
            huntedId,
          );
          expect(accepted).toBe(true);
          // The shot counts only once the snapshot proves it landed (HP
          // drop, or the enemy gone at 0): this replaces the fixed spacing
          // sleep, paces shots well under the server hit-rate bucket
          // (20 accepted/1s), and refuses to credit a rejected hit.
          await expect
            .poll(
              async () =>
                (await debugEnemies(aria)).find((enemy) => enemy.id === huntedId)?.hp ?? 0,
              { timeout: 15_000 },
            )
            .toBeLessThan(before.hp);
          acceptedShots += 1;
        }

        // The Shade's 36 scaled HP takes five 8-damage hits; three is the floor.
        expect(acceptedShots).toBeGreaterThanOrEqual(3);
        return huntedId;
      },
      { timeScale: 1, clockSeconds: 3600, fireHp: 100 },
    );

    // Ramp-proof check: the target id must be gone from both snapshots. A count
    // delta is not asserted because the 5 s spawn ramp can refill the room.
    for (const page of [aria, bram]) {
      await expect
        .poll(async () => (await debugEnemies(page)).some((enemy) => enemy.id === targetId), {
          timeout: 15_000,
        })
        .toBe(false);
    }

    // Downed proof: Aria goes down without ending Bram's room. The down runs
    // inside a short burst whose clock pin lands while paused first, so a
    // night ending during the fight cannot dawn-revive her before the overlay.
    await runLiveBurst(
      aria,
      async () => {
        await aria.evaluate(() => window.__emberfallDebug?.down());
        await expect(aria.locator('#downed')).toBeVisible({ timeout: 15_000 });
      },
      { timeScale: 1, clockSeconds: 3600, fireHp: 100 },
    );
    await expect(bram.locator('.hud-roster-item', { hasText: 'Aria' })).toHaveClass(
      /hud-roster-item--downed/,
      { timeout: 15_000 },
    );
    await expect(aria.locator('#ended')).toBeHidden();
    await expect(bram.locator('#ended')).toBeHidden();

    expect(pageErrors).toEqual([]);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('creator difficulty preset locks for joiners and shows in the HUD', async ({ browser }) => {
  // Cap from accumulated CI evidence (final pass): max CI pass 22.6 s -> ceil5(1.5x) = 35 s.
  test.setTimeout(35_000);
  const creatorContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const guestContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const creator = await creatorContext.newPage();
  const guest = await guestContext.newPage();
  const pageErrors: string[] = [];
  for (const page of [creator, guest]) {
    page.on('pageerror', (error) => pageErrors.push(error.message));
  }

  try {
    await Promise.all([creator.goto('/?dev=1'), guest.goto('/?dev=1')]);

    await creator.getByLabel('Name').fill('Aria');
    await creator.locator('#difficulty-preset').selectOption('inferno');
    await creator.getByRole('button', { name: 'Create room' }).click();
    await expect(creator.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });
    // Hold the room paused across the preset reads (clock pinned by the
    // pause) so no setup sim time burns while the guest joins.
    await pauseConfirmed(creator);
    await expect(creator.locator('#hud-preset')).toHaveText('Inferno');
    await expect(creator.locator('#room-code-display')).toHaveText(/^[A-Z2-9]{4}$/);
    const code = (await creator.locator('#room-code-display').textContent())?.trim() ?? '';

    await guest.getByLabel('Name').fill('Bram');
    await guest.locator('#room-code').fill(code);
    await guest.getByRole('button', { name: 'Join room' }).click();
    await expect(guest.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });
    // The join cleared the creator's pause; re-pause (confirmed) before the
    // guest's preset read.
    await pauseConfirmed(guest);
    await expect(guest.locator('#room-code-display')).toHaveText(code);
    await expect(guest.locator('#hud-preset')).toHaveText('Inferno');

    expect(pageErrors).toEqual([]);
  } finally {
    await creatorContext.close();
    await guestContext.close();
  }
});

test('solo Esc opens the pause overlay and freezes the night clock', async ({ browser }) => {
  // No explicit cap: phase-3 worst observed 6.8 s (x2 = 13.6 s); the 30 s default covers it.
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  try {
    await page.goto('/?dev=1');
    await page.getByLabel('Name').fill('Solo');
    await page.getByRole('button', { name: 'Create room' }).click();
    await expect(page.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });

    await page.keyboard.press('Escape');
    await expect(page.locator('#esc-menu')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#esc-menu-title')).toHaveText('Paused');
    await expect(page.locator('#esc-menu-settings')).toBeAttached();
    await expect(page.locator('#esc-menu-resume')).toBeVisible();
    await expect(page.locator('#esc-menu-leave')).toBeVisible();

    // Freeze proof without a fixed sleep: the server-confirmed pause
    // readback proves the sim is frozen at the source, then the client
    // clock must hold one value across three consecutive samples. The
    // baseline is taken after the freeze is confirmed, so it is the frozen
    // value itself rather than a pre-pause snapshot racing the pause frame.
    await confirmServerPaused(page);
    const frozenAt = (await debugState(page))?.remainingMs ?? Number.NaN;
    expect(Number.isFinite(frozenAt)).toBe(true);
    let stableSamples = 0;
    await expect
      .poll(
        async (): Promise<boolean | string> => {
          const observed = (await debugState(page))?.remainingMs;
          if (observed === frozenAt) {
            stableSamples += 1;
            return stableSamples >= 3 ? true : `esc-freeze: stable ${stableSamples}/3`;
          }
          stableSamples = 0;
          return `esc-freeze: remainingMs=${String(observed)} frozenAt=${frozenAt}`;
        },
        { timeout: 10_000, intervals: [100] },
      )
      .toBe(true);

    await page.keyboard.press('Escape');
    await expect(page.locator('#esc-menu')).toBeHidden({ timeout: 10_000 });
    await expect
      .poll(async () => (await debugState(page))?.remainingMs ?? Number.POSITIVE_INFINITY, {
        timeout: 10_000,
      })
      .toBeLessThan(frozenAt);

    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
