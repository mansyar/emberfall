import { expect, test, type Page } from '@playwright/test';

import { createRoom, joinRoom } from './fixtures';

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

async function debugPlayers(page: Page): Promise<DebugPlayer[]> {
  return page.evaluate(() => window.__emberfallDebug?.players() ?? []);
}

async function debugEnemies(page: Page): Promise<DebugEnemy[]> {
  return page.evaluate(() => window.__emberfallDebug?.enemies() ?? []);
}

function playerNamed(players: readonly DebugPlayer[], name: string): DebugPlayer | undefined {
  return players.find((player) => player.name === name);
}

async function enemyCount(page: Page): Promise<string> {
  return (await page.locator('#enemy-count').textContent())?.trim() ?? '';
}

/**
 * Polls until a Shade is within `maxDistancePx` of the page's avatar, so the
 * debug shot starts from the real muzzle inside pistol range. The Shades chase
 * players, so no teleport is needed; 75 attempts at 200 ms is the 15 s ceiling.
 */
async function waitForEnemyNear(page: Page, maxDistancePx: number): Promise<number> {
  for (let attempt = 0; attempt < 75; attempt += 1) {
    const self = (await debugPlayers(page)).find((player) => player.self);
    if (self !== undefined) {
      const enemy = (await debugEnemies(page)).find(
        (candidate) => Math.hypot(candidate.x - self.x, candidate.y - self.y) <= maxDistancePx,
      );
      if (enemy !== undefined) {
        return enemy.id;
      }
    }
    await page.waitForTimeout(200);
  }
  throw new Error(`No Shade came within ${maxDistancePx} px of the avatar.`);
}

const MISSING = Number.NEGATIVE_INFINITY;

/** Comfortably inside pistol range, so the debug muzzle shot is accepted. */
const ATTACK_RANGE_PX = 450;

test('two players share a room, see each other move, kill the same Shade, and see a downed teammate', async ({
  browser,
}) => {
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const aria = await contextA.newPage();
  const bram = await contextB.newPage();
  const pageErrors: string[] = [];

  for (const page of [aria, bram]) {
    page.on('pageerror', (error) => pageErrors.push(error.message));
  }

  try {
    const code = await createRoom(aria, 'Aria');
    await joinRoom(bram, 'Bram', code);

    await expect(aria.locator('#room-code-display')).toHaveText(code);
    await expect(bram.locator('#room-code-display')).toHaveText(code);
    await expect(aria.locator('.hud-roster-name')).toHaveCount(2);
    await expect(bram.locator('.hud-roster-name')).toHaveCount(2);
    expect((await bram.locator('.hud-roster-name').allTextContents()).sort()).toEqual([
      'Aria',
      'Bram',
    ]);

    // Combat parity: both tabs report the same opening pack and the same fire.
    await expect(aria.locator('#enemy-count')).toHaveText(/^Shades [1-9]\d*$/);
    await expect(bram.locator('#enemy-count')).toHaveText(/^Shades [1-9]\d*$/);
    expect(await enemyCount(bram)).toBe(await enemyCount(aria));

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

    // E2E only: keep both avatars up so the timed proofs cannot turn into a
    // death test when the container is slow and three Shades stack contact.
    await expect
      .poll(() => aria.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 5000 })
      .toBe(true);
    await expect
      .poll(() => bram.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 5000 })
      .toBe(true);
    await aria.evaluate(() => window.__emberfallDebug?.invulnerable());
    await bram.evaluate(() => window.__emberfallDebug?.invulnerable());

    // Movement proof: Bram's sampled view of Aria must move, not just pixels.
    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.name ?? '', {
        timeout: 5000,
      })
      .toBe('Aria');
    const ariaStart = playerNamed(await debugPlayers(aria), 'Aria')?.x ?? Number.NaN;
    const bramStart = playerNamed(await debugPlayers(bram), 'Aria')?.x ?? Number.NaN;
    expect(Number.isFinite(ariaStart)).toBe(true);
    expect(Number.isFinite(bramStart)).toBe(true);

    await aria.bringToFront();
    await aria.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
    await aria.keyboard.down('d');
    await aria.waitForTimeout(400);
    await aria.keyboard.up('d');

    await expect
      .poll(async () => playerNamed(await debugPlayers(bram), 'Aria')?.x ?? MISSING, {
        timeout: 5000,
      })
      .toBeGreaterThanOrEqual(bramStart + 30);
    await expect
      .poll(async () => playerNamed(await debugPlayers(aria), 'Aria')?.x ?? MISSING, {
        timeout: 5000,
      })
      .toBeGreaterThanOrEqual(ariaStart + 30);

    // Kill proof: wait for a Shade inside pistol range, then land three real
    // validated hits. Ramp-proof check: the target id must be gone from both
    // snapshots, not just the count.
    const targetId = await waitForEnemyNear(aria, ATTACK_RANGE_PX);

    for (let shot = 0; shot < 3; shot += 1) {
      const accepted = await aria.evaluate(
        (enemyId) => window.__emberfallDebug?.attackEnemy(enemyId) ?? false,
        targetId,
      );
      expect(accepted).toBe(true);
      if (shot < 2) {
        await aria.waitForTimeout(350);
      }
    }

    // Ramp-proof check: the target id must be gone from both snapshots. A count
    // delta is not asserted because the 5 s spawn ramp can refill the room.
    for (const page of [aria, bram]) {
      await expect
        .poll(async () => (await debugEnemies(page)).some((enemy) => enemy.id === targetId), {
          timeout: 5000,
        })
        .toBe(false);
    }

    // Downed proof: Aria goes down without ending Bram's room.
    await aria.evaluate(() => window.__emberfallDebug?.down());
    await expect(aria.locator('#downed')).toBeVisible({ timeout: 5000 });
    await expect(bram.locator('.hud-roster-item', { hasText: 'Aria' })).toHaveClass(
      /hud-roster-item--downed/,
      { timeout: 5000 },
    );
    await expect(aria.locator('#ended')).toBeHidden();
    await expect(bram.locator('#ended')).toBeHidden();

    expect(pageErrors).toEqual([]);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
