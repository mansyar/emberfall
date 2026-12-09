/**
 * Fixture script for `run-store.test.ts`, executed under Bun (not Vitest's
 * Node workers, which cannot load `bun:sqlite`). Modes:
 * - `write <dbPath>`: exercises the store API and prints one JSON line with
 *   the recordRun verdicts plus a full dump of all three tables.
 * - `read <dbPath>`: reopens the file read-only and prints the same dump.
 * - `records <dbPath>`: exercises `getRecords`/`clearPlayer` (FR-6/FR-7)
 *   and prints both tokens' views before/after each clear plus the dump.
 */
import { Database } from 'bun:sqlite';

import { openRunStore, type RunRecord } from '../../server/src/store.ts';

interface Dump {
  players: unknown[];
  runs: unknown[];
  runPlayers: unknown[];
}

function dump(dbPath: string): Dump {
  const db = new Database(dbPath, { readonly: true });
  const players = db
    .query('SELECT token, name, created_at AS createdAt FROM players ORDER BY token')
    .all();
  const runs = db
    .query(
      `SELECT id, ended_at AS endedAt, player_count AS playerCount, difficulty, arena,
              outcome, nights_reached AS nightsReached, duration_s AS durationS, seed, version
       FROM runs ORDER BY id`,
    )
    .all();
  const runPlayers = db
    .query(
      `SELECT run_id AS runId, token, name, kills, revives, damage, downs
       FROM run_players ORDER BY run_id, token`,
    )
    .all();
  db.close();
  return { players, runs, runPlayers };
}

const [dbPath, mode] = process.argv.slice(2);
if (dbPath === undefined) {
  throw new Error('run-store-probe requires a database path argument');
}

if (mode === 'read') {
  console.log(JSON.stringify(dump(dbPath)));
} else if (mode === 'records') {
  const store = openRunStore(dbPath);
  store.upsertPlayer('token-ada', 'Ada', '2026-12-10T00:00:00.000Z');
  store.upsertPlayer('token-bram', 'Bram', '2026-12-10T00:01:00.000Z');
  const base: RunRecord = {
    id: 'run-1',
    endedAtIso: '2026-12-10T01:00:00.000Z',
    difficulty: 'blaze',
    arena: 'campsite',
    outcome: 'victory',
    nightsReached: 10,
    durationS: 605,
    seed: 'ABCD',
    version: 18,
  };
  store.recordRun(base, [
    { token: 'token-ada', name: 'Ada', kills: 12, revives: 1, damage: 3456, downs: 2 },
    { token: 'token-bram', name: 'Bram', kills: 3, revives: 0, damage: 120, downs: 0 },
  ]);
  store.recordRun({ ...base, id: 'run-2', outcome: 'defeat', nightsReached: 3, durationS: 61 }, [
    { token: 'token-bram', name: 'Bram', kills: 1, revives: 0, damage: 55, downs: 1 },
  ]);
  store.recordRun(
    {
      ...base,
      id: 'run-3',
      endedAtIso: '2026-12-10T02:00:00.000Z',
      outcome: 'defeat',
      nightsReached: 5,
      durationS: 70,
    },
    [{ token: 'token-ada', name: 'Ada', kills: 1, revives: 4, damage: 10, downs: 3 }],
  );

  const adaBefore = store.getRecords('token-ada');
  const bramBefore = store.getRecords('token-bram');
  const unknown = store.getRecords('token-ghost');

  store.clearPlayer('token-ada');
  const adaAfterClear = store.getRecords('token-ada');
  const bramAfterAdaClear = store.getRecords('token-bram');

  store.clearPlayer('token-bram');
  store.close();

  console.log(
    JSON.stringify({
      adaBefore,
      bramBefore,
      unknown,
      adaAfterClear,
      bramAfterAdaClear,
      ...dump(dbPath),
    }),
  );
} else {
  const store = openRunStore(dbPath);
  store.upsertPlayer('token-ada', 'Ada', '2026-12-10T00:00:00.000Z');
  store.upsertPlayer('token-bram', 'Bram', '2026-12-10T00:01:00.000Z');
  // A later join refreshes the name only; created_at is preserved.
  store.upsertPlayer('token-ada', 'Ada Lovelace', '2026-12-11T00:00:00.000Z');

  const run: RunRecord = {
    id: 'run-1',
    endedAtIso: '2026-12-10T01:00:00.000Z',
    difficulty: 'blaze',
    arena: 'campsite',
    outcome: 'victory',
    nightsReached: 10,
    durationS: 605,
    seed: 'ABCD',
    version: 17,
  };
  const first = store.recordRun(run, [
    { token: 'token-ada', name: 'Ada Lovelace', kills: 12, revives: 1, damage: 3456, downs: 2 },
    { token: 'token-bram', name: 'Bram', kills: 3, revives: 0, damage: 120, downs: 0 },
  ]);
  // Exactly-once: the same run id again must insert nothing and return false.
  const second = store.recordRun(run, [
    { token: 'token-ada', name: 'Ada Lovelace', kills: 999, revives: 9, damage: 9, downs: 9 },
  ]);
  const third = store.recordRun(
    { ...run, id: 'run-2', outcome: 'defeat', nightsReached: 3, durationS: 61 },
    [{ token: 'token-bram', name: 'Bram', kills: 1, revives: 0, damage: 55, downs: 1 }],
  );
  store.close();

  console.log(JSON.stringify({ first, second, third, ...dump(dbPath) }));
}
