/**
 * Integration fixture: the real server with a shortened night table.
 *
 * `night-loop.test.ts` spawns this instead of `server/src/index.ts` so a night
 * transition happens inside a test's patience. Everything else — room registry,
 * WebSocket shell, snapshots — is the production path.
 */
import { LIGHT, NIGHTS, RUN } from '@emberfall/content';

import { createServer } from '../../server/src/server.ts';

const SHORT_NIGHT_MS = 400;
const SHORT_DAWN_MS = 300;

const port = Number(Bun.env.PORT ?? 3000);
const server = createServer({
  port,
  // Short nights must not spawn a boss: a boss night now ends on death, not on this clock.
  nights: NIGHTS.map(({ bossId: _bossId, ...night }) => ({
    ...night,
    durationMs: SHORT_NIGHT_MS,
  })),
  run: { ...RUN, dawnDurationMs: SHORT_DAWN_MS },
  light: LIGHT,
});

console.log(`Emberfall server listening on http://localhost:${server.port}`);
