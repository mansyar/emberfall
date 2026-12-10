import { expect, type Page, type WebSocketRoute } from '@playwright/test';

/**
 * Creates a room and returns its four-character code. Pass `navigate: false`
 * when the caller already loaded the lobby, so a second page load cannot leave
 * the room running unattended while a cold browser starts.
 */
export async function createRoom(page: Page, name: string, navigate = true): Promise<string> {
  if (navigate) await page.goto('/?debug=1');
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });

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
  await expect(page.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });
}

/** Controls the page's `/ws` route so a test can drop the live room socket. */
export interface RoomSocketControl {
  /** Drops the page's current socket; the app sees `close` and retries. */
  readonly sever: () => Promise<void>;
  /** How many `/ws` sockets the page has opened since navigation. */
  readonly opened: () => number;
}

/**
 * Routes `/ws` through Playwright before the app loads. Every socket still
 * connects to the real server, so frames pass through unchanged; `sever()`
 * closes the current connection on the page side, which is a deterministic
 * drop both locally and inside the docker image. The app's own token retry
 * loop opens the replacement socket.
 */
export async function installRoomSocketControl(page: Page): Promise<RoomSocketControl> {
  const opened: WebSocketRoute[] = [];
  const active: { page: WebSocketRoute | null } = { page: null };
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (route) => {
      opened.push(route.connectToServer());
      active.page = route;
    },
  );
  return {
    sever: async () => {
      const current = active.page;
      if (current === null) throw new Error('No /ws socket was routed for this page.');
      active.page = null;
      await current.close({ code: 1011, reason: 'Simulated connection drop' });
    },
    opened: () => opened.length,
  };
}

/** The local seat's player id from the newest snapshot, or null before one. */
export async function localPlayerId(page: Page): Promise<string | null> {
  return page.evaluate(
    () => window.__emberfallDebug?.players().find((player) => player.self)?.id ?? null,
  );
}
