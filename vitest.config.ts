import { defineConfig } from 'vitest/config';

const DEFAULT_MAX_WORKERS = 4;
const UNIT_TIMEOUT_MS = 5_000;
const INTEGRATION_TIMEOUT_MS = 30_000;

/**
 * Bounds the fork pool so parallel worktrees cannot oversubscribe the box.
 * Invalid values fall back to the default instead of failing the whole run.
 */
export function resolveMaxWorkers(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_MAX_WORKERS;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_WORKERS;
}

/**
 * Unit and integration tests. Coverage gates the pure shared/server logic that
 * runs in-process; the HTTP/WebSocket shell (`server/src/server.ts`) is covered
 * by the spawned-server integration suite and the container E2E.
 */
export default defineConfig({
  test: {
    maxWorkers: resolveMaxWorkers(process.env.VITEST_MAX_WORKERS),
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          testTimeout: UNIT_TIMEOUT_MS,
          hookTimeout: UNIT_TIMEOUT_MS,
        },
      },
      {
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          testTimeout: INTEGRATION_TIMEOUT_MS,
          hookTimeout: INTEGRATION_TIMEOUT_MS,
        },
      },
      {
        // Catch-all for colocated package-level tests; keeps pre-project
        // discovery without double-discovering the unit/integration trees.
        test: {
          name: 'package',
          include: ['**/*.test.ts'],
          exclude: [
            '**/node_modules/**',
            '**/dist/**',
            'tests/e2e/**',
            'tests/unit/**',
            'tests/integration/**',
          ],
          testTimeout: UNIT_TIMEOUT_MS,
          hookTimeout: UNIT_TIMEOUT_MS,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: [
        'shared/src/**/*.ts',
        'server/src/broadcast.ts',
        'server/src/dev.ts',
        'server/src/handlers.ts',
        'server/src/rooms.ts',
        'server/src/session.ts',
        'server/src/static.ts',
        'server/src/sim/**/*.ts',
      ],
      reporter: ['text', 'json-summary'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
