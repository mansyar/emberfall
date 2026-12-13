import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { createDevRoom, joinDevRoom, pinClockWhilePaused } from './dev-fixtures';

/**
 * Phase 3 host-migration e2e (AC-5).
 *
 * Two real clients in one dev room: the creator is host from the start, and
 * the roster badge `[Host]` renders inside the host's own roster item on
 * every client's HUD. When the host leaves through the real debug leave
 * (`__emberfallDebug.leaveRoom()`, the same wire leave the audio spec
 * uses), the surviving client must see the badge move to itself and a
 * toast naming it the new host. A client that joins after the promotion
 * must see the correct host immediately and must never toast — its HUD
 * records the first host it sees silently.
 *
 * The toast TTL is 2500 ms, so the promotion toast is asserted with a
 * polling `toHaveText` first, before any roster assertion that could let
 * the toast expire. The late joiner additionally gets a MutationObserver
 * on `#hud-toast` installed before it joins, so a spurious toast cannot
 * hide behind its TTL expiring before the assertion runs.
 */

interface Client {
  readonly context: BrowserContext;
  readonly page: Page;
}

async function openClient(browser: Browser, pageErrors: string[]): Promise<Client> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message));
  return { context, page };
}

async function loadClients(clients: readonly Client[]): Promise<void> {
  // Load every page before any room exists, mirroring smoke.spec.ts: a cold
  // page load later would stretch the room's unattended time.
  await Promise.all(clients.map((client) => client.page.goto('/?dev=1')));
}

/** Aria creates (and therefore hosts); Bram joins. Night is pinned long. */
async function preparePair(aria: Client, bram: Client): Promise<string> {
  const code = await createDevRoom(aria.page, 'Aria', false, { invulnerable: true, pause: true });
  // The second join clears the room pause; re-pause (confirmed) and pin the
  // clock/fire while paused. The roster/badge reads below run paused —
  // snapshots flow — and the leave/promotion wire events are not tick-gated.
  await joinDevRoom(bram.page, 'Bram', code, false, { invulnerable: true, pause: true });
  await pinClockWhilePaused(aria.page, { fireHp: 100 });
  // H-2: the two clients' roster convergence waits are independent.
  await Promise.all([
    expect(aria.page.locator('.hud-roster-item')).toHaveCount(2, { timeout: 60_000 }),
    expect(bram.page.locator('.hud-roster-item')).toHaveCount(2, { timeout: 60_000 }),
  ]);
  return code;
}

async function expectRosterNames(page: Page, names: readonly string[]): Promise<void> {
  const actual = (await page.locator('.hud-roster-name').allTextContents())
    .map((text) => text.trim())
    .sort();
  expect(actual).toEqual([...names].sort());
}

/**
 * Exactly one `[Host]` badge exists on this HUD, it lives inside
 * `hostName`'s roster item, and (when given) `otherName`'s item has none.
 */
async function expectHostBadge(page: Page, hostName: string, otherName?: string): Promise<void> {
  const badge = page.locator('.hud-roster-host');
  // H-2: badge appearance is a cross-client wait; the 15s restart-class rung
  // observed-failed in CI, so it takes the 60s rung (R-A).
  await expect(badge).toHaveCount(1, { timeout: 60_000 });
  await expect(badge).toHaveText('[Host]');
  const hostItemBadge = page
    .locator('.hud-roster-item', { hasText: hostName })
    .locator('.hud-roster-host');
  await expect(hostItemBadge).toHaveCount(1);
  await expect(hostItemBadge).toHaveText('[Host]');
  if (otherName !== undefined) {
    await expect(
      page.locator('.hud-roster-item', { hasText: otherName }).locator('.hud-roster-host'),
    ).toHaveCount(0);
  }
}

/** Real wire leave via the debug hook (audio.spec.ts precedent). */
async function leaveRoom(page: Page): Promise<void> {
  await page.evaluate(() => window.__emberfallDebug?.leaveRoom());
}

// H-1: per-test caps. CI-derived budgets (run 48966696158): passed CI at
// 30.6 s / 40.3 s; caps = ceil5(1.5x observed). See verification/phase-4.md.
test('host leaves: survivor sees the badge move and a toast naming the new host', async ({
  browser,
}) => {
  test.setTimeout(50_000);
  const pageErrors: string[] = [];
  const aria = await openClient(browser, pageErrors);
  const bram = await openClient(browser, pageErrors);
  try {
    await loadClients([aria, bram]);
    await preparePair(aria, bram);

    // Creator hosts from the start: exactly one badge, on Aria, on both HUDs.
    await expectRosterNames(aria.page, ['Aria', 'Bram']);
    await expectRosterNames(bram.page, ['Aria', 'Bram']);
    await expectHostBadge(aria.page, 'Aria', 'Bram');
    await expectHostBadge(bram.page, 'Aria', 'Bram');

    await leaveRoom(aria.page);

    // Toast first: its 2500 ms TTL is already running when the promotion
    // snapshot lands, so poll for the exact text before slower roster checks.
    await expect(bram.page.locator('#hud-toast')).toHaveText('Bram is now the host', {
      timeout: 60_000,
    });

    // Bram's roster shrinks to just Bram, now carrying the only badge.
    await expect(bram.page.locator('.hud-roster-item')).toHaveCount(1, { timeout: 60_000 });
    await expectRosterNames(bram.page, ['Bram']);
    await expectHostBadge(bram.page, 'Bram');

    // The leaver is back at the lobby.
    await expect(aria.page.locator('#lobby')).toBeVisible({ timeout: 60_000 });
  } finally {
    await Promise.all([aria.context.close(), bram.context.close()]);
  }
  expect(pageErrors).toEqual([]);
});

test('late joiner sees the promoted host and never toasts', async ({ browser }) => {
  test.setTimeout(100_000);
  const pageErrors: string[] = [];
  const aria = await openClient(browser, pageErrors);
  const bram = await openClient(browser, pageErrors);
  const cid = await openClient(browser, pageErrors);
  try {
    await loadClients([aria, bram, cid]);
    const code = await preparePair(aria, bram);

    // Record every toast Cid ever shows from before it joins, so a spurious
    // "first host seen" toast cannot expire unnoticed behind its TTL.
    await cid.page.evaluate(() => {
      const toast = document.querySelector('#hud-toast');
      if (toast === null) throw new Error('#hud-toast element missing');
      const log: string[] = [];
      (window as unknown as { __hostToastLog: string[] }).__hostToastLog = log;
      new MutationObserver(() => {
        const text = (toast.textContent ?? '').trim();
        if (text.length > 0) log.push(text);
      }).observe(toast, { childList: true, characterData: true, subtree: true });
    });

    // Aria (creator/host) leaves; Bram is promoted before Cid joins.
    await expectHostBadge(bram.page, 'Aria', 'Bram');
    await leaveRoom(aria.page);
    await expect(bram.page.locator('.hud-roster-item')).toHaveCount(1, { timeout: 60_000 });
    await expectHostBadge(bram.page, 'Bram');

    // Cid joins late, after the promotion has already settled. The join
    // clears the room pause; re-pause (confirmed) so the roster reads below
    // run against a frozen clock.
    await joinDevRoom(cid.page, 'Cid', code, false, { invulnerable: true, pause: true });

    await expect(cid.page.locator('.hud-roster-item')).toHaveCount(2, { timeout: 60_000 });
    await expectRosterNames(cid.page, ['Bram', 'Cid']);
    await expectHostBadge(cid.page, 'Bram', 'Cid');

    // Bram's HUD converges on the same two-player roster.
    await expect(bram.page.locator('.hud-roster-item')).toHaveCount(2, { timeout: 60_000 });
    await expectRosterNames(bram.page, ['Bram', 'Cid']);
    await expectHostBadge(bram.page, 'Bram', 'Cid');

    // Cid never had a host change to announce: toast hidden and empty, and
    // the observer saw nothing at any point during the join, not just now.
    await expect(cid.page.locator('#hud-toast')).toBeHidden();
    const toastText = (await cid.page.locator('#hud-toast').textContent())?.trim() ?? '';
    expect(toastText).toBe('');
    const toastLog = await cid.page.evaluate(
      () => (window as unknown as { __hostToastLog?: string[] }).__hostToastLog ?? null,
    );
    expect(toastLog).toEqual([]);
  } finally {
    await Promise.all([aria.context.close(), bram.context.close(), cid.context.close()]);
  }
  expect(pageErrors).toEqual([]);
});
