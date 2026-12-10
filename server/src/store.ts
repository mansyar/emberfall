/**
 * Run-history store (track 20261210-run-history-end-of-run-summary, FR-1/FR-3).
 *
 * A tiny `bun:sqlite` wrapper around the §20.5 run-history schema. The server
 * opens one store at boot (`openRunStore`) and writes only at run boundaries:
 * a player upsert on join, and one transactional `recordRun` when a run ends.
 * Nothing here runs per tick.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

import { MAX_RECORDS_RUNS, type RecordsBests, type RecordsRun } from '@emberfall/shared';

/** Server-side cap on history rows returned per records fetch (FR-6). */
export const RECORDS_LIMIT = MAX_RECORDS_RUNS;

/** Schema version of the runs row (per spec FR-4/FR-10); distinct from the wire protocol version. */
export const RUN_RECORD_SCHEMA_VERSION = 1;

/**
 * `bun:sqlite` cannot be resolved by Node, and `session.ts` (which statically
 * imports this module) is loaded by Vitest under Node. Load the constructor
 * lazily so this module stays importable there; it is only ever called by the
 * Bun server at boot.
 */
const nodeRequire = createRequire(import.meta.url);
type BunDatabaseConstructor = typeof import('bun:sqlite').Database;

function loadDatabase(): BunDatabaseConstructor {
  return (nodeRequire('bun:sqlite') as { Database: BunDatabaseConstructor }).Database;
}

/** One completed run row (everything except the participant list). */
export interface RunRecord {
  /** Server-minted run identity (UUID); also carried on the wire. */
  id: string;
  /** ISO timestamp of the ending. */
  endedAtIso: string;
  difficulty: string;
  arena: string;
  outcome: 'victory' | 'defeat';
  nightsReached: number;
  durationS: number;
  seed: string;
  version: number;
}

/** One participant's end-of-run counters. */
export interface RunPlayerRecord {
  /** D103 identity token; the `players.token` key. */
  token: string;
  name: string;
  kills: number;
  revives: number;
  /** Rounded to an integer at the store boundary. */
  damage: number;
  downs: number;
}

/** The run-history store surface used by the session layer. */
export interface RunStore {
  /**
   * Insert a player on first sight; on later joins refresh the display name
   * only (`created_at` is preserved).
   */
  upsertPlayer(token: string, name: string, createdAtIso: string): void;
  /**
   * Insert the run and its participant rows in one transaction.
   * `player_count` is derived from `players.length`. Returns true when the
   * run was inserted, false when the id already existed (exactly-once).
   */
  recordRun(run: RunRecord, players: RunPlayerRecord[]): boolean;
  /**
   * The token's own history, newest first (capped at `RECORDS_LIMIT`), plus
   * bests derived over all of the token's rows (FR-6). An unknown token
   * yields empty history and zeroed bests, and creates no `players` row.
   */
  getRecords(token: string): { runs: RecordsRun[]; bests: RecordsBests };
  /**
   * Delete the token's `run_players` rows and `players` row, then any
   * `runs` row left with zero participants, in one transaction (FR-7).
   */
  clearPlayer(token: string): void;
  close(): void;
}

interface RecordsRow {
  run_id: string;
  ended_at: string;
  outcome: string;
  difficulty: string;
  arena: string;
  nights_reached: number;
  duration_s: number;
  seed: string;
  kills: number;
  revives: number;
  damage: number;
  downs: number;
}

interface BestsRow {
  best_night: number;
  most_revives: number;
  fastest_victory_s: number | null;
  total_runs: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (
  token      TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id             TEXT PRIMARY KEY,
  ended_at       TEXT NOT NULL,
  player_count   INTEGER NOT NULL,
  difficulty     TEXT NOT NULL,
  arena          TEXT NOT NULL,
  outcome        TEXT NOT NULL,
  nights_reached INTEGER NOT NULL,
  duration_s     INTEGER NOT NULL,
  seed           TEXT NOT NULL,
  version        INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS run_players (
  run_id  TEXT NOT NULL REFERENCES runs(id),
  token   TEXT NOT NULL REFERENCES players(token),
  name    TEXT NOT NULL,
  kills   INTEGER NOT NULL,
  revives INTEGER NOT NULL,
  damage  INTEGER NOT NULL,
  downs   INTEGER NOT NULL,
  PRIMARY KEY (run_id, token)
);
`;

/**
 * Open (creating if needed) the run-history database at `path`. Parent
 * directories are created, and the schema is applied idempotently, so
 * restarting the server against an existing file is safe.
 */
export function openRunStore(path: string): RunStore {
  const parent = dirname(path);
  if (parent !== '' && parent !== '.') {
    mkdirSync(parent, { recursive: true });
  }
  const db = new (loadDatabase())(path, { create: true });
  // Busy budget first (per-connection, needs no lock), then the WAL switch
  // with a bounded retry: many server processes booting at once against the
  // default path must not surface each other's locks. WAL + the busy budget
  // then keep join-time upserts and the once-per-run record smooth.
  db.run('PRAGMA busy_timeout = 5000');
  let walSet = false;
  for (let attempt = 0; attempt < 10 && !walSet; attempt += 1) {
    try {
      db.run('PRAGMA journal_mode = WAL');
      walSet = true;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  if (!walSet) {
    db.run('PRAGMA journal_mode = WAL'); // final attempt surfaces the real error
  }
  db.run('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);

  const upsertPlayer = db.prepare(`
    INSERT INTO players (token, name, created_at) VALUES (?, ?, ?)
    ON CONFLICT(token) DO UPDATE SET name = excluded.name
  `);
  const insertRun = db.prepare(`
    INSERT OR IGNORE INTO runs
      (id, ended_at, player_count, difficulty, arena, outcome, nights_reached, duration_s, seed, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertRunPlayer = db.prepare(`
    INSERT OR IGNORE INTO run_players (run_id, token, name, kills, revives, damage, downs)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const selectRecords = db.prepare(`
    SELECT r.id AS run_id, r.ended_at AS ended_at, r.outcome AS outcome,
           r.difficulty AS difficulty, r.arena AS arena,
           r.nights_reached AS nights_reached, r.duration_s AS duration_s, r.seed AS seed,
           rp.kills AS kills, rp.revives AS revives, rp.damage AS damage, rp.downs AS downs
    FROM run_players rp JOIN runs r ON r.id = rp.run_id
    WHERE rp.token = ?
    ORDER BY r.ended_at DESC, r.rowid DESC
    LIMIT ${RECORDS_LIMIT}
  `);
  const selectBests = db.prepare(`
    SELECT COALESCE(MAX(r.nights_reached), 0) AS best_night,
           COALESCE(MAX(rp.revives), 0) AS most_revives,
           MIN(CASE WHEN r.outcome = 'victory' THEN r.duration_s END) AS fastest_victory_s,
           COUNT(*) AS total_runs
    FROM run_players rp JOIN runs r ON r.id = rp.run_id
    WHERE rp.token = ?
  `);
  const deleteRunPlayers = db.prepare('DELETE FROM run_players WHERE token = ?');
  const deletePlayerRow = db.prepare('DELETE FROM players WHERE token = ?');
  const deleteOrphanRuns = db.prepare(`
    DELETE FROM runs
    WHERE NOT EXISTS (SELECT 1 FROM run_players WHERE run_players.run_id = runs.id)
  `);

  const recordRunTx = db.transaction((run: RunRecord, players: RunPlayerRecord[]): boolean => {
    const inserted = insertRun.run(
      run.id,
      run.endedAtIso,
      players.length,
      run.difficulty,
      run.arena,
      run.outcome,
      run.nightsReached,
      run.durationS,
      run.seed,
      run.version,
    );
    if (inserted.changes === 0) {
      return false;
    }
    for (const player of players) {
      // A participant with no players row would violate the FK; the session
      // upserts every identity on join, so this is purely defensive.
      upsertPlayer.run(player.token, player.name, run.endedAtIso);
      insertRunPlayer.run(
        run.id,
        player.token,
        player.name,
        player.kills,
        player.revives,
        Math.round(player.damage),
        player.downs,
      );
    }
    return true;
  });

  const clearPlayerTx = db.transaction((token: string): void => {
    // Order matters under the foreign keys: participant rows first (so a
    // shared run kept by partners survives), then the player, then any run
    // the clear left with nobody in it.
    deleteRunPlayers.run(token);
    deletePlayerRow.run(token);
    deleteOrphanRuns.run();
  });

  return {
    upsertPlayer(token: string, name: string, createdAtIso: string): void {
      upsertPlayer.run(token, name, createdAtIso);
    },
    recordRun(run: RunRecord, players: RunPlayerRecord[]): boolean {
      return recordRunTx(run, players);
    },
    getRecords(token: string): { runs: RecordsRun[]; bests: RecordsBests } {
      const rows = selectRecords.all(token) as unknown as RecordsRow[];
      const runs = rows.map((row): RecordsRun => ({
        runId: row.run_id,
        endedAt: row.ended_at,
        outcome: row.outcome === 'victory' ? 'victory' : 'defeat',
        difficulty: row.difficulty,
        arena: row.arena,
        nightsReached: row.nights_reached,
        durationS: row.duration_s,
        seed: row.seed,
        kills: row.kills,
        revives: row.revives,
        damage: row.damage,
        downs: row.downs,
      }));
      const bestsRow = selectBests.get(token) as unknown as BestsRow | null;
      const bests: RecordsBests = {
        bestNight: bestsRow?.best_night ?? 0,
        mostRevives: bestsRow?.most_revives ?? 0,
        fastestVictoryS: bestsRow?.fastest_victory_s ?? null,
        totalRuns: bestsRow?.total_runs ?? 0,
      };
      return { runs, bests };
    },
    clearPlayer(token: string): void {
      clearPlayerTx(token);
    },
    close(): void {
      db.close();
    },
  };
}
