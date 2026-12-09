/**
 * Run-history store (FR-1/FR-3): schema creation, player upserts, and the
 * exactly-once transactional run write. The store is backed by `bun:sqlite`,
 * which Vitest's Node workers cannot load, so the operations run in a small
 * Bun subprocess fixture (`run-store-probe.ts`) against a temp database file.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const PROBE_PATH = join(dirname(fileURLToPath(import.meta.url)), 'run-store-probe.ts');
const SPAWN_TIMEOUT_MS = 20_000;

interface PlayerRow {
  token: string;
  name: string;
  createdAt: string;
}

interface RunRow {
  id: string;
  endedAt: string;
  playerCount: number;
  difficulty: string;
  arena: string;
  outcome: string;
  nightsReached: number;
  durationS: number;
  seed: string;
  version: number;
}

interface RunPlayerRow {
  runId: string;
  token: string;
  name: string;
  kills: number;
  revives: number;
  damage: number;
  downs: number;
}

interface Dump {
  players: PlayerRow[];
  runs: RunRow[];
  runPlayers: RunPlayerRow[];
}

interface WriteResult extends Dump {
  first: boolean;
  second: boolean;
  third: boolean;
}

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'emberfall-run-store-'));
  dbPath = join(dir, 'history.sqlite');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function runProbe<T>(mode: 'write' | 'read'): T {
  const result = spawnSync('bun', ['run', PROBE_PATH, dbPath, mode], {
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
  if (result.status !== 0) {
    throw new Error(`run-store probe (${mode}) failed: ${result.stderr}${result.stdout}`);
  }
  const lines = result.stdout.trim().split('\n');
  const last = lines.at(-1);
  if (last === undefined) {
    throw new Error('run-store probe printed no output');
  }
  return JSON.parse(last) as T;
}

const EXPECTED_PLAYERS: PlayerRow[] = [
  { token: 'token-ada', name: 'Ada Lovelace', createdAt: '2026-12-10T00:00:00.000Z' },
  { token: 'token-bram', name: 'Bram', createdAt: '2026-12-10T00:01:00.000Z' },
];

const EXPECTED_RUNS: RunRow[] = [
  {
    id: 'run-1',
    endedAt: '2026-12-10T01:00:00.000Z',
    playerCount: 2,
    difficulty: 'blaze',
    arena: 'campsite',
    outcome: 'victory',
    nightsReached: 10,
    durationS: 605,
    seed: 'ABCD',
    version: 17,
  },
  {
    id: 'run-2',
    endedAt: '2026-12-10T01:00:00.000Z',
    playerCount: 1,
    difficulty: 'blaze',
    arena: 'campsite',
    outcome: 'defeat',
    nightsReached: 3,
    durationS: 61,
    seed: 'ABCD',
    version: 17,
  },
];

const EXPECTED_RUN_PLAYERS: RunPlayerRow[] = [
  {
    runId: 'run-1',
    token: 'token-ada',
    name: 'Ada Lovelace',
    kills: 12,
    revives: 1,
    damage: 3456,
    downs: 2,
  },
  {
    runId: 'run-1',
    token: 'token-bram',
    name: 'Bram',
    kills: 3,
    revives: 0,
    damage: 120,
    downs: 0,
  },
  { runId: 'run-2', token: 'token-bram', name: 'Bram', kills: 1, revives: 0, damage: 55, downs: 1 },
];

describe('run store (FR-1, FR-3)', () => {
  it(
    'creates the schema, upserts players by token, and records a run exactly once',
    { timeout: SPAWN_TIMEOUT_MS * 2 },
    () => {
      const result = runProbe<WriteResult>('write');

      expect(result.first).toBe(true);
      expect(result.second).toBe(false);
      expect(result.third).toBe(true);

      // The later Ada upsert refreshed the name but preserved created_at;
      // the duplicate recordRun inserted nothing (kills stay 12, not 999).
      expect(result.players).toEqual(EXPECTED_PLAYERS);
      expect(result.runs).toEqual(EXPECTED_RUNS);
      expect(result.runPlayers).toEqual(EXPECTED_RUN_PLAYERS);
    },
  );

  it(
    'persists across close and reopen (boot-time schema creation is idempotent)',
    { timeout: SPAWN_TIMEOUT_MS * 2 },
    () => {
      runProbe('write');
      const reopened = runProbe<Dump>('read');

      expect(reopened.players).toEqual(EXPECTED_PLAYERS);
      expect(reopened.runs).toEqual(EXPECTED_RUNS);
      expect(reopened.runPlayers).toEqual(EXPECTED_RUN_PLAYERS);
    },
  );
});
