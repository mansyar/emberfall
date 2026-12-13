import { expect, test, type Page } from '@playwright/test';

import { createDevRoom, joinDevRoom } from './dev-fixtures';

/**
 * `?art=off` disables the playfield art loader, not the Phase 5 DOM shell:
 * `fonts.css` and the 9-slice panel tokens still load `/art/fonts/` and
 * `/art/ui/` for the lobby and HUD chrome. The art-off test therefore requires
 * every `/art/` request to be one of those shared shell files, which proves the
 * manifest, actor, world, and fx pipeline issued none.
 */
const UI_SHELL_ART: ReadonlySet<string> = new Set([
  '/art/fonts/kenpixel.ttf',
  '/art/ui/panel.png',
  '/art/ui/panel_pressed.png',
  '/art/ui/panel_grey.png',
  '/art/ui/inset.png',
]);

/** Records every request URL and page/console error for one page. */
function watchPage(page: Page, urls: string[], errors: string[]): void {
  page.on('request', (request) => urls.push(request.url()));
  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console: ${message.text()}`);
    }
  });
}

/** Paths of every recorded `/art/` request, independent of origin and query. */
function artPaths(urls: readonly string[]): string[] {
  return urls
    .map((url) => {
      try {
        return new URL(url).pathname;
      } catch {
        return '';
      }
    })
    .filter((path) => path.startsWith('/art/'));
}

/** The playfield and the HUD labels every joined client must show. */
async function expectPlayfieldAndHud(page: Page): Promise<void> {
  // U-6: the critical canvas wait takes the explicit 20s rung (S-1 class);
  // the HUD label assertions below keep the implicit timeout (Phase 3, P-2).
  await expect(page.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#enemy-count')).toHaveText(/^Enemies \d+$/);
  await expect(page.locator('#fire-label')).toHaveText(/^Fire \d+\/100$/);
}

test('art on: two clients load the manifest, actor and world textures, and the HUD', async ({
  browser,
}) => {
  // Cap from accumulated CI evidence (final pass): max CI pass 23.6 s -> ceil5(1.5x) = 40 s.
  test.setTimeout(40_000);
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const aria = await contextA.newPage();
  const bram = await contextB.newPage();
  const urls: string[] = [];
  const errors: string[] = [];

  for (const page of [aria, bram]) {
    watchPage(page, urls, errors);
  }

  try {
    // Warm both browsers before the room exists; a cold second page otherwise
    // leaves the fire unattended while the container starts.
    await Promise.all([aria.goto('/?dev=1'), bram.goto('/?dev=1')]);

    // Pause at creation and re-pause (confirmed) after the join clears it:
    // these probes assert rendered art/HUD only, so the room clock never
    // needs to run (snapshots paint the HUD while paused).
    const code = await createDevRoom(aria, 'Aria', false, { pause: true });
    await joinDevRoom(bram, 'Bram', code, false, { pause: true });

    for (const page of [aria, bram]) {
      await expectPlayfieldAndHud(page);
    }

    await expect(aria.locator('#room-code-display')).toHaveText(code);
    await expect(bram.locator('#room-code-display')).toHaveText(code);
    await Promise.all([
      expect(aria.locator('.hud-roster-name')).toHaveCount(2, { timeout: 20_000 }),
      expect(bram.locator('.hud-roster-name')).toHaveCount(2, { timeout: 20_000 }),
    ]);

    const font = await aria.evaluate(() => ({
      loaded: document.fonts.check('12px Kenpixel'),
      family: getComputedStyle(document.body).fontFamily,
    }));
    expect(font.loaded, 'Kenpixel failed to decode').toBe(true);
    expect(font.family).toContain('Kenpixel');

    const paths = artPaths(urls);
    expect(paths).toContain('/art/manifest.json');
    expect(
      paths.some((path) => path.startsWith('/art/actors/')),
      'no actor texture was requested',
    ).toBe(true);
    expect(
      paths.some((path) => path.startsWith('/art/town/') || path.startsWith('/art/dungeon/')),
      'no town or dungeon texture was requested',
    ).toBe(true);

    expect(errors).toEqual([]);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('art off: two clients request no playfield art and still render the HUD', async ({
  browser,
}) => {
  // No explicit cap: phase-3 measured 5.4 s; the 30 s config default covers it.
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const aria = await contextA.newPage();
  const bram = await contextB.newPage();
  const urls: string[] = [];
  const errors: string[] = [];

  for (const page of [aria, bram]) {
    watchPage(page, urls, errors);
  }

  try {
    await Promise.all([aria.goto('/?dev=1&art=off'), bram.goto('/?dev=1&art=off')]);

    // Pause-at-create harness only (see the art-on test): nothing here
    // needs sim time to elapse.
    const code = await createDevRoom(aria, 'Aria', false, { pause: true });
    await joinDevRoom(bram, 'Bram', code, false, { pause: true });

    for (const page of [aria, bram]) {
      await expectPlayfieldAndHud(page);
    }

    await expect(aria.locator('#room-code-display')).toHaveText(code);
    await expect(bram.locator('#room-code-display')).toHaveText(code);

    const font = await aria.evaluate(() => document.fonts.check('12px Kenpixel'));
    expect(font, 'Kenpixel failed to decode').toBe(true);

    const paths = artPaths(urls);
    expect(paths).not.toContain('/art/manifest.json');
    const unexpected = paths.filter((path) => !UI_SHELL_ART.has(path));
    expect(unexpected, `unexpected art requests: ${unexpected.join(', ')}`).toEqual([]);

    expect(errors).toEqual([]);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
