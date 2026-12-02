import { expect, type Page } from '@playwright/test';

/** Creates a room and returns its four-character code. */
export async function createRoom(page: Page, name: string): Promise<string> {
  await page.goto('/?debug=1');
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page.locator('.playfield-canvas')).toBeVisible();

  const code = (await page.locator('#room-code-display').textContent())?.trim() ?? '';
  expect(code).toMatch(/^[A-Z2-9]{4}$/);
  return code;
}

/** Joins an existing room by code and waits for the playfield. */
export async function joinRoom(page: Page, name: string, code: string): Promise<void> {
  await page.goto('/?debug=1');
  await page.getByLabel('Name').fill(name);
  await page.locator('#room-code').fill(code);
  await page.getByRole('button', { name: 'Join room' }).click();
  await expect(page.locator('.playfield-canvas')).toBeVisible();
}
