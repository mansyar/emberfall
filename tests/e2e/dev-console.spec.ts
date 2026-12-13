import { expect, test } from '@playwright/test';

import {
  closeDevConsole,
  createDevRoom,
  joinDevRoom,
  readServerDevState,
  runDevCommand,
} from './dev-fixtures';

/**
 * AC-10: two real browsers in one room observe a forced night change and a
 * forced spawn, and dawn arrives on both after `skip`. Every command goes
 * through the real overlay and the real `/ws` text channel; the test never
 * calls server internals.
 */
test('two clients see a forced night, a forced spawn, and dawn from the dev console', async ({
  browser,
}) => {
  // CI-derived budget (runs 48966696158/48970563384/48976841348/48979342864):
  // passes 49.3s/~66s/~78s/~84s; censored >64s (48966696158 a1) and >100s x2
  // (48979342864 a2); cap = ceil5(1.5x100s bound).
  test.setTimeout(150_000);
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const aria = await contextA.newPage();
  const bram = await contextB.newPage();
  const errors: string[] = [];

  for (const page of [aria, bram]) {
    page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') {
        errors.push(`console: ${message.text()}`);
      }
    });
  }

  // Warm both browsers first so the room is not running alone while the second
  // page cold-loads; M1b nights end if the fire is left unattended too long.
  await Promise.all([aria.goto('/?dev=1'), bram.goto('/?dev=1')]);

  // Pause at creation (the revive/boss fixture pattern): the night clock
  // and fire must not run during Bram's join and the invulnerability loop
  // below. On a degraded full-suite runner that setup can outlast night
  // one's unattended-fire window, ending the run before the console
  // `pause on` lands (`night 4` then rejects with invalid_phase). The
  // console `pause on` below still drives the real overlay verb; it is
  // now an idempotent confirmation rather than the first freeze.
  const code = await createDevRoom(aria, 'Aria', false, { pause: true });
  // The join clears the creation pause; re-pause (confirmed on the server
  // dev-state readback) before the invulnerability loop so the loop never
  // burns sim time either.
  await joinDevRoom(bram, 'Bram', code, false, { pause: true });

  // Keep both avatars up while the commands land so a downed player cannot
  // interfere with the dawn overlay assertions.
  for (const page of [aria, bram]) {
    await expect
      // U-8: debug-hook readiness is a cross-client setup wait; 15s rung.
      .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 15_000 })
      .toBe(true);
    await page.evaluate(() => window.__emberfallDebug?.invulnerable());
  }

  // Pause first: without it, night four would spend its pulse budget and the
  // forced enemy count would race the natural spawner.
  await runDevCommand(aria, 'pause on', 'Paused.');
  await runDevCommand(aria, 'night 4', 'Night 4.');
  // `night` jumps may reset the pause; re-freeze through the overlay
  // (idempotent) before the clock/spawn edits, mirroring the boss freeze.
  await runDevCommand(aria, 'pause on', 'Paused.');
  // Ten minutes of night: a loaded runner can spend tens of seconds between two
  // commands, and a 60 s night would end underneath the assertions.
  await runDevCommand(aria, 'clock 600', 'Clock set to 600000 ms.');
  await runDevCommand(aria, 'spawn brute 1', 'Spawned 1 brute');

  for (const page of [aria, bram]) {
    await expect(page.locator('#night-label')).toHaveText('Night 4');
    await expect(page.locator('#enemy-count')).toHaveText('Enemies 1');
  }

  // The programmatic path reads the same server truth as the overlay.
  const data = await readServerDevState(bram);
  expect(data).not.toBeNull();
  expect(data?.night).toBe(4);
  expect(data?.enemies).toHaveLength(1);

  await runDevCommand(aria, 'skip', 'dawn');
  await closeDevConsole(aria);

  await expect(aria.locator('#dawn')).toBeVisible();
  await expect(bram.locator('#dawn')).toBeVisible();

  expect(errors).toEqual([]);

  // Close explicitly: manually created contexts are not covered by the test
  // fixture, and two leaked WebGL pages starve the next spec's renderer.
  await contextA.close();
  await contextB.close();
});
