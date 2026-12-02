/**
 * Phase 4 container smoke check.
 *
 * Runs the `emberfall:test` image, waits for `/health`, requires the client at
 * `/`, then always removes the container. The image must exist; the phase
 * verification command builds it first.
 */
const IMAGE = 'emberfall:test';
const CONTAINER = `emberfall-smoke-${process.pid}`;
const PORT_TIMEOUT_MS = 5_000;
const HEALTH_TIMEOUT_MS = 20_000;
const POLL_MS = 100;
const REQUEST_TIMEOUT_MS = 2_000;

interface DockerResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

let containerRunning = false;

function docker(args: string[]): DockerResult {
  const result = Bun.spawnSync({
    cmd: ['docker', ...args],
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    code: result.exitCode ?? 1,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

function removeContainer(): void {
  if (!containerRunning) {
    return;
  }
  docker(['rm', '--force', CONTAINER]);
  containerRunning = false;
}

function fail(message: string): never {
  console.error(`container-smoke: ${message}`);
  if (containerRunning) {
    const logs = docker(['logs', CONTAINER]);
    const text = `${logs.stdout}${logs.stderr}`.trim();
    if (text.length > 0) {
      console.error(text);
    }
  }
  removeContainer();
  process.exit(1);
}

function readHostPort(): number {
  const deadline = Date.now() + PORT_TIMEOUT_MS;
  let lastProblem = 'no port mapping';

  while (Date.now() < deadline) {
    const result = docker(['port', CONTAINER, '3000']);
    if (result.code !== 0) {
      lastProblem = result.stderr.trim();
    } else {
      const match = /:(\d+)\s*$/m.exec(result.stdout);
      if (match?.[1] !== undefined) {
        const port = Number(match[1]);
        if (Number.isInteger(port) && port > 0) {
          return port;
        }
      }
    }
    Bun.sleepSync(POLL_MS);
  }

  return fail(`could not read the host port within ${PORT_TIMEOUT_MS} ms (${lastProblem})`);
}

async function waitForHealth(port: number): Promise<void> {
  const url = `http://127.0.0.1:${port}/health`;
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let lastProblem = 'no response';

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (response.status !== 200) {
        lastProblem = `HTTP ${response.status}`;
      } else {
        const body: unknown = await response.json();
        const status =
          typeof body === 'object' && body !== null ? Reflect.get(body, 'status') : undefined;
        if (status === 'ok') {
          return;
        }
        lastProblem = `status ${JSON.stringify(status)}`;
      }
    } catch (error) {
      lastProblem = error instanceof Error ? error.message : String(error);
    }
    await Bun.sleep(POLL_MS);
  }

  fail(`/health was not healthy within ${HEALTH_TIMEOUT_MS} ms (${lastProblem})`);
}

async function checkClient(port: number): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${port}/`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status !== 200) {
    fail(`/ returned HTTP ${response.status}`);
  }

  const html = await response.text();
  if (!html.includes('Emberfall')) {
    fail('/ did not serve the Emberfall client');
  }
}

const image = docker(['image', 'inspect', '--format', '{{.Id}}', IMAGE]);
if (image.code !== 0) {
  fail(`image ${IMAGE} is missing; run \`docker build -t ${IMAGE} .\` first.`);
}

try {
  const started = docker([
    'run',
    '--detach',
    '--rm',
    '--name',
    CONTAINER,
    '--publish',
    '0:3000',
    IMAGE,
  ]);
  if (started.code !== 0) {
    fail(`docker run failed: ${started.stderr.trim()}`);
  }
  containerRunning = true;

  const port = readHostPort();
  await waitForHealth(port);
  await checkClient(port);

  console.log(`container-smoke: ok — /health 200 and the client served on host port ${port}`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  removeContainer();
}
