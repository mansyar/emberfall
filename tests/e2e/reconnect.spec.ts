import { expect, test } from '@playwright/test';
import { createRoom, installRoomSocketControl, localPlayerId } from './fixtures';

/** Well inside the server's 60 s away window, so a pass proves a prompt rejoin. */
const REJOIN_TIMEOUT_MS = 20_000;

test.describe('create-room drop auto-reconnect (issue #18)', () => {
  test('the host rejoins the same seat after the socket drops, with no manual code entry', async ({
    browser,
  }) => {
    // No explicit cap: phase-3 measured 5.7 s; the 30 s config default covers it.
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    try {
      const sockets = await installRoomSocketControl(page);
      const code = await createRoom(page, 'Host');

      // Seat identity from the welcome/snapshot: wire room code and player UUID.
      await expect.poll(() => localPlayerId(page), { timeout: REJOIN_TIMEOUT_MS }).not.toBeNull();
      const playerUuid = await localPlayerId(page);
      expect(playerUuid).not.toBeNull();
      expect(await page.locator('#room-code').inputValue()).toBe('');

      // Drop the live /ws connection right after creation.
      await sockets.sever();

      // The countdown overlay and a fresh socket prove the retry loop engaged.
      await expect(page.locator('#disconnect')).toBeVisible({ timeout: REJOIN_TIMEOUT_MS });
      await expect.poll(() => sockets.opened(), { timeout: REJOIN_TIMEOUT_MS }).toBeGreaterThan(1);

      // No code was typed: handleWelcome must adopt the wire code on rejoin.
      await expect(page.locator('#game')).toBeVisible({ timeout: REJOIN_TIMEOUT_MS });
      await expect(page.locator('#lobby')).toBeHidden();
      await expect(page.locator('#disconnect')).toBeHidden();
      await expect(page.locator('#room-code-display')).toHaveText(code);
      await expect.poll(() => localPlayerId(page), { timeout: REJOIN_TIMEOUT_MS }).toBe(playerUuid);
      expect(await page.locator('#room-code').inputValue()).toBe('');
    } finally {
      await context.close();
    }

    expect(pageErrors).toEqual([]);
  });
});
