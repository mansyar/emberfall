import { expect, test, type Page } from '@playwright/test';

import {
  createDevRoom,
  devVerb,
  pauseConfirmed,
  pinClockWhilePaused,
  unpauseConfirmed,
} from './dev-fixtures';

interface RecentCue {
  readonly cueId: string;
  readonly atMs: number;
  readonly remote: boolean;
}

interface AudioMix {
  readonly fireHpRatio: number;
  readonly enemyCount: number;
  readonly crackle: number;
  readonly wind: number;
  readonly nightPulse: number;
}

interface AudioState {
  readonly unlocked: boolean;
  readonly suspended: boolean;
  readonly muted: boolean;
  readonly musicState: string;
  readonly mix: AudioMix;
  readonly recentCues: readonly RecentCue[];
}

function watchErrors(page: Page, pageErrors: string[], consoleErrors: string[]): void {
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
}

async function audioState(page: Page): Promise<AudioState | null> {
  return page.evaluate(() => window.__emberfallDebug?.getAudioState() ?? null);
}

function hasCue(state: AudioState | null, cueId: string): boolean {
  return state?.recentCues.some((cue) => cue.cueId === cueId) ?? false;
}

async function setRangeValue(page: Page, selector: string, value: number): Promise<void> {
  await page.locator(selector).evaluate((element, next) => {
    const input = element as unknown as HTMLInputElement;
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

test('Lobby volume and mute persist across reloads, M is suppressed while typing, and settings sync to the HUD', async ({
  browser,
}) => {
  // CI-derived budget (run 48966696158): censored >31 s attempt 1, passed 21.2 s
  // attempt 2; cap = ceil5(1.5x31s).
  test.setTimeout(50_000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  watchErrors(page, pageErrors, consoleErrors);

  try {
    await page.goto('/?dev=1');

    await page.locator('#lobby-audio-toggle').click();
    await expect(page.locator('#lobby-audio-popover')).toBeVisible();
    await expect(page.locator('#lobby-audio-toggle')).toHaveAttribute('aria-expanded', 'true');

    await setRangeValue(page, '#lobby-audio-master', 40);
    await setRangeValue(page, '#lobby-audio-music', 25);
    await expect(page.locator('#lobby-audio-master-value')).toHaveText('40%');
    await expect(page.locator('#lobby-audio-music-value')).toHaveText('25%');

    await page.locator('#lobby-audio-mute').click();
    await expect(page.locator('#lobby-audio-mute')).toHaveAttribute('aria-pressed', 'true');
    const saved = await page.evaluate(() => localStorage.getItem('emberfall.audio.v1'));
    expect(saved).not.toBeNull();
    expect(JSON.parse(saved ?? '{}')).toMatchObject({ master: 0.4, music: 0.25, muted: true });

    await page.reload();
    await expect(page.locator('#lobby-audio-mute')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#lobby-audio-master')).toHaveValue('40');
    await expect(page.locator('#lobby-audio-music')).toHaveValue('25');

    await page.locator('#lobby-audio-mute').click();
    await expect(page.locator('#lobby-audio-mute')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#display-name').focus();
    await page.keyboard.type('Mila');
    await expect(page.locator('#display-name')).toHaveValue('Mila');
    await expect(page.locator('#lobby-audio-mute')).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('button', { name: 'Create room' }).click();
    await expect(page.locator('.playfield-canvas')).toBeVisible();
    // Pin the clock while confirmed paused; the HUD sync reads below run
    // against the frozen snapshot.
    await pinClockWhilePaused(page);
    await page.evaluate(() => window.__emberfallDebug?.invulnerable());
    await expect(page.locator('#hud-audio-master')).toHaveValue('40');
    await expect(page.locator('#hud-audio-music')).toHaveValue('25');
    await expect(page.locator('#hud-audio-mute')).toHaveAttribute('aria-pressed', 'false');

    const hudAudioBox = await page.locator('#hud-audio').boundingBox();
    const hudRoomBox = await page.locator('.hud-room').boundingBox();
    expect(hudAudioBox).not.toBeNull();
    expect(hudRoomBox).not.toBeNull();
    if (hudAudioBox && hudRoomBox) {
      expect(hudAudioBox.y).toBeGreaterThanOrEqual(hudRoomBox.y + hudRoomBox.height);
    }

    // The toggle/Esc/M probes below are real pointer+keyboard input. A
    // paused solo snapshot opens the Esc menu, which intercepts the toggle
    // click, and the client suppresses keyboard input while paused — so
    // release the room for exactly this segment (timescale 1, clock still
    // pinned at 3600 s), then re-pause (confirmed). The solo-Esc product
    // behaviour itself stays live, as in smoke.spec.ts (#8/#24).
    await unpauseConfirmed(page, { timeScale: 1 });
    try {
      await page.locator('#hud-audio-toggle').click();
      await expect(page.locator('#hud-audio-popover')).toBeVisible();
      await expect(page.locator('#hud-audio-toggle')).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(page.locator('#hud-audio-popover')).toBeHidden();
      await expect(page.locator('#hud-audio-toggle')).toHaveAttribute('aria-expanded', 'false');

      // Solo Esc also opens the pause menu (FR-5); dismiss it before canvas input.
      await expect(page.locator('#esc-menu')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#esc-menu')).toBeHidden();

      await page.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('m');
      await expect(page.locator('#hud-audio-mute')).toHaveAttribute('aria-pressed', 'true');
      // U-2: explicit 15s rung (was the implicit config timeout) for telemetry polls.
      await expect
        .poll(async () => (await audioState(page))?.muted ?? false, { timeout: 15_000 })
        .toBe(true);
    } finally {
      await pauseConfirmed(page);
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('live match audio telemetry follows cues, dynamic mix, Night 10, restart and leave', async ({
  browser,
}) => {
  // CI-derived budget (runs 48966696158/48970563384/48976841348/48979342864):
  // passes 19.5s/28.4s/32.7s/33.0s/34.9s; censored >30s (48966696158 a1) and
  // >45s x2 (48979342864 a2); cap = ceil5(1.5x45s bound).
  test.setTimeout(70_000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  watchErrors(page, pageErrors, consoleErrors);

  try {
    await page.goto('/?dev=1');
    await createDevRoom(page, 'Aria', false, { invulnerable: true, pause: true });
    // Freeze the room (confirmed paused, clock pinned) for the telemetry
    // reads; only the dash keypress below needs a running segment.
    await pinClockWhilePaused(page);

    await expect
      .poll(async () => (await audioState(page))?.unlocked ?? false, { timeout: 15_000 })
      .toBe(true);
    await expect
      .poll(async () => (await audioState(page))?.musicState ?? '', { timeout: 15_000 })
      .toBe('night');
    await expect
      .poll(async () => (await audioState(page))?.recentCues.length ?? 0, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const initial = await audioState(page);
    expect(initial).not.toBeNull();
    if (initial === null) {
      throw new Error('The audio telemetry getter is not installed.');
    }
    expect(initial.recentCues.length).toBeLessThanOrEqual(50);
    await expect
      .poll(async () => hasCue(await audioState(page), 'progression.night_start'), {
        timeout: 15_000,
      })
      .toBe(true);

    // Dash input is suppressed while paused, so release the room at
    // timescale 1 for the keypress only, then re-pause (confirmed).
    await unpauseConfirmed(page, { timeScale: 1 });
    try {
      await page.locator('.playfield-canvas').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('Space');
      await expect
        .poll(async () => hasCue(await audioState(page), 'combat.dash'), { timeout: 15_000 })
        .toBe(true);
    } finally {
      await pauseConfirmed(page);
    }

    const baseline = await audioState(page);
    expect(baseline).not.toBeNull();
    if (baseline === null) {
      throw new Error('The audio telemetry getter is not installed.');
    }
    await devVerb(page, 'spawn swarmling 12');
    await expect
      .poll(async () => (await audioState(page))?.mix.enemyCount ?? 0, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(12);
    await devVerb(page, 'set fire - hp 30');
    await expect
      .poll(async () => (await audioState(page))?.mix.fireHpRatio ?? 1, { timeout: 15_000 })
      .toBeLessThanOrEqual(0.3);
    const damaged = await audioState(page);
    expect(damaged).not.toBeNull();
    if (damaged === null) {
      throw new Error('The audio telemetry getter is not installed.');
    }
    expect(damaged.mix.crackle).toBeLessThan(baseline.mix.crackle);
    expect(damaged.mix.nightPulse).toBeGreaterThan(baseline.mix.nightPulse);
    await expect
      .poll(async () => hasCue(await audioState(page), 'campfire.hit'), { timeout: 15_000 })
      .toBe(true);

    await devVerb(page, 'phase dawn');
    await expect
      .poll(async () => (await audioState(page))?.musicState ?? '', { timeout: 15_000 })
      .toBe('dawn');
    await expect
      .poll(async () => hasCue(await audioState(page), 'progression.dawn_jingle'), {
        timeout: 15_000,
      })
      .toBe(true);

    await devVerb(page, 'night 10');
    await expect
      .poll(async () => (await audioState(page))?.musicState ?? '', { timeout: 15_000 })
      .toBe('night10');
    // Night jumps may reset the pause; re-freeze (confirmed) so the restart
    // below is the only reset in this segment.
    await pauseConfirmed(page);

    await devVerb(page, 'restart');
    await expect
      .poll(async () => (await audioState(page))?.musicState ?? '', { timeout: 15_000 })
      .toBe('night');
    await expect
      .poll(async () => (await audioState(page))?.mix.fireHpRatio ?? 0, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(0.99);

    await page.evaluate(() => window.__emberfallDebug?.leaveRoom());
    await expect(page.locator('#lobby')).toBeVisible({ timeout: 15_000 });

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
