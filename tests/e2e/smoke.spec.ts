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

const MISSING = Number.NEGATIVE_INFINITY;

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

    // Combat parity: both tabs report the same opening pack and a full fire.
    await expect(aria.locator('#enemy-count')).toHaveText(/^Shades [1-9]\d*$/);
    await expect(bram.locator('#enemy-count')).toHaveText(/^Shades [1-9]\d*$/);
    expect(await enemyCount(bram)).toBe(await enemyCount(aria));

    await expect(aria.locator('#fire-label')).toHaveText('Fire 100/100');
    await expect(bram.locator('#fire-label')).toHaveText('Fire 100/100');
    expect(await bram.locator('#fire-label').textContent()).toBe(
      await aria.locator('#fire-label').textContent(),
    );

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

    // Kill proof: three real validated shots remove one Shade on both tabs.
    const target = (await debugEnemies(aria))[0];
    if (target === undefined) {
      throw new Error('The room must show a Shade to attack.');
    }
    const beforeCount = Number((await enemyCount(aria)).replace(/\D/g, ''));
    expect(beforeCount).toBeGreaterThan(0);

    for (let shot = 0; shot < 3; shot += 1) {
      const accepted = await aria.evaluate(
        (enemyId) => window.__emberfallDebug?.attackEnemy(enemyId) ?? false,
        target.id,
      );
      expect(accepted).toBe(true);
      if (shot < 2) {
        await aria.waitForTimeout(350);
      }
    }

    const expected = `Shades ${beforeCount - 1}`;
    await expect(aria.locator('#enemy-count')).toHaveText(expected, { timeout: 5000 });
    await expect(bram.locator('#enemy-count')).toHaveText(expected, { timeout: 5000 });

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
