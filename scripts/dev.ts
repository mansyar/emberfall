/**
 * Runs the Vite client dev server (5173) and the Bun game server (3000) together.
 * Ctrl+C stops both. Vite proxies `/ws` to the Bun server (see client/vite.config.ts).
 *
 * Pass `--dev-console` to enable the dev console: the server child gets
 * `DEV_TOOLS=1` and Vite opens the client at `/?dev=1`. Without the flag the
 * environment and behavior are unchanged.
 */
const devConsole = process.argv.includes('--dev-console');

const clientArgs = ['bun', 'run', 'vite', '--config', 'client/vite.config.ts'];
if (devConsole) {
  clientArgs.push('--open', '/?dev=1');
}

const client = Bun.spawn(clientArgs, {
  stdio: ['inherit', 'inherit', 'inherit'],
});

const server = Bun.spawn(['bun', 'server/src/index.ts'], {
  stdio: ['inherit', 'inherit', 'inherit'],
  ...(devConsole ? { env: { ...process.env, DEV_TOOLS: '1' } } : {}),
});

if (devConsole) {
  console.log('Dev console enabled at http://localhost:5173/?dev=1 (backtick to open)');
}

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
