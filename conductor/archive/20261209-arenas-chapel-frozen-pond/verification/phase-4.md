# Phase 4 Verification — E2E verification, integrated run, doc-sync

Track: `20261209-arenas-chapel-frozen-pond` · Branch: `t3/arenas-chapel-frozen-pond` · Base: `076f7a9`

Covers FR-10, FR-11, AC-6, AC-7, AC-8.

## Commits (this phase, on `076f7a9`)

| SHA | Message | Task |
|---|---|---|
| `9db821f` | test(e2e): two-client arena selection, pond telegraph and restart-lock spec | P4.T1 |
| `a9d82dc` | docs: sync GDD D23 and README arena wording with creator-picked arenas | P4.T3 |
| `c5861ce` | test(e2e): drop unused destructures and format arenas spec | P4.T2 (verify fix) |
| `91e2d96` | test(e2e): include arenaId in Gaunt snapshot round-trip fixture | P4.T2 (e2e fix) |
| (this file) | conductor: record Phase 4 verification evidence | P4.T2 evidence |

## P4.T1 — Two-client e2e arena spec (`tests/e2e/arenas.spec.ts`)

Three tests, two real browser contexts per test (`?dev=1` pages, debug-hook
invulnerability and `setLongClock` stabilization per the established
restart/smoke-spec precedent). Arena identity and hazards are asserted on the
binary snapshots each client receives, captured via `page.routeWebSocket`
(manual server→page forwarding in the handler) and decoded in the test
process with the shared `decodeMessage` codec; obstacle identity is asserted
with movement probes against the debug hook's self position. No canvas pixel
reads.

- **Chapel (AC-6, AC-7):** creator selects `Ruined Chapel` in `#arena-select`;
  second client joins by room code. Both clients' snapshots report
  `arenaId: chapel`. Both avatars are physically blocked by the chapel pews
  rectangle (southbound hold from spawn stops at y≈484, whereas the campsite
  lets the same hold pass y:540). Both clients are wiped via the debug hook;
  only the creator clicks `#ended-restart`; both clients return to Night 1 /
  HP 100 / same room code and again report `arenaId: chapel` in snapshots, and
  the creator is again blocked by the pews — the locked creation-time arena
  survives the in-place restart (FR-10).
- **Frozen Pond (AC-6):** creator selects `The Frozen Pond` in a second room;
  both clients report `arenaId: pond`. The creator's avatar is blocked by the
  west frozen pine after steering into its y-band. A `thinIce` hazard entry
  (`crack` or `open`) appears in both clients' snapshots within the poll
  window (first crack ≈6–10 s of night time, staggered per patch), with
  `radiusPx > 0` observed on both clients.
- **Default path regression:** creating a room without touching the picker
  still lands both clients on `arenaId: campsite`, and the southbound hold
  that the chapel pews stop travels freely past y:540.

Spec-only run before doc-sync: 3 passed (1.8m; chapel 43.9s, pond 49.9s,
campsite 14.3s).

## P4.T2 — Integrated verification runs (in brief order)

| # | Command | Result |
|---|---|---|
| 1 | `bun run verify` (run A) | **FAIL** (exit 1): lint warnings for unused `bram` destructures in `arenas.spec.ts` (pond/campsite tests) and `bun fmt --check` requiring formatting of the new spec; stopped before unit tests |
| 1-fix | dropped the unused destructures; `bun run fmt` formatted only `arenas.spec.ts`; commit `c5861ce` | — |
| 1 | `bun run verify` (run B) | **PASS**: typecheck clean (274 files), lint clean (no warnings), format clean (301 files), unit **1540 passed** (98 files), client+server build ok |
| 2 | `bun run test:integration` | **PASS**: **174 passed** (23 files), 73.06s |
| 3 | `bun run test:e2e` (run A) | **FAIL** (exit 1): 27 passed, 1 failed, 10.4m — sole failure `boss.spec.ts` "four-player Gaunt snapshot stays under 2 KB": codec decode adds `arenaId: "campsite"` (v16 default) that the hand-built pre-v16 fixture lacked, so the round-trip deep-equal failed deterministically (test body 18ms) |
| 3-fix | added `arenaId: 'campsite'` to the Gaunt snapshot fixture in `tests/e2e/boss.spec.ts` (within `tests/e2e/**` touches; no product code); commit `91e2d96`. The failure pre-dates Phase 4 (present at base `076f7a9` codec+fixture) and is a stale-fixture mismatch, not a product bug | — |
| 3-rerun | targeted: `bunx playwright test tests/e2e/boss.spec.ts -g "four-player Gaunt snapshot stays under 2 KB"` | **PASS**: 1 passed (Gaunt snapshot 1275 bytes) |
| 3 | `bun run test:e2e` (run B, full rerun) | **PASS**: **28 passed**, 9.3m — includes the 3 new arena tests (51.3s / 54.3s / 12.0s) and the full pre-existing suite |
| 4 | `bun run smoke` | **PASS**: `smoke: ok — /health 200` (ephemeral port 49727) |

Phase verification command `bun run test:e2e` passes (run B), including the
pre-existing suite. No genuine product failure was found; no scope was
widened beyond `tests/e2e/**`.

## P4.T3 — Doc-sync summary (FR-11)

`docs/GDD.md` (no decisions renumbered):

- **D23 row**: "Three arenas, one chosen at random per run" → "Three arenas,
  one picked by the room creator at room creation (amended 2026-12-09; was
  random per run)".
- **§13 intro**: "one chosen at random per run" → "one picked by the room
  creator at room creation".
- **§13.2 Chapel row**: added the shipped telegraph duration — "3 telegraphed
  48 px circles near pillars every 18–22 s; **1.5 s telegraph, then** 20
  damage + brief slow".
- **§13.2 Pond row**: "crack 1.5 s, open 3 s; 5/s slow-damage while inside" →
  "crack 1.5 s (no damage), open 3 s; **5 damage/s while inside, slippery only
  while open**" (the old "slow-damage" wording contradicted shipped behavior).
- Header: `Last updated` 2026-12-02 → 2026-12-09.
- Checked and left unchanged: the D84 bullet (per-activation caps, bosses
  immune) and the D82 pond-ice bullet already match shipped behavior.

`README.md` (all three single-campsite arena references):

- Intro: "one arena" → "three selectable arenas".
- Art limits: "One campsite arena; no Chapel or Frozen Pond dressing." →
  "Three arenas picked by the room creator at room creation: The Campsite,
  Ruined Chapel, and The Frozen Pond."
- Limits in M1b: "One arena (`campsite`)" → "Three arenas (`campsite`,
  `chapel`, `pond`) picked by the room creator at creation".

Protocol version note: neither doc states a numeric protocol version (GDD
§16.4 is a version-less draft table; README names `PROTOCOL_VERSION` only),
so per the brief no doc churn was made for it. Shipped `PROTOCOL_VERSION`
is 16 (v15→v16 in this track; the spec text's v14→v15 referred to the same
step from an earlier base).

## Environment notes

- Playwright Chromium was already installed in this worktree; no
  `bunx playwright install` was needed.
- The Playwright config has no `webServer`, so for local e2e runs the client
  was built (`bun run build:client`) and the game server started in the
  background on port 3000 with `DEV_TOOLS=1` (required for the `clock` dev
  verb the spec's long-clock stabilization uses), serving `client/dist`.
- First spec-only attempt failed all 3 tests because that background server
  was started with a 10s timeout and was killed mid-run
  (`ERR_CONNECTION_REFUSED` thereafter) — an environment artifact, diagnosed
  and rerun with a long-lived server; not a product failure.

## Primary verification (incl. integrated run)

Primary independently re-ran the integrated sequence after doc-sync:

- `bun run verify` — PASS (typecheck 274 files, lint/format clean, unit 1540 passed / 98 files, builds ok).
- `bun run test:integration` — PASS (174 passed / 23 files).
- `bun run test:e2e` — first primary attempt failed 15 tests, all with
  "Dev tools are disabled" (primary's background server was started without
  `DEV_TOOLS=1` due to a nested-pwsh env expansion mistake) — environment
  artifact, diagnosed from the server shell output and rerun.
- `bun run test:e2e` (rerun, correct server) — 26 passed, 2 timed out under
  full-suite load (arenas chapel 180s test timeout during the pews movement
  probe; boss Warden 240s timeout at context close after the long-clock run).
  Targeted reruns of both passed well within budget (chapel 42.2s, Warden
  1.5m), and the subagent's full run B passed 28/28 — load flakes, not
  product failures. Recorded per the targeted-rerun protocol.
- `bun run smoke` — PASS (`smoke: ok — /health 200`).

Phase guard: ok, can_squash true, no outside-touches. Round-0 commits
squashed into checkpoint `6fe7830` (`test(e2e): two-client arena spec,
integrated run, GDD/README doc-sync`).
