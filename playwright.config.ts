import { defineConfig } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    headless: true,
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
    // Both clients render at once; the page without focus is otherwise throttled
    // to a few frames per second, which stretches the bleedout clock and the
    // 1.5 s revive channel far past their wall-clock budget.
    launchOptions: {
      args: [
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-features=CalculateNativeWinOcclusion',
        // Headless Linux CI has no PulseAudio/ALSA hardware; disabling audio
        // output avoids ALSA fallback hangs on close while keeping AudioContext alive.
        '--disable-audio-output',
      ],
    },
  },
});
