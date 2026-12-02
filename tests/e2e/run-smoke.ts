import { spawn, spawnSync } from 'node:child_process';

/** Starts the built image, runs the two-client smoke against it, and cleans up. */
const IMAGE = 'emberfall:test';
const SPEC = 'tests/e2e/smoke.spec.ts';
const container = `emberfall-e2e-${process.pid}`;
let started = false;

function docker(args: string[]): string {
  const result = spawnSync('docker', args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`docker ${args.join(' ')} failed:\n${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

function cleanup(): void {
  if (!started) return;
  started = false;
  spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
}

process.on('exit', cleanup);

async function waitForHealth(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      // The port is not accepting connections yet.
    }
    await Bun.sleep(250);
  }
  throw new Error(`container did not become healthy at ${baseUrl}/health`);
}

async function runPlaywright(baseUrl: string): Promise<number> {
  const child = spawn(process.execPath, ['x', 'playwright', 'test', SPEC], {
    stdio: 'inherit',
    env: { ...process.env, E2E_BASE_URL: baseUrl },
  });

  return await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function main(): Promise<number> {
  const external = process.env.E2E_BASE_URL;
  if (external) {
    return runPlaywright(external);
  }

  docker(['image', 'inspect', IMAGE, '--format', '{{.Id}}']);
  docker(['run', '-d', '--rm', '--name', container, '-p', '0:3000', IMAGE]);
  started = true;

  const published = docker(['port', container, '3000']);
  const port = published.split(/\r?\n/).pop()?.split(':').pop();
  if (!port) throw new Error(`could not read the published port from "${published}"`);

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForHealth(baseUrl);

  try {
    return await runPlaywright(baseUrl);
  } finally {
    cleanup();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  cleanup();
}
