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
  nights: NIGHTS.map((night) => ({ ...night, durationMs: FAST_NIGHT_MS })),
  run: { ...RUN, dawnDurationMs: FAST_DAWN_MS },
  light: LIGHT,
});

console.log(`Emberfall server listening on http://localhost:${server.port}`);
