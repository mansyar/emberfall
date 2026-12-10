# Phase 6 verification — full-suite + Docker + manual browser pass

Track: `20261210-run-history-end-of-run-summary` (RM-19). Primary-run evidence
(commands executed by the conductor primary in this worktree; Phase 6 is a
primary-owned verification phase, no subagent).

## Automated layers

- `bun run verify` — passed (typecheck, lint, fmt check, unit, build). Re-run
  after each manual-pass fix below; final run green.
- `bun run test:integration` — passed (25 files, 187 tests).
- `bun run test:coverage` — passed overall (statements 88.56%, branches
  80.13%, functions 91.38%, lines 88.45%; thresholds 80). Note:
  `server/src/store.ts` is not in the coverage `include` list (Vitest/Node
  workers cannot load `bun:sqlite`); it is exercised through the Bun
  subprocess probe tests (`tests/unit/run-store.test.ts`).
- `bun run smoke` — passed (`smoke: ok — /health 200`).

## Docker first-run (AC-12)

- Pre-fix image crashed on boot: `EACCES: permission denied, mkdir 'data'`
  (runtime user `bun` could not create `/app/data` in the root-owned workdir).
- Fix (commit `79e1f73`): Dockerfile gains a bun-owned `data/` directory, and
  `server/src/session.ts` opens the store through `openStoreOrNull`, which
  logs a loud warning and continues without persistence instead of crashing
  the server when the DB cannot be opened.
- Post-fix image: default boot creates `/app/data/emberfall.sqlite` (+WAL)
  with tables `players`, `runs`, `run_players`; `docker restart` keeps
  `/health` 200 (idempotent schema); a bad `DATABASE_PATH`
  (`/proc/nope/emberfall.sqlite`) boots store-less with the warning
  `Run-history store disabled (could not open ...); continuing without
  persistence` and `/health` 200.

## Manual browser pass

Dev server (`DEV_TOOLS=1`, temp `DATABASE_PATH`, port 3217) driven through the
T3 preview browser with the `?dev=1` debug bridge. Identity token
`bd2276e3-…` (`emberfall.identity.v1` on the 127.0.0.1 origin).

Verified in the real app:

- Identity minted once, persisted across reloads (same token after reload).
- Lobby Records panel populates pre-join: bests (Best night 10, Fastest
  victory `0:06`), runs newest-first with difficulty/arena labels and dates,
  empty state after clear.
- Defeat summary: nights/kills/revives + `Blaze · The Campsite` labels +
  Embers + seed line; seed copy feedback persists.
- Victory summary (Gaunt killed night 7 via dev verbs): labels, embers,
  `First victory!` callout; victory seed copy shows `Copied` and persists.
- Personal-best refinement + panel totals consistent with the DB (5 runs:
  4 defeats + 1 victory).
- Clear stats: inline confirm → server ack → panel zeroed/empty; DB shows
  the caller's `players`/`run_players`/`runs` rows gone while another
  identity's run survives untouched.

### Defects found by the pass (fixed in-phase, regression-tested)

1. `886adb7` — `hud.setEnded` reset the defeat seed-copy label on every
   snapshot re-render, wiping `Copied` within a tick. Now resets only on a
   new ending or changed seed (mirrors the victory signature dedupe);
   regression test in `tests/unit/client-summary-records.test.ts`.
2. `e41d4e6` + `8d53698` — the WebSocket only opened at first join, so the
   lobby Records fetch silently no-opped pre-join (`connection.isOpen`
   false). The app now connects at startup (plus ensure-connect in
   fetch/clear), and `requestJoin` flushes the pending join immediately on
   the already-open startup socket via the shared `sendPendingJoin()` helper
   (previously flushed only from `onOpen`, which never re-fires). Regression
   assertions in `tests/unit/client-app.test.ts`.

### Observations (pre-existing, out of scope)

- An idle player at the fire dies quickly on night 1 (balance, unchanged).
- Killing the Gaunt through the dev `attackEnemy` debug path does not
  increment the player's kills counter (debug path, unchanged); counter
  correctness for real damage paths is covered by Phase 1 tests (AC-7).

## Acceptance

AC-12 satisfied: no regressions across verify/integration/coverage/smoke,
Docker first-run DB creation verified, and the manual pass exercised
AC-11's browser surface end-to-end (identity persistence, panel, both
summaries, clear).
