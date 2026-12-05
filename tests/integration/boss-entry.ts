/**
 * Integration fixture for the Warden night.
 *
 * Nights around the boss night are shortened so a test can reach night 5 quickly;
 * night 5 itself stays long enough for a full attack-and-kill loop. The room
 * registry, WebSocket shell, and snapshot path are the production ones.
 */
import { LIGHT, NIGHTS, RUN } from '@emberfall/content';

import { createServer } from '../../server/src/server.ts';

const SHORT_NIGHT_MS = 100;
const BOSS_NIGHT_MS = 15_000;
const SHORT_DAWN_MS = 300;

const port = Number(Bun.env.PORT ?? 3000);
const server = createServer({
  port,
  nights: NIGHTS.map((night) => ({
    ...night,
    durationMs: night.night === 5 ? BOSS_NIGHT_MS : SHORT_NIGHT_MS,
  })),
  run: { ...RUN, dawnDurationMs: SHORT_DAWN_MS },
  light: LIGHT,
});

console.log(`Emberfall server listening on http://localhost:${server.port}`);
