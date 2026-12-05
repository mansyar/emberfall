/**
 * Integration fixture: the real server with a night long enough to bill a
 * stoke hold. The shared 400 ms night expires before the stop under load,
 * because a room's join/snapshot chain can consume the whole night once many
 * vitest files run in parallel. A 1,500 ms night leaves room for a 120–150 ms
 * hold and several snapshots while the dawn still lands inside the test's
 * 4 s waits. Everything else — room registry, WebSocket shell, snapshots — is
 * the production path.
 */
import { LIGHT, NIGHTS, RUN } from '@emberfall/content';

import { createServer } from '../../server/src/server.ts';

const SHORT_NIGHT_MS = 1_500;
const SHORT_DAWN_MS = 300;

const port = Number(Bun.env.PORT ?? 3000);
const server = createServer({
  port,
  nights: NIGHTS.map((night) => ({ ...night, durationMs: SHORT_NIGHT_MS })),
  run: { ...RUN, dawnDurationMs: SHORT_DAWN_MS },
  light: LIGHT,
});

console.log(`Emberfall server listening on http://localhost:${server.port}`);
