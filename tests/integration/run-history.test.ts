/**
 * Run history (FR-1..FR-4, FR-10): the server opens the SQLite store at boot,
 * join carries the D103 identity token into `players`, one run id rides every
 * snapshot, a completed ending writes exactly one `runs` + `run_players` set,
 * a restart mints a new run id, and an aborted run writes nothing.
 *
 * The server under test is the real `victory-entry` fixture (fast nights)
 * spawned with `DATABASE_PATH` pointed at a temp file. Rows are read back
 * with a tiny Bun script, since Vitest's Node workers cannot load
 * `bun:sqlite`.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  NIGHT_PHASE,
  PROTOCOL_VERSION,
  type ProtocolMessage,
  type SnapshotMessage,
} from '@emberfall/shared';

import {
  FRAME_TIMEOUT_MS,
  TestClient,
  asSnapshot,
  asWelcome,
  delay,
  startServer,
  type RunningServer,
} from './helpers.ts';

const VICTORY_TIMEOUT_MS = 10_000;
const DB_POLL_TIMEOUT_MS = 5_000;

interface PlayerRow {
  token: string;
  name: string;
}

interface RunRow {
  id: string;
  ended_at: string;
  player_count: number;
  difficulty: string;
  arena: string;
  outcome: string;
  nights_reached: number;
  duration_s: number;
  seed: string;
  version: number;
}

interface RunPlayerRow {
  run_id: string;
  token: string;
  name: string;
  kills: number;
  revives: number;
  damage: number;
  downs: number;
}

interface DbDump {
  players: PlayerRow[];
  runs: RunRow[];
  runPlayers: RunPlayerRow[];
}

const QUERY_SCRIPT = `
import { Database } from 'bun:sqlite';
const db = new Database(process.argv[2], { readonly: true });
const out = {
  players: db.query('SELECT token, name FROM players ORDER BY token').all(),
  runs: db.query('SELECT * FROM runs ORDER BY ended_at, id').all(),
  runPlayers: db.query('SELECT * FROM run_players ORDER BY run_id, token').all(),
};
db.close();
console.log(JSON.stringify(out));
`;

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
  const lines = result.stdout.trim().split('\n');
  const last = lines.at(-1);
  if (last === undefined) {
    throw new Error('DB query printed no output');
  }
  return JSON.parse(last) as DbDump;
}

async function waitForRunCount(count: number): Promise<DbDump> {
  const deadline = Date.now() + DB_POLL_TIMEOUT_MS;
  let dump = queryDb();
  while (dump.runs.length < count && Date.now() < deadline) {
    await delay(100);
    dump = queryDb();
  }
  return dump;
}

function snapshotWhere(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
  timeoutMs = FRAME_TIMEOUT_MS,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message: ProtocolMessage) => message.type === 'snapshot' && predicate(message),
      timeoutMs,
    )
    .then(asSnapshot);
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'emberfall-run-history-'));
  dbPath = join(dir, 'history.sqlite');
  queryScript = join(dir, 'query.ts');
  writeFileSync(queryScript, QUERY_SCRIPT);
  harness = await startServer('tests/integration/victory-entry.ts', {
    DATABASE_PATH: dbPath,
  });
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('run history recording', { timeout: 30_000 }, () => {
  it('records exactly one completed run per identity, then a fresh run after restart (AC-1..AC-4)', async () => {
    expect(PROTOCOL_VERSION).toBe(17);

    const aria = await connect();
    const bram = await connect();

    aria.send({
      type: 'join',
      roomCode: '',
      displayName: 'Aria',
      identityToken: 'identity-aria',
    });
    const ariaWelcome = asWelcome(await aria.waitForType('welcome'));
    bram.send({
      type: 'join',
      roomCode: ariaWelcome.roomCode,
      displayName: 'Bram',
      identityToken: 'identity-bram',
    });
    asWelcome(await bram.waitForType('welcome'));

    // One run identity rides every snapshot, on both clients.
    const [ariaFirst, bramFirst] = await Promise.all([
      snapshotWhere(aria, (snapshot) => snapshot.runId !== undefined),
      snapshotWhere(bram, (snapshot) => snapshot.runId !== undefined),
    ]);
    const firstRunId = ariaFirst.runId;
    expect(firstRunId).toBeTruthy();
    expect(bramFirst.runId).toBe(firstRunId);

    const victory = await snapshotWhere(
      aria,
      (snapshot) => snapshot.phase === NIGHT_PHASE.victory && snapshot.ended,
      VICTORY_TIMEOUT_MS,
    );
    expect(victory.runId).toBe(firstRunId);

    // The ending wrote exactly one runs row and one run_players set.
    const afterVictory = await waitForRunCount(1);
    expect(afterVictory.players).toEqual([
      { token: 'identity-aria', name: 'Aria' },
      { token: 'identity-bram', name: 'Bram' },
    ]);
    expect(afterVictory.runs).toHaveLength(1);
    const firstRun = afterVictory.runs[0];
    expect(firstRun).toMatchObject({
      id: firstRunId,
      player_count: 2,
      difficulty: 'blaze',
      arena: 'campsite',
      outcome: 'victory',
      nights_reached: 10,
      seed: ariaWelcome.roomCode,
      version: PROTOCOL_VERSION,
    });
    expect(typeof firstRun?.ended_at).toBe('string');
    expect(firstRun?.duration_s).toBeGreaterThanOrEqual(1);
    expect(firstRun?.duration_s).toBeLessThan(60);
    expect(afterVictory.runPlayers).toHaveLength(2);
    expect(afterVictory.runPlayers.map((row) => row.token).sort()).toEqual([
      'identity-aria',
      'identity-bram',
    ]);
    for (const row of afterVictory.runPlayers) {
      expect(row.run_id).toBe(firstRunId);
      expect(row.kills).toBeGreaterThanOrEqual(0);
      expect(row.revives).toBeGreaterThanOrEqual(0);
      expect(row.damage).toBeGreaterThanOrEqual(0);
      expect(row.downs).toBeGreaterThanOrEqual(0);
    }

    // Restart mints a new run identity on the notice and the snapshots.
    aria.send({ type: 'restart' });
    const restarted = await aria.waitForType('runRestarted');
    if (restarted.type !== 'runRestarted') {
      throw new Error(`Expected a runRestarted frame, received ${restarted.type}`);
    }
    const secondRunId = restarted.runId;
    expect(secondRunId).toBeTruthy();
    expect(secondRunId).not.toBe(firstRunId);

    const secondStart = await snapshotWhere(
      aria,
      (snapshot) => snapshot.runId === secondRunId,
      VICTORY_TIMEOUT_MS,
    );
    expect(secondStart.ended).toBe(false);

    const secondVictory = await snapshotWhere(
      aria,
      (snapshot) =>
        snapshot.phase === NIGHT_PHASE.victory && snapshot.ended && snapshot.runId === secondRunId,
      VICTORY_TIMEOUT_MS,
    );
    expect(secondVictory.ended).toBe(true);

    const afterRestart = await waitForRunCount(2);
    expect(afterRestart.runs.map((row) => row.id).sort()).toEqual(
      [firstRunId, secondRunId].sort(),
    );
    // Players are upserted identities: still two rows, not four.
    expect(afterRestart.players).toHaveLength(2);
    expect(afterRestart.runPlayers).toHaveLength(4);
    expect(
      afterRestart.runPlayers.filter((row) => row.run_id === secondRunId),
    ).toHaveLength(2);
  });

  it('writes no run rows for an aborted run (AC-5)', async () => {
    const ghost = await connect();
    ghost.send({
      type: 'join',
      roomCode: '',
      displayName: 'Ghost',
      identityToken: 'identity-ghost',
    });
    asWelcome(await ghost.waitForType('welcome'));
    await snapshotWhere(ghost, (snapshot) => snapshot.runId !== undefined && !snapshot.ended);

    ghost.close();
    await harness.close();

    // The join upserted the player; the unfinished run recorded nothing.
    const dump = queryDb();
    expect(dump.players).toEqual([{ token: 'identity-ghost', name: 'Ghost' }]);
    expect(dump.runs).toEqual([]);
    expect(dump.runPlayers).toEqual([]);
  });
});
