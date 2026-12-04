import { expect, type Page } from '@playwright/test';

/**
 * Dev-console E2E fixtures. They mirror `fixtures.ts` but open `/?dev=1`, which
 * installs the read-only debug hook and the backtick overlay together. The
 * smoke spec uses these too, because it needs the `clock` dev verb to keep a
 * slow runner inside night one.
 */
export async function createDevRoom(page: Page, name: string, navigate = true): Promise<string> {
  if (navigate) await page.goto('/?dev=1');
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page.locator('.playfield-canvas')).toBeVisible();

  const code = (await page.locator('#room-code-display').textContent())?.trim() ?? '';
  expect(code).toMatch(/^[A-Z2-9]{4}$/);
  return code;
}

/** Joins an existing room with the dev console enabled and waits for the playfield. */
export async function joinDevRoom(
  page: Page,
  name: string,
  code: string,
  navigate = true,
): Promise<void> {
  if (navigate) await page.goto('/?dev=1');
  await page.getByLabel('Name').fill(name);
  await page.locator('#room-code').fill(code);
  await page.getByRole('button', { name: 'Join room' }).click();
  await expect(page.locator('.playfield-canvas')).toBeVisible();
}

/**
 * Pins the room's clock after both clients have joined. The first state report
 * calls `startCombat`, which resets the night clock, so a pre-join `clock` is
 * overwritten. On a slow runner the night may already have ended, and `clock`
 * refuses an ended run; restart the room in place and pin the fresh night.
 */
export async function setLongClock(page: Page, seconds = 300): Promise<void> {
  const setClock = (value: number) =>
    page.evaluate((v) => window.__emberfallDebug?.dev?.(`clock ${v}`), value);

  const first = await setClock(seconds);
  if (first?.ok === true) {
    return;
  }

  const restarted = await page.evaluate(() => window.__emberfallDebug?.dev?.('restart'));
  if (restarted?.ok !== true) {
    throw new Error(restarted?.error ?? 'the restart dev verb was rejected');
  }

  const second = await setClock(seconds);
  if (second?.ok !== true) {
    throw new Error(second?.error ?? 'the clock dev verb was rejected');
  }
}

/**
 * Opens the overlay with backtick only when it is hidden. Toggling an already
 * open console would close it and lose the next command.
 */
export async function openDevConsole(page: Page): Promise<void> {
  const root = page.locator('#dev-console');
  if (!(await root.isVisible())) {
    await page.keyboard.press('Backquote');
    await expect(root).toBeVisible();
  }
  await expect(page.locator('#dev-console-input')).toBeFocused();
}

/**
 * Runs one command through the real overlay and waits for its result in the
 * transcript. Waiting for the result, not just the echo, proves the server
 * answered before the caller asserts the world state.
 */
export async function runDevCommand(page: Page, command: string, result: string): Promise<void> {
  await openDevConsole(page);
  const input = page.locator('#dev-console-input');
  const log = page.locator('#dev-console-log');
  await input.fill(command);
  await input.press('Enter');
  await expect(log).toContainText(`> ${command}`);
  await expect(log).toContainText(result);
}

/** Closes the overlay with backtick when it is open. */
export async function closeDevConsole(page: Page): Promise<void> {
  const root = page.locator('#dev-console');
  if (await root.isVisible()) {
    await page.keyboard.press('Backquote');
    await expect(root).toBeHidden();
  }
}
