import { expect, type Page } from '@playwright/test';

/**
 * Creates a room and returns its four-character code. Pass `navigate: false`
 * when the caller already loaded the lobby, so a second page load cannot leave
 * the room running unattended while a cold browser starts.
 */
export async function createRoom(page: Page, name: string, navigate = true): Promise<string> {
  if (navigate) await page.goto('/?debug=1');
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page.locator('.playfield-canvas')).toBeVisible();

  const code = (await page.locator('#room-code-display').textContent())?.trim() ?? '';
  expect(code).toMatch(/^[A-Z2-9]{4}$/);
  return code;
}

/** Joins an existing room by code and waits for the playfield. */
export async function joinRoom(
  page: Page,
  name: string,
  code: string,
  navigate = true,
): Promise<void> {
  if (navigate) await page.goto('/?debug=1');
  await page.getByLabel('Name').fill(name);
  await page.locator('#room-code').fill(code);
  await page.getByRole('button', { name: 'Join room' }).click();
  await expect(page.locator('.playfield-canvas')).toBeVisible();
}
