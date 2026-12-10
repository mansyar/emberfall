import { expect, type Page } from '@playwright/test';

export interface DevJoinOptions {
  readonly invulnerable?: boolean;
  readonly pause?: boolean;
}

/** Toggles the server simulation pause via the dev console. */
export async function setPaused(page: Page, paused: boolean): Promise<void> {
  const mode = paused ? 'on' : 'off';
  const result = await page.evaluate((cmd) => window.__emberfallDebug?.dev?.(cmd), `pause ${mode}`);
  expect(result?.ok, result?.error ?? `pause ${mode} was rejected`).toBe(true);
}

/**
 * Dev-console E2E fixtures. They mirror `fixtures.ts` but open `/?dev=1`, which
 * installs the read-only debug hook and the backtick overlay together. The
 * smoke spec uses these too, because it needs the `clock` dev verb to keep a
 * slow runner inside night one.
 */
export async function createDevRoom(
  page: Page,
  name: string,
  navigate = true,
  options: DevJoinOptions = {},
): Promise<string> {
  if (navigate) await page.goto('/?dev=1');
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create room' }).click();
  if (options.invulnerable || options.pause) {
    await expect
      .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 15_000 })
      .toBe(true);
    if (options.invulnerable) {
      await page.evaluate(() => window.__emberfallDebug?.invulnerable());
    }
    if (options.pause) {
      await setPaused(page, true);
    }
  }
  await expect(page.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });

  const code = (await page.locator('#room-code-display').textContent())?.trim() ?? '';
  expect(code).toMatch(/^[A-Z2-9]{4}$/);
  return code;
}

/** Polls for the debug hook and arms contact-damage invulnerability for E2E. */
export async function makeInvulnerable(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 15_000 })
    .toBe(true);
  await page.evaluate(() => window.__emberfallDebug?.invulnerable());
}

/** Joins an existing room with the dev console enabled and waits for the playfield. */
export async function joinDevRoom(
  page: Page,
  name: string,
  code: string,
  navigate = true,
  options: DevJoinOptions = {},
): Promise<void> {
  if (navigate) await page.goto('/?dev=1');
  await page.getByLabel('Name').fill(name);
  await page.locator('#room-code').fill(code);
  await page.getByRole('button', { name: 'Join room' }).click();
  if (options.invulnerable) {
    await expect
      .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 15_000 })
      .toBe(true);
    await page.evaluate(() => window.__emberfallDebug?.invulnerable());
  }
  await expect(page.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });
}

/**
 * Pins the room's clock after both clients have joined. The first state report
 * calls `startCombat`, which resets the night clock, so a pre-join `clock` is
 * overwritten. On a slow runner the night may already have ended, and `clock`
 * refuses an ended run; restart the room in place and pin the fresh night.
 *
 * The verb succeeding is not proof the clock stuck: if the creator's first state
 * report lands just after the call, `startCombat` resets the night to its content
 * duration and the test later loses the room to a dawn it did not expect. So read
 * the clock back and retry through a restart until the night is actually long.
 */
export async function setLongClock(page: Page, seconds = 300): Promise<void> {
  const clock = (value: number) =>
    page.evaluate(async (v) => {
      try {
        return await window.__emberfallDebug?.dev?.(`clock ${v}`);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }, value);
  const readPhase = () => page.evaluate(() => window.__emberfallDebug?.getDebugState().phase ?? -1);
  const waitForNight = async (timeoutMs = 2500): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if ((await readPhase()) === 0) {
        return true;
      }
      await page.waitForTimeout(50);
    }
    return false;
  };
  const waitForClock = async (timeoutMs = 2500): Promise<boolean> => {
    const minMs = seconds * 900;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const state = await page.evaluate(() => window.__emberfallDebug?.getDebugState() ?? null);
      if (state !== null && state.phase === 0 && state.remainingMs >= minMs) {
        return true;
      }
      await page.waitForTimeout(50);
    }
    return false;
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const set = await clock(seconds);
    if (set?.ok === true && (await waitForClock())) {
      return;
    }
    const phase = await readPhase();
    if (phase === 2 || phase === 3) {
      // dev('restart') does not broadcast runRestarted, leaving downed clients
      // sending stale downed state once the 1s grace expires. Use the real
      // binary restart when the run has ended so every client resets locally.
      await page.evaluate(() => window.__emberfallDebug?.restartRun());
      await waitForNight();
      continue;
    }
    const restarted = await page.evaluate(async () => {
      try {
        return await window.__emberfallDebug?.dev?.('restart');
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    });
    if (restarted?.ok !== true) {
      throw new Error(restarted?.error ?? set?.error ?? 'the clock dev verb was rejected');
    }
  }

  await clock(seconds);
  if (!(await waitForClock())) {
    throw new Error(`the room clock did not hold: expected about ${seconds}s of night`);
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
