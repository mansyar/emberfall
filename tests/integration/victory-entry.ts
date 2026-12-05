/**
 * Integration fixture: the real server with a fast-forward night table.
 *
 * `full-run.test.ts` spawns this so all ten nights and their dawns fit inside a
 * test: each night is 180 ms and each dawn 90 ms. Room registry, WebSocket
 * shell, spawning, dawn offers, and snapshots are the production path.
 */
import { LIGHT, NIGHTS, RUN } from '@emberfall/content';

import { createServer } from '../../server/src/server.ts';

const FAST_NIGHT_MS = 180;
const FAST_DAWN_MS = 90;

const port = Number(Bun.env.PORT ?? 3000);
const server = createServer({
  port,
  // This fixture fast-forwards every night; the Warden's night must not spawn
  // a boss whose clock no longer ends on the table duration.
  nights: NIGHTS.map(({ bossId: _bossId, ...night }) => ({
    ...night,
    durationMs: FAST_NIGHT_MS,
  })),
  run: { ...RUN, dawnDurationMs: FAST_DAWN_MS },
  light: LIGHT,
});

console.log(`Emberfall server listening on http://localhost:${server.port}`);
