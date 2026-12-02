/**
 * Phase 2 smoke check.
 *
 * Boots the real server on an ephemeral port, waits for it to listen, then
 * requires `GET /health` to answer 200 with a well-formed body. Any failure
 * exits non-zero so the command can gate a deploy.
 */
const BOOT_TIMEOUT_MS = 10_000;
const HEALTH_TIMEOUT_MS = 5_000;
const POLL_MS = 25;

interface HealthBody {
  readonly status: string;
  readonly rooms: number;
  readonly players: number;
  readonly uptimeSeconds: number;
}

function fail(message: string, output?: string): never {
  console.error(`smoke: ${message}`);
  if (output !== undefined && output.trim().length > 0) {
    console.error(output.trim());
  }
  process.exit(1);
}

const server = Bun.spawn([process.execPath, 'server/src/index.ts'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: '0' },
  stdout: 'pipe',
  stderr: 'pipe',
});

// `fail()` exits directly, so reap the child on every path, not only success.
process.once('exit', () => {
  server.kill();
});

let output = '';

async function pump(stream: ReadableStream<Uint8Array>): Promise<void> {
  const decoder = new TextDecoder();
  try {
    for await (const chunk of stream) {
      output += decoder.decode(chunk, { stream: true });
    }
  } catch {
    // The stream is torn down when the child is killed; the buffer is enough.
  }
}

void pump(server.stdout);
void pump(server.stderr);

async function waitForPort(): Promise<number> {
  const deadline = Date.now() + BOOT_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const match = /listening on http:\/\/localhost:(\d+)/.exec(output);
    const port = match?.[1] === undefined ? undefined : Number(match[1]);
    if (port !== undefined && Number.isInteger(port) && port > 0) {
      return port;
    }
    if (server.exitCode !== null) {
      fail(`server exited with code ${server.exitCode} before listening`, output);
    }
    await Bun.sleep(POLL_MS);
  }

  return fail(`server did not listen within ${BOOT_TIMEOUT_MS} ms`, output);
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  return Reflect.get(value, key);
}

function parseHealth(body: unknown): HealthBody {
  const status = field(body, 'status');
  const rooms = field(body, 'rooms');
  const players = field(body, 'players');
  const uptimeSeconds = field(body, 'uptimeSeconds');

  if (status !== 'ok') {
    fail(`/health status was ${JSON.stringify(status)}`, output);
  }
  if (typeof rooms !== 'number' || typeof players !== 'number') {
    fail('/health did not report room and player counts', output);
  }
  if (typeof uptimeSeconds !== 'number') {
    fail('/health did not report uptimeSeconds', output);
  }

  return { status, rooms, players, uptimeSeconds };
}

async function checkHealth(port: number): Promise<HealthBody> {
  const url = `http://localhost:${port}/health`;
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let lastProblem = 'no response';

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status !== 200) {
        lastProblem = `HTTP ${response.status}`;
      } else {
        return parseHealth(await response.json());
      }
    } catch (error) {
      lastProblem = error instanceof Error ? error.message : String(error);
    }
    await Bun.sleep(POLL_MS);
  }

  return fail(`/health was not healthy within ${HEALTH_TIMEOUT_MS} ms (${lastProblem})`, output);
}

const port = await waitForPort();
const health = await checkHealth(port);

server.kill();
const summary = `rooms ${health.rooms}, players ${health.players}, uptime ${health.uptimeSeconds}s`;
console.log(`smoke: ok — /health 200 on port ${port} (${summary})`);
process.exit(0);
