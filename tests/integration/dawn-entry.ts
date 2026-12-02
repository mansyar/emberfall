/**
 * Integration fixture: the real server with short nights and a wide dawn.
 *
 * `dawn-cards.test.ts` needs the dawn window to stay open long enough to read
 * private offers and answer them, so nights are compressed but dawn is not.
 */
import { LIGHT, NIGHTS, RUN } from '@emberfall/content';

import { createServer } from '../../server/src/server.ts';

const SHORT_NIGHT_MS = 300;
const WIDE_DAWN_MS = 4000;

const port = Number(Bun.env.PORT ?? 3000);
const server = createServer({
  port,
  nights: NIGHTS.map((night) => ({ ...night, durationMs: SHORT_NIGHT_MS })),
  run: { ...RUN, dawnDurationMs: WIDE_DAWN_MS },
  light: LIGHT,
});

console.log(`Emberfall server listening on http://localhost:${server.port}`);
