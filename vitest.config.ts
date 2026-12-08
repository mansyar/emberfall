import { defineConfig } from 'vitest/config';

/**
 * Unit and integration tests. Coverage gates the pure shared/server logic that
 * runs in-process; the HTTP/WebSocket shell (`server/src/server.ts`) is covered
 * by the spawned-server integration suite and the container E2E.
 */
export default defineConfig({
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/e2e/**'],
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
