import { expect, test } from '@playwright/test';
import { createRoom, joinRoom } from './fixtures';

test('two players share a room, see the same fight, and see each other move', async ({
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
    expect(await bram.locator('#enemy-count').textContent()).toBe(
      await aria.locator('#enemy-count').textContent(),
    );

    await expect(aria.locator('#fire-label')).toHaveText('Fire 100/100');
    await expect(bram.locator('#fire-label')).toHaveText('Fire 100/100');
    expect(await bram.locator('#fire-label').textContent()).toBe(
      await aria.locator('#fire-label').textContent(),
    );

    const canvas = bram.locator('.playfield-canvas');
    await bram.waitForTimeout(300);
    const before = await canvas.screenshot();

    await aria.keyboard.down('d');
    await aria.waitForTimeout(700);
    await aria.keyboard.up('d');
    await bram.waitForTimeout(500);
    const after = await canvas.screenshot();

    // The playfield is static apart from the avatars, so a changed frame proves
    // Aria's movement reached Bram's view.
    expect(Buffer.compare(before, after)).not.toBe(0);
    expect(pageErrors).toEqual([]);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
