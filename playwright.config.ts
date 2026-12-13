import { defineConfig } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  // P-2 decision (phase 3): implicit-timeout sites inherit this 15s rung,
  // the unified setup rung phase 2 applied explicitly to observed-failure
  // polls (dev-fixtures debug-hook polls, audio expect.poll sites, revive/
  // restart 15s class). Covers the remaining implicit sites: audio locator
  // assertions (popover/pressed/Esc), art HUD-label assertions, boss HUD
  // assertions, smoke implicit assertions, and any expect.poll without an
  // explicit timeout. Explicit per-site timeouts are unaffected.
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // The streaming reporter prints each failure at test end, so a job
  // cancelled at its timeout cannot mask the failure that mattered
  // (list/html only summarize at the end of the run).
  reporter: process.env.CI
    ? [['list'], ['./tests/e2e/streaming-reporter.ts'], ['html', { open: 'never' }]]
    : [['list'], ['./tests/e2e/streaming-reporter.ts']],
  // Self-contained local runs: bare `bun run test:e2e` builds then serves
  // the production bundle (mirroring the Dockerfile/CI container, which
  // serves on port 3000) so no manual server dance is needed. Gated off
  // whenever E2E_BASE_URL is set: the container smoke runner
  // (tests/e2e/run-smoke.ts) and CI both set it per spec, and starting a
  // second server there would break that path.
  ...(process.env.E2E_BASE_URL
    ? {}
    : {
        webServer: {
          command: 'bun run build && bun server/dist/index.js',
          url: 'http://127.0.0.1:3000/health',
          timeout: 300_000,
          reuseExistingServer: !process.env.CI,
          env: { DEV_TOOLS: '1' },
        },
      }),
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
