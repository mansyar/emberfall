import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Starts the built image, runs browser E2E specs against it, and cleans up.
 * The container enables `DEV_TOOLS` so the dev-console spec can drive the real
 * text channel; the smoke spec keeps using the normal `?debug=1` surface.
 *
 * Spec selection: with `E2E_BASE_URL` unset (the local Docker path) only
 * `tests/e2e/smoke.spec.ts` runs by default, so `bun run test:e2e:smoke`
 * stays a ~1-minute check; set `E2E_ALL_SPECS=1` for the full local suite.
 * With `E2E_BASE_URL` set (CI/external runner) every spec runs, unchanged,
 * unless `E2E_SHARD` is set.
 * `E2E_SHARD=1|2|3|4` (CI matrix) runs only that balanced shard group below;
 * across the four shards every spec runs exactly once.
 */
const SPEC_GLOB = 'tests/e2e/*.spec.ts';
const SMOKE_SPEC = 'tests/e2e/smoke.spec.ts';
/**
 * Balanced CI shards (evidence: verification/phase-3.md in track
 * 20261212-e2e-speed-determinism). Each group sums to roughly 300 s of
 * measured local per-spec time, so the longest shard — not the suite sum —
 * sets CI wall time. The union must equal the spec glob exactly; specFiles
 * fails loudly if a spec is added without extending this table.
 * Rebalanced after CI run 48966696158 (verification/phase-4.md): restart
 * moved shard 2 -> 3 — shard 2's healthy CI wall exceeded the 15m job
 * timeout with it, while shard 3 finished in 7.7m with ~7m slack.
 * Split 3 -> 4 after CI run 48970563384 (verification/phase-4.md):
 * shard 3's healthy wall was 15.05m with all tests passing, so the old
 * shard 3 divides into restart+revive (~426 s healthy) and the rest
 * (~400 s healthy), each comfortably under the 15m bar.
 */
const SPEC_SHARDS: string[][] = [
  ['tests/e2e/arenas.spec.ts'],
  ['tests/e2e/boss.spec.ts', 'tests/e2e/host.spec.ts'],
  ['tests/e2e/restart.spec.ts', 'tests/e2e/revive.spec.ts'],
  [
    'tests/e2e/art.spec.ts',
    'tests/e2e/audio.spec.ts',
    'tests/e2e/dev-console.spec.ts',
    'tests/e2e/reconnect.spec.ts',
    'tests/e2e/smoke.spec.ts',
    'tests/e2e/stoke.spec.ts',
  ],
];
const LOCAL_PLAYWRIGHT_CLI = resolve(process.cwd(), 'node_modules/@playwright/test/cli.js');
const DOCKERFILE = new URL('../../Dockerfile', import.meta.url);
const DOCKER_REMEDY = 'Install and start Docker, or set E2E_BASE_URL to an external runner URL.';
const LARGE_MAX_BUFFER = 64 * 1024 * 1024;
const container = `emberfall-e2e-${process.pid}`;
let started = false;

export interface ImageIdentity {
  tag: string;
  head: string;
  dockerfileHash: string;
  treeHash: string;
  worktreeHash: string;
  worktree: string;
}

/** An untracked non-ignored file: path relative to the repo root plus raw bytes. */
export interface UntrackedFile {
  path: string;
  contents: Buffer;
}

function hash12(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12);
}

/**
 * Hashes tracked changes (`git diff HEAD`) plus the normalized path and raw
 * bytes of every untracked non-ignored file. Pure: identical inputs always
 * produce the same hash, and a clean tree produces the constant empty-state
 * hash. Exported so evidence can prove that without Docker.
 */
export function deriveTreeHash(diff: string, untracked: ReadonlyArray<UntrackedFile>): string {
  const hash = createHash('sha256');
  hash.update(`diff\0${diff.length}\0${diff}`);
  const entries = untracked
    .map((file) => ({ path: file.path.replace(/\\/g, '/'), contents: file.contents }))
    .sort((a, b) => a.path.localeCompare(b.path));
  for (const entry of entries) {
    hash.update(`path\0${entry.path.length}\0${entry.path}`);
    hash.update(`bytes\0${entry.contents.length}\0`);
    hash.update(entry.contents);
  }
  return hash.digest('hex').slice(0, 12);
}

/**
 * Pure derivation: the same worktree, HEAD, Dockerfile and working-tree state
 * produce the same tag, while a change in any of them — including an
 * uncommitted edit or a new untracked file — produces a different one.
 * Exported so evidence can prove that without Docker.
 */
export function deriveImageIdentity(
  worktree: string,
  head: string,
  dockerfile: string,
  treeHash: string,
): ImageIdentity {
  const normalizedWorktree = worktree.replace(/\\/g, '/');
  const worktreeHash = hash12(normalizedWorktree);
  const dockerfileHash = hash12(dockerfile);
  return {
    tag: `emberfall:e2e-${worktreeHash}-${head.slice(0, 7)}-${dockerfileHash}-${treeHash}`,
    head,
    dockerfileHash,
    treeHash,
    worktreeHash,
    worktree: normalizedWorktree,
  };
}

function runChecked(command: string, args: string[], maxBuffer = LARGE_MAX_BUFFER): string {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer });
  if (result.error) {
    throw new Error(`${command} ${args.join(' ')} failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed:\n${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

function docker(args: string[]): string {
  return runChecked('docker', args);
}

/**
 * Live working-tree state: `git diff HEAD` covers tracked staged+unstaged
 * changes, and untracked non-ignored files are hashed by relative path and raw
 * bytes. `.conductor/` is gitignored, so probe artifacts never affect it.
 */
export function currentTreeHash(): string {
  const worktree = runChecked('git', ['rev-parse', '--show-toplevel']);
  const diff = runChecked('git', ['diff', 'HEAD']);
  // `-z` keeps non-ASCII/special filenames raw instead of C-style quoted, and
  // the output is consumed untrimmed so leading/trailing-space names survive.
  const listing = spawnSync(
    'git',
    ['ls-files', '--others', '--exclude-standard', '--full-name', '-z'],
    { cwd: worktree, encoding: 'utf8', maxBuffer: LARGE_MAX_BUFFER },
  );
  if (listing.error) {
    throw new Error(`git ls-files failed: ${listing.error.message}`);
  }
  if (listing.status !== 0) {
    throw new Error(`git ls-files failed:\n${listing.stderr || listing.stdout}`);
  }
  const untracked: UntrackedFile[] = (listing.stdout ?? '')
    .split('\0')
    .filter((path) => path.length > 0)
    .map((path) => ({ path, contents: readFileSync(resolve(worktree, path)) }));
  return deriveTreeHash(diff, untracked);
}

function currentImageIdentity(): ImageIdentity {
  return deriveImageIdentity(
    runChecked('git', ['rev-parse', '--show-toplevel']),
    runChecked('git', ['rev-parse', 'HEAD']),
    readFileSync(DOCKERFILE, 'utf8'),
    currentTreeHash(),
  );
}

/** Fail before any Playwright work when Docker cannot serve the smoke run. */
function ensureDocker(): void {
  const probe = spawnSync('docker', ['--version'], { encoding: 'utf8' });
  if (probe.error) {
    const code = 'code' in probe.error ? probe.error.code : undefined;
    const reason = code === 'ENOENT' ? 'Docker CLI not found' : probe.error.message;
    throw new Error(
      `Docker is required for the local E2E smoke runner: ${reason}. ${DOCKER_REMEDY}`,
    );
  }
  if (probe.status !== 0) {
    throw new Error(
      `Docker is required for the local E2E smoke runner; docker --version exited ` +
        `${probe.status}: ${(probe.stderr || probe.stdout).trim()}. ${DOCKER_REMEDY}`,
    );
  }
  const daemon = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
    encoding: 'utf8',
  });
  if (daemon.error || daemon.status !== 0) {
    const reason = daemon.error?.message ?? (daemon.stderr || daemon.stdout).trim();
    throw new Error(
      `Docker is required for the local E2E smoke runner; daemon unavailable: ` +
        `${reason}. ${DOCKER_REMEDY}`,
    );
  }
}

function imageExists(tag: string): boolean {
  const result = spawnSync('docker', ['image', 'inspect', tag, '--format', '{{.Id}}'], {
    encoding: 'utf8',
  });
  return result.status === 0;
}

/** Build-if-stale: the tag embeds HEAD, Dockerfile and working-tree hashes. */
function buildImage(identity: ImageIdentity): void {
  console.log(`building ${identity.tag} ...`);
  const result = spawnSync(
    'docker',
    [
      'build',
      '--tag',
      identity.tag,
      '--label',
      `org.emberfall.head=${identity.head}`,
      '--label',
      `org.emberfall.dockerfile=${identity.dockerfileHash}`,
      '--label',
      `org.emberfall.worktree=${identity.worktreeHash}`,
      '--file',
      'Dockerfile',
      '.',
    ],
    // Stream build output live: buffering it until the build finished made a
    // cold build look hung (minutes of silence), and failures now show inline.
    { stdio: 'inherit' },
  );
  if (result.error) {
    throw new Error(`docker build for ${identity.tag} failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`docker build failed for ${identity.tag} (exit ${result.status})`);
  }
}

function cleanup(): void {
  if (!started) return;
  started = false;
  spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
}

/**
 * FR-5 diagnostics: print the tail of the container logs after a spec
 * failure, before cleanup removes the container. Best-effort only — a
 * logs fetch failure must never mask the spec result or change the exit
 * code. Only meaningful for the container this runner started; the
 * external-runner path (E2E_BASE_URL set) owns no container to log.
 */
function printContainerLogTail(): void {
  if (!started) return;
  try {
    const result = spawnSync('docker', ['logs', '--tail', '200', container], {
      encoding: 'utf8',
      maxBuffer: LARGE_MAX_BUFFER,
    });
    const text = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
    if (text.length > 0) {
      console.error(`\n--- tail of container logs (${container}) ---\n${text}`);
    }
  } catch {
    // Diagnostics only; retain-on-failure traces remain the fallback.
  }
}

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

function specFiles(): string[] {
  // Playwright matches the argument as a regex against forward-slash paths.
  const all = [...new Bun.Glob(SPEC_GLOB).scanSync({ cwd: process.cwd() })]
    .map((spec) => spec.split('\\').join('/'))
    .sort();
  // CI sharding: one matrix job per group, each against its own container.
  // Validating the partition against the glob keeps a new spec from being
  // silently dropped from (or duplicated across) shards.
  const shardEnv = process.env.E2E_SHARD;
  if (shardEnv) {
    if (process.env.E2E_ALL_SPECS === '1') {
      throw new Error('E2E_SHARD and E2E_ALL_SPECS=1 are mutually exclusive; set only one.');
    }
    const shard = Number(shardEnv);
    const group = SPEC_SHARDS[shard - 1];
    if (!Number.isInteger(shard) || !group) {
      throw new Error(
        `E2E_SHARD must be an integer in 1..${SPEC_SHARDS.length}, got "${shardEnv}"`,
      );
    }
    const covered = SPEC_SHARDS.flat().sort();
    if (covered.join('\n') !== all.join('\n')) {
      throw new Error(
        `SPEC_SHARDS partition does not match ${SPEC_GLOB} (covered: ${covered.join(', ')}; ` +
          `found: ${all.join(', ')}). Update the partition in tests/e2e/run-smoke.ts.`,
      );
    }
    return all.filter((spec) => group.includes(spec));
  }
  // Local Docker path defaults to the smoke spec only (see header comment);
  // the external/CI path (E2E_BASE_URL set) and E2E_ALL_SPECS=1 run everything.
  if (process.env.E2E_BASE_URL || process.env.E2E_ALL_SPECS === '1') return all;
  if (!all.includes(SMOKE_SPEC)) {
    throw new Error(
      `${SMOKE_SPEC} (${SPEC_GLOB}) is missing; the local smoke default selected no specs.`,
    );
  }
  return all.filter((spec) => spec === SMOKE_SPEC);
}

/**
 * Fail fast when Playwright is not installed in this worktree. Without
 * node_modules, `bun x playwright` silently fetches an unpinned
 * playwright@latest into a temp dir and every spec then fails resolving
 * @playwright/test — slow to diagnose and never the pinned version.
 */
function ensurePlaywrightInstalled(): void {
  if (!existsSync(LOCAL_PLAYWRIGHT_CLI)) {
    throw new Error(
      'Playwright is not installed in this worktree (missing node_modules/@playwright/test). ' +
        'Run `bun install` first.',
    );
  }
}

function runSpec(baseUrl: string, spec: string): Promise<number> {
  const child = spawn(process.execPath, ['x', 'playwright', 'test', spec], {
    stdio: 'inherit',
    env: { ...process.env, E2E_BASE_URL: baseUrl },
  });

  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

/**
 * One browser process per spec file. Every spec opens two WebGL clients, and
 * churning a dozen contexts through a single browser has hung a renderer on
 * low-end GPUs: the page stops consuming snapshots and the spec times out on a
 * frozen clock. A fresh browser per file keeps a hang inside one spec.
 */
async function runPlaywright(baseUrl: string): Promise<number> {
  const specs = specFiles();
  if (specs.length === 0) {
    throw new Error('No E2E specs selected; refusing to pass vacuously.');
  }
  const failed: string[] = [];
  for (const spec of specs) {
    console.log(`\n=== ${spec} ===`);
    if ((await runSpec(baseUrl, spec)) !== 0) failed.push(spec);
  }
  if (failed.length > 0) {
    console.error(`\nfailed: ${failed.join(', ')}`);
    return 1;
  }
  return 0;
}

async function main(): Promise<number> {
  ensurePlaywrightInstalled();
  // Validate shard selection/partition before any Docker work so a bad
  // E2E_SHARD (or a spec added without extending SPEC_SHARDS) fails fast.
  void specFiles();
  // An external runner owns its environment; it must start its server with
  // DEV_TOOLS=1 for the dev-console spec to pass. No Docker calls here.
  const external = process.env.E2E_BASE_URL;
  if (external) {
    return runPlaywright(external);
  }

  ensureDocker();
  const identity = currentImageIdentity();
  console.log(`E2E image: ${identity.tag}`);
  if (imageExists(identity.tag)) {
    console.log(`reusing existing image ${identity.tag}`);
  } else {
    buildImage(identity);
  }

  docker([
    'run',
    '-d',
    '--rm',
    '--name',
    container,
    '-e',
    'DEV_TOOLS=1',
    '-p',
    '0:3000',
    identity.tag,
  ]);
  started = true;

  const published = docker(['port', container, '3000']);
  const port = published.split(/\r?\n/).pop()?.split(':').pop();
  if (!port) throw new Error(`could not read the published port from "${published}"`);

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForHealth(baseUrl);

  try {
    const result = await runPlaywright(baseUrl);
    if (result !== 0) printContainerLogTail();
    return result;
  } finally {
    cleanup();
  }
}

if (import.meta.main) {
  process.on('exit', cleanup);
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
}
