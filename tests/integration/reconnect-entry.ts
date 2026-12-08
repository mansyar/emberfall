/**
 * Integration fixture: the real server with a short reconnect window.
 *
 * `reconnect.test.ts` spawns this so a forfeited seat is swept inside a test's
 * patience. The production window stays 60 s; everything else is the real boot
 * path, including the 20 Hz tick that drives expiry.
 */
import { createServer } from '../../server/src/server.ts';

const port = Number(Bun.env.PORT ?? 3000);
const server = createServer({ port, reconnectWindowMs: 300 });

console.log(`Emberfall server listening on http://localhost:${server.port}`);
