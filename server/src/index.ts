/**
 * Server entry point. All behaviour lives in `createServer` so tests and the
 * smoke script can boot the same code on an ephemeral port; this file only
 * starts it for `bun server/src/index.ts`.
 */
import { createServer } from './server.ts';

if (import.meta.main) {
  const port = Number(Bun.env.PORT ?? 3000);
  const server = createServer({
    port,
    databasePath: Bun.env.DATABASE_PATH ?? 'data/emberfall.sqlite',
  });
  console.log(`Emberfall server listening on http://localhost:${server.port}`);
}
