/**
 * Runs the Vite client dev server (5173) and the Bun game server (3000) together.
 * Ctrl+C stops both. Vite proxies `/ws` to the Bun server (see client/vite.config.ts).
 */
const client = Bun.spawn(['bun', 'run', 'vite', '--config', 'client/vite.config.ts'], {
  stdio: ['inherit', 'inherit', 'inherit'],
});

const server = Bun.spawn(['bun', 'server/src/index.ts'], {
  stdio: ['inherit', 'inherit', 'inherit'],
});

let stopping = false;

function stop(exitCode: number): void {
  if (stopping) {
    return;
  }
  stopping = true;
  client.kill();
  server.kill();
  process.exit(exitCode);
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

const [clientExit, serverExit] = await Promise.all([client.exited, server.exited]);
stop(clientExit === 0 && serverExit === 0 ? 0 : 1);
