/**
 * Records protocol (FR-6/FR-7, AC-8..AC-10): a token-scoped WebSocket fetch
 * returns capped newest-first history plus derived bests, and clear-stats
 * deletes only the caller's footprint (shared runs survive for the others).
 *
 * The server runs as a real Bun process against a temp database seeded
 * through the store API (`openRunStore` needs `bun:sqlite`, which Vitest's
 * Node workers cannot load). Requests are sent before any join, proving the
 * lobby path (FR-9); rows are read back with a tiny Bun query script.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type {
  RecordsBests,
  RecordsResponseMessage,
  RecordsRun,
  WelcomeMessage,
} from '@emberfall/shared';

import { startServer, TestClient, type RunningServer } from './helpers.ts';

const ALPHA = 'token-alpha-0001';
const BETA = 'token-beta-0002';
const SHARED_RUN = 'run-shared-0001';
const SPAWN_TIMEOUT_MS = 20_000;

/**
 * Seeds 24 alpha-only runs (minutes 00–23 on 2026-01-01), one shared
 * alpha+beta defeat (the oldest alpha row), and one beta-only defeat.
 * Alpha victories: i=0 (900s), i=4 (300s), i=8 (600s) → fastest 300.
 * Alpha best night 10 (i=23); most revives 5 (i=5). Beta: no victories.
 */
const SEED_SCRIPT = (storeUrl: string): string => `
import { openRunStore } from ${JSON.stringify(storeUrl)};
const store = openRunStore(process.argv[2]);
const ALPHA = ${JSON.stringify(ALPHA)};
const BETA = ${JSON.stringify(BETA)};
store.upsertPlayer(ALPHA, 'Alpha', '2025-12-01T00:00:00.000Z');
store.upsertPlayer(BETA, 'Beta', '2025-12-01T00:00:00.000Z');
for (let i = 0; i < 24; i += 1) {
  const victory = i % 4 === 0;
  const durationS = i === 0 ? 900 : i === 4 ? 300 : i === 8 ? 600 : 1200 + i;
  store.recordRun(
    {
      id: 'run-alpha-' + String(i).padStart(2, '0'),
      endedAtIso: '2026-01-01T00:' + String(i).padStart(2, '0') + ':00.000Z',
      difficulty: 'blaze',
      arena: 'chapel',
      outcome: victory ? 'victory' : 'defeat',
      nightsReached: i === 23 ? 10 : 3 + (i % 4),
      durationS,
      seed: 'seed-' + i,
      version: 18,
    },
    [
      {
        token: ALPHA,
        name: 'Alpha',
        kills: i,
        revives: i === 5 ? 5 : i % 3,
        damage: 100 * i,
        downs: i % 2,
      },
    ],
  );
}
store.recordRun(
  {
    id: ${JSON.stringify(SHARED_RUN)},
    endedAtIso: '2025-12-31T23:59:00.000Z',
    difficulty: 'ember',
    arena: 'pond',
    outcome: 'defeat',
    nightsReached: 7,
    durationS: 1500,
    seed: 'seed-shared',
    version: 18,
  },
  [
    { token: ALPHA, name: 'Alpha', kills: 11, revives: 2, damage: 222, downs: 1 },
    { token: BETA, name: 'Beta', kills: 3, revives: 0, damage: 50, downs: 2 },
  ],
);
store.recordRun(
  {
    id: 'run-beta-0001',
    endedAtIso: '2026-01-02T00:00:00.000Z',
    difficulty: 'inferno',
    arena: 'campsite',
    outcome: 'defeat',
    nightsReached: 4,
    durationS: 800,
    seed: 'seed-beta',
    version: 18,
  },
  [{ token: BETA, name: 'Beta', kills: 7, revives: 1, damage: 300, downs: 0 }],
);
store.close();
`;

const QUERY_SCRIPT = `
import { Database } from 'bun:sqlite';
const db = new Database(process.argv[2], { readonly: true });
const out = {
  players: db.query('SELECT token FROM players ORDER BY token').all(),
  runs: db.query('SELECT id FROM runs ORDER BY id').all(),
  runPlayers: db.query('SELECT run_id, token FROM run_players ORDER BY run_id, token').all(),
};
db.close();
console.log(JSON.stringify(out));
`;

interface DbDump {
  players: { token: string }[];
  runs: { id: string }[];
  runPlayers: { run_id: string; token: string }[];
}

const EMPTY_BESTS: RecordsBests = {
  bestNight: 0,
  mostRevives: 0,
  fastestVictoryS: null,
  totalRuns: 0,
};

let harness: RunningServer;
let dir: string;
let dbPath: string;
let queryScript: string;
const clients: TestClient[] = [];

async function connect(): Promise<TestClient> {
  const client = await TestClient.connect(harness.port);
  clients.push(client);
  return client;
}

function queryDb(): DbDump {
  const result = spawnSync('bun', ['run', queryScript, dbPath], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  if (result.status !== 0) {
    throw new Error(`DB query failed: ${result.stderr}${result.stdout}`);
  }
  const last = result.stdout.trim().split('\n').at(-1);
  if (last === undefined) {
    throw new Error('DB query printed no output');
  }
  return JSON.parse(last) as DbDump;
}

async function fetchRecords(client: TestClient, identityToken: string): Promise<RecordsResponseMessage> {
  const pending = client.waitForType('recordsResponse');
  client.send({ type: 'recordsRequest', identityToken });
  const message = await pending;
  if (message.type !== 'recordsResponse') {
    throw new Error(`expected recordsResponse, received ${message.type}`);
  }
  return message;
}

async function clearStats(client: TestClient, identityToken: string): Promise<void> {
  const pending = client.waitForType('recordsCleared');
  client.send({ type: 'clearStats', identityToken });
  await pending;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'emberfall-run-records-'));
  dbPath = join(dir, 'history.sqlite');
  queryScript = join(dir, 'query.ts');
  writeFileSync(queryScript, QUERY_SCRIPT);

  const seedScript = join(dir, 'seed.ts');
  const storeUrl = pathToFileURL(join(process.cwd(), 'server/src/store.ts')).href;
  writeFileSync(seedScript, SEED_SCRIPT(storeUrl));
  const seeded = spawnSync('bun', ['run', seedScript, dbPath], {
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
  if (seeded.status !== 0) {
    throw new Error(`Seeding failed: ${seeded.stderr}${seeded.stdout}`);
  }

  harness = await startServer('tests/integration/victory-entry.ts', {
    DATABASE_PATH: dbPath,
  });
});

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.close();
  }
});

afterAll(async () => {
  await harness.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('run records (FR-6, FR-7)', () => {
  it('returns the caller rows newest-first capped at 20 with derived bests, pre-join', async () => {
    const client = await connect();
    const response = await fetchRecords(client, ALPHA);

    expect(response.runs).toHaveLength(20);
    expect(response.runs[0]?.runId).toBe('run-alpha-23');
    expect(response.runs.at(-1)?.runId).toBe('run-alpha-04');
    // Newest first: ended_at strictly descending across the page.
    for (let i = 1; i < response.runs.length; i += 1) {
      expect(response.runs[i]?.endedAt < (response.runs[i - 1]?.endedAt ?? '')).toBe(true);
    }
    // The shared run is alpha's oldest row (21st+), outside the capped page;
    // no beta-only run ever appears.
    expect(response.runs.some((run: RecordsRun) => run.runId === SHARED_RUN)).toBe(false);
    expect(response.runs.some((run: RecordsRun) => run.runId === 'run-beta-0001')).toBe(false);

    expect(response.bests).toEqual<RecordsBests>({
      bestNight: 10,
      mostRevives: 5,
      fastestVictoryS: 300,
      totalRuns: 25,
    });

    const revivedRun = response.runs.find((run: RecordsRun) => run.runId === 'run-alpha-05');
    expect(revivedRun).toEqual<RecordsRun>({
      runId: 'run-alpha-05',
      endedAt: '2026-01-01T00:05:00.000Z',
      outcome: 'defeat',
      difficulty: 'blaze',
      arena: 'chapel',
      nightsReached: 4,
      durationS: 1205,
      seed: 'seed-5',
      kills: 5,
      revives: 5,
      damage: 500,
      downs: 1,
    });
  });

  it('scopes to the second token; fastest victory is null with only defeats', async () => {
    const client = await connect();
    const response = await fetchRecords(client, BETA);

    expect(response.runs.map((run: RecordsRun) => run.runId)).toEqual([
      'run-beta-0001',
      SHARED_RUN,
    ]);
    expect(response.bests).toEqual<RecordsBests>({
      bestNight: 7,
      mostRevives: 1,
      fastestVictoryS: null,
      totalRuns: 2,
    });
    expect(response.runs[1]).toMatchObject({ kills: 3, revives: 0, damage: 50, downs: 2 });
  });

  it('unknown token returns empty history and creates no players row', async () => {
    const client = await connect();
    const response = await fetchRecords(client, 'token-ghost-9999');

    expect(response.runs).toEqual([]);
    expect(response.bests).toEqual(EMPTY_BESTS);
    expect(queryDb().players.map((row: { token: string }) => row.token)).toEqual([ALPHA, BETA]);
  });

  it('empty token returns empty history without an error', async () => {
    const client = await connect();
    const response = await fetchRecords(client, '');

    expect(response.runs).toEqual([]);
    expect(response.bests).toEqual(EMPTY_BESTS);
  });

  it('also answers after joining a room', async () => {
    const client = await connect();
    client.send({ type: 'join', roomCode: '', displayName: 'Beta', identityToken: BETA });
    const welcome = (await client.waitForType('welcome')) as WelcomeMessage;
    expect(welcome.roomCode).not.toBe('');

    const response = await fetchRecords(client, BETA);
    expect(response.runs).toHaveLength(2);
    expect(response.bests.totalRuns).toBe(2);
  });

  it('clear deletes only the caller footprint; the shared run survives for the partner', async () => {
    const client = await connect();
    await clearStats(client, ALPHA);

    const alpha = await fetchRecords(client, ALPHA);
    expect(alpha.runs).toEqual([]);
    expect(alpha.bests).toEqual(EMPTY_BESTS);

    const beta = await fetchRecords(client, BETA);
    expect(beta.runs.map((run: RecordsRun) => run.runId)).toEqual([
      'run-beta-0001',
      SHARED_RUN,
    ]);

    const dump = queryDb();
    expect(dump.players.map((row: { token: string }) => row.token)).toEqual([BETA]);
    expect(dump.runs.map((row: { id: string }) => row.id)).toEqual([SHARED_RUN, 'run-beta-0001']);
    expect(dump.runPlayers).toEqual([
      { run_id: SHARED_RUN, token: BETA },
      { run_id: 'run-beta-0001', token: BETA },
    ]);
  });

  it('clearing the last participant deletes the shared run row', async () => {
    const client = await connect();
    await clearStats(client, BETA);

    const dump = queryDb();
    expect(dump.players).toEqual([]);
    expect(dump.runs).toEqual([]);
    expect(dump.runPlayers).toEqual([]);
  });
});

describe('run records without a store', () => {
  it('answers empty and still acks clear when no database is configured', async () => {
    const noStore = await startServer('tests/integration/victory-entry.ts', {
      DATABASE_PATH: '',
    });
    try {
      const client = await TestClient.connect(noStore.port);
      try {
        const response = await fetchRecords(client, ALPHA);
        expect(response.runs).toEqual([]);
        expect(response.bests).toEqual(EMPTY_BESTS);
        await clearStats(client, ALPHA);
      } finally {
        client.close();
      }
    } finally {
      await noStore.close();
    }
  });
});
