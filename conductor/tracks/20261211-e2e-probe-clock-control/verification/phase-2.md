# Phase 2 verification — e2e probe clock control

Track: `20261211-e2e-probe-clock-control`, Phase 2 (P2.T1 helpers, P2.T2 arenas,
P2.T3 stoke/smoke + remaining classified probes).

All changes are confined to `tests/e2e/**` plus this evidence file. No product,
server, client, or shared code was touched; no skip/quarantine/expected-fail/
`.only` was added (see diff audit below).

## Helper API summary (P2.T1, in `tests/e2e/dev-fixtures.ts`)

All pause/clock/invulnerability confirmation reads the **server** dev `state`
frame (`paused`, `timeScale`, per-player `invulnerable`) via a tolerant
`readServerDevState(page)` (returns `null` on a failed read so polls can render
diagnostics; confirmed paths assert non-null). The client `EmberfallDebugState`
has no paused/invulnerable fields and is never used for confirmation.

- `devVerb(page, command)` — run one programmatic dev verb; asserts `ok`.
- `readServerDevState(page)` — server dev `state` readback (`ServerDevState | null`).
- `confirmServerPaused(page, { timeoutMs = 15_000, invulnerablePlayerCount? })` /
  `confirmServerRunning(...)` — poll the readback until the condition holds;
  throw with the last state rendered on timeout.
- `setPausedUntilConfirmed(page, paused, timeoutMs)` — idempotent pause verb
  re-issued until the readback confirms (at least three attempts before the
  deadline check; one verb+read pair can overshoot the rung on a starved
  renderer, and the verbs are idempotent).
- `pauseConfirmed(page, options?)` / `unpauseConfirmed(page, { timeScale? })` —
  set the room state and confirm on the readback. `unpauseConfirmed` with a
  `timeScale` sets the timescale **while confirmed paused** first (the shared
  ordering), then unpauses and confirms running.
- `setTimeScaleWhilePaused(page, timeScale)` — pause-confirm, set timescale,
  confirm paused with that timescale.
- `pinClockWhilePaused(page, { seconds = 3600, fireHp?, invulnerablePlayerCount?, timeoutMs? })`
  — pause-confirm, set a long clock (`setLongClock`, default 3600 s) and
  optionally the fire HP, then confirm paused (+ invulnerable count). Setters
  are skipped when the readback shows the pin already held; the final confirm
  still asserts on a fresh readback.
- `stokeFireFull(page)` — `set fire - hp 100` verb (shared; replaces per-spec copies).
- `armServerInvulnerable(page)` — `invuln on` verb (shared).
- `armInvulnerableWhilePaused(controlPage, pages, { playerCount })` (P2.T1.2) —
  pause-confirm, arm client + server invulnerability on every page, confirm
  paused with `playerCount` server-invulnerable players.
- `runLiveBurst(controlPage, action, { timeScale?, clockSeconds?, fireHp?, invulnerablePlayerCount?, timeoutMs?, leaveRunning? })`
  — the burst composition: pin clock/fire while paused (or just
  pause-confirm), set timescale while paused, unpause-confirm, run `action`,
  then re-pause-confirm (also on throw, best-effort in the catch path) unless
  `leaveRunning`. This is the ONLY way converted probes run sim time: keyboard
  input is suppressed client-side while `world.paused`, so a literal
  pause-held keyboard segment would be a false pass (Phase 1 §3 NO-GO).
- `rearmAfterRestartWhilePaused(controlPage, pages, { clockSeconds = 3600, fireHp = 100, playerCount })`
  (P2.T1.2, the extracted Rework-3 handshake) — bounded `#ended`-hidden wait on
  every page with the server dev readback surfaced on failure, pause-confirm,
  invulnerability re-arm on both surfaces while paused **before** any
  post-restart unpause, clock/fire re-pin; ends confirmed paused.

Shared orderings encoded by construction: re-pause + dev-state confirm after
every join/rejoin/restart (`restartRun` resets paused/timescale/players; a
second active join clears the pause); timescale set while paused before
unpause; client+server invuln re-arm while paused before post-restart unpause.
`joinDevRoom` now honors its `pause` option via `pauseConfirmed` (previously
ignored); `createDevRoom`'s pause option also confirms via the server
readback. `setLongClock`'s default is now 3600 s. `setLongClock`'s default is now 3600 s.

Server-teleport caveat (found during implementation): the dev `teleport` verb
moves only the server copy of a player; the client-owned avatar (authority:
client) reports its own position and snaps back. Self-movement probes therefore
start at spawn and steer with real keyboard inside bursts; no probe relies on
server teleport to position the client's own avatar. (revive's pre-existing
teleport of Bram near Aria is unchanged — it only needs the server-side
distance read.)

## Per-probe conversion table (Phase 1 row → disposition)

| Row | Probe | Helpers / form | Meaning preserved |
|---|---|---|---|
| #1 areal chapel | arenas chapel | `prepareDuo` arms both surfaces paused + pins 3600 s/fire 100; pew segments (both clients), wipe, and post-restart pews inside `runLiveBurst` (movement timescale 1 with clock/fire pinned, wipe 1 `leaveRunning`); restart via `rearmAfterRestartWhilePaused`. Wipe force-downs via dev `down` verb (server-invulnerable reports are ignored server-side). | Pew block positions, `#ended` restart flow, fresh-run asserts unchanged |
| #2 pond | arenas pond | Steering rounds + thin-ice poll inside `runLiveBurst {timeScale:1, clockSeconds:3600, fireHp:100}` per round; between-round re-pin via the helper. | Same steering targets/budgets; thin-ice crack/open poll and radius asserts unchanged |
| #3 campsite | arenas campsite | Free-south hold inside `runLiveBurst` timescale 1. | `y > 540` assertion unchanged |
| #4 stoke dynamic | stoke test 1 | Setup pinned paused; walk-to-fire + prompt inside `runLiveBurst {timeScale:1}`; E-hold via `unpauseConfirmed {timeScale:1}` … `pauseConfirmed` in finally (stoke bills wall time — never slowed to 0.25; the 3600 s pin makes dawn impossible during the hold); dawn setup/skip via `devVerb` while paused. | Flare 100%, dawn toast regex, fire +10, charge 0 asserts unchanged |
| #5 stoke dev-seeded | stoke test 2 | Adopted helpers only (already stepped): `pinClockWhilePaused` + `devVerb` setup while paused. | Cleared-2-not-3 asserts unchanged |
| #6 smoke main | smoke test 1 | Clock/fire pinned paused at setup (live re-pin and ad-hoc stoke block deleted); HUD/enemy reads paused; movement + kill in one timescale-1 burst; down in a timescale-1 burst. | Roster/enemy parity, ≥30 px movement, ≥3 accepted shots, downed-roster asserts unchanged |
| #7 preset locks | smoke test 2 | Pause confirmed immediately after the canvas appears (the preset must be selected before creation, so pause-at-create is not possible) + re-pause after join (confirmed). | Inferno preset asserts unchanged |
| #8 Esc solo-pause | smoke test 3 | **LIVE — untouched** (product solo-pause behaviour under test). | — |
| #9 restart wipe | restart test 1 | `prepareDuo` arms both surfaces + pins while paused; `wipe` inside burst `{timeScale:1, clockSeconds:3600, fireHp:100, leaveRunning:true}` with dev-verb force-downs + re-down loop keyed on the teammate's server roster view; `rearmAfterRestartWhilePaused` before `expectFreshRun`. | Fresh-run asserts (Night 1, HP 100, code, no downed) unchanged; previously the post-restart run was never re-paused/re-pinned/re-armed |
| #10 lobby/roster | restart test 2 | As #9; R-6 grace-drop poll inside a timescale-1 burst without re-pin (baseline stays the reference; diagnostic-string semantics preserved, → Phase 3). | Lobby-return/roster asserts unchanged |
| #11 camera | restart test 3 | Unchanged (reads client debug state; spawn-pinned by `prepareDuo`). | — |
| #12/#13 boss | boss Warden/Gaunt | Entry freeze + clock pins via `pauseConfirmed`/`pinClockWhilePaused` (600 s); march/active and wind-up inside `runLiveBurst` at 0.5/0.25 (fixes the former unpause-before-timescale ordering); B-6 sim poll (60 s/250 ms) and 480 s test budgets unchanged; shield/phase/weakpoint/kill segments stay paused as before. Gaunt: re-freeze after Bram's mid-boss join; kill loop in a 0.5 burst. | All boss asserts/polls unchanged |
| #14–#16 boss in-process | boss edge/replay/snapshot | Already stepped (in-process `stepWorld`); untouched. | — |
| #17 boss 20 Hz | boss throughput | **LIVE — untouched.** | — |
| #18 join snapshot | boss mid-boss join | Already controlled (in-process TestClient); untouched. | — |
| #19 revive | revive test 1 | `prepareDuo` pinned paused; down + bleedout drain in a timescale-1 burst; E-hold revive + HP/toast/downed polls + movement proof in one identical burst; V-7 grace poll (diagnostic string) in a timescale-1 burst without re-pin (→ Phase 3); summary wipe in a `leaveRunning` burst. | HP ≥ 50, toast, revive-count summary asserts unchanged |
| #20 Q-ping | revive test 2 | Whole segment (down, bram-downed poll, `q`, toast asserts) in a timescale-1 burst. | Toast asserts unchanged |
| #21 reconnect | reconnect | **LIVE — untouched.** | — |
| #22/#23 host | host tests 1–2 | `preparePair` joins with `pause:true` + `pinClockWhilePaused`; roster/badge reads paused (snapshots flow; leave/promotion wire events are not tick-gated); late join re-pauses confirmed. | Badge/toast/roster asserts unchanged |
| #24 audio | audio tests 1–2 | Test 1: clock pinned paused; toggle/Esc/M segment in a timescale-1 unpause→re-pause window (a paused solo snapshot opens the Esc menu and intercepts the toggle click; keyboard is suppressed while paused). Test 2: pinned paused; dash keypress in a timescale-1 window; spawn/fire/phase/night/restart verbs via `devVerb` while paused, re-freeze after the night jump. | All audio telemetry/cue asserts unchanged |
| #25 restart re-pin | shared | `rearmAfterRestartWhilePaused` (used by restart + arenas chapel). | — |
| #26/#27 art | art tests | Harness-only: `?dev=1` + pause-at-create/re-pause-after-join via `createDevRoom`/`joinDevRoom` (was plain `?debug=1` live). Asserts are rendered art/HUD only; snapshots paint while paused. | All art/HUD asserts unchanged |
| #28 dev-console | dev-console test | Already the model pattern; tightened: join now re-pauses confirmed, overlay `pause on` re-issued after the `night 4` jump (jumps may reset pause), Bram's readback via shared `readServerDevState`. | Same overlay commands/asserts |

Prioritization note (per brief): arenas (#1–#3), stoke (#4), smoke (#6), and
restart (#9/#10) were converted fully; every other classified probe was also
converted without weakening. No probe was left in live form except the three
designated LIVE rows (#8, #17, #21).

## Grep evidence — no per-spec ad-hoc pause/clock on converted paths

Search over `tests/e2e/` for ad-hoc clock/pause/timescale verbs
(`setLongClock`, `clock <n>`, `pause on|off`, `timescale`) outside
`dev-fixtures.ts`:

- `dev-fixtures.ts` — the shared helpers themselves (definition site) plus
  internal call sites. `setLongClock` is called only from
  `pinClockWhilePaused` now (definition-skip in the pin).
- `dev-console.spec.ts` — overlay `pause on` ×2 and `clock 600` **retained
  deliberately**: the dev-console overlay verbs are the probe's subject
  (AC-10); they now run after a confirmed pause (join re-pause + post-jump
  re-freeze) instead of an unconfirmed one.
- `boss.spec.ts` — comments only (the B-6 ordering comment); all verbs go
  through the shared helpers or `devVerb`-equivalent local `dev()` shim for
  state reads.
- Everywhere else: no ad-hoc pause/clock/timescale verbs remain on converted
  paths. Live segments that remain by design: smoke Esc solo test (#8),
  boss 20 Hz in-process test (#17), reconnect (#21), and the brief
  timescale-1 unpause windows for real keyboard input (stoke E-hold, audio
  Esc/M/dash, revive E/Q — all inside `unpauseConfirmed`/`runLiveBurst` with
  the 3600 s pin held and a confirmed re-pause).

## Diff audit — no skip/only/quarantine, no timeout inflation

- `git diff` touches only: `tests/e2e/dev-fixtures.ts`, `arenas.spec.ts`,
  `art.spec.ts`, `audio.spec.ts`, `boss.spec.ts`, `dev-console.spec.ts`,
  `host.spec.ts`, `restart.spec.ts`, `revive.spec.ts`, `smoke.spec.ts`,
  `stoke.spec.ts`, and this evidence file. `fixtures.ts`, `run-smoke.ts`,
  `reconnect.spec.ts` are untouched.
- No `test.skip`, `.only`, `fixme`, quarantine, or expected-fail marker was
  added (grep over `tests/e2e/` is clean). No test timeout was raised; all
  poll budgets keep their RM-32 sizes. The only budget-shaped change is
  inside `setPausedUntilConfirmed` (≥3 attempts before the deadline check,
  same 15 s rung) and the pin-skip in `pinClockWhilePaused` (fewer
  round-trips, same confirms) — both reduce, never extend, wall-clock risk.

## Verification results

- `bun run test:e2e` (local, foreground): **28/28 passed** (13.5 m), clean full run.
- `bun run test:e2e:smoke` (docker, `emberfall:e2e-…-275f7891701d`): **28/28 passed**
  (every spec file green, including arenas 3/3 and boss 7/7).
- `bun run verify`: clean (typecheck 286 files, lint, format 313 files, unit
  1611/1611, build).

Iteration notes (Targeted-Rerun Protocol, diagnostic strings preserved):
first full local run 23/28 passed. Fixes applied, then targeted reruns —
audio-lobby (unpause before the toggle click: a paused solo snapshot's Esc
menu intercepted it), smoke-main (dropped a bogus server-invuln confirm;
smoke arms client-only invuln), restart-lobby (dev-verb force-downs in
`wipe` — server-invulnerable HP/downed reports are ignored by `applyReport`),
pond/campsite (pin-skip + 3-attempt pause floor). First docker smoke run
24/28: arenas timed out (movement bursts at timescale 0.5 doubled wall time
vs the original live segments, and per-burst confirm round-trips were too
many for the container latency) and the Warden wall attack overshot its
phase before the freeze landed. Fixes: arenas movement bursts back to
timescale 1 (still burst-bounded with the 3600 s pin held), read-first skips
in `setPausedUntilConfirmed`/`setTimeScaleWhilePaused`, and a bounded
wind-up retry that re-raises the wall until the frozen readback shows it.
Targeted rerun (arenas + Warden) green locally at ~2× the previous speed,
then both full suites green as above. No budgets were widened at any point;
the local Ping 6.2 s contention seen mid-iteration did not recur in the
final runs.

## Primary verification

- Command: `bun run test:e2e` (run by primary on HEAD `6a14b09`, pre-squash)
- Exit code: 0 — **28/28 passed (13.3m)**, 1 worker, all eleven spec files green.
- Also run by primary: `bun run verify` — exit 0 (typecheck 286 files, lint, format 313 files, unit 1611/1611, build).
- Deterministic guard: `phase_guard.py --phase 2` → `ok: true`, clean tree, no state/secret violations, changed files = `tests/e2e/**` (11 files) + this evidence only, `can_squash: true`.
- Diff audit by primary: no `test.skip`/`.only`/`fixme`/quarantine additions; timeouts unchanged (re-indentation only); zero diff under `server/`, `client/`, `shared/` — harness-only change as required (NFR-2/AC-3).
- Docker proof (`test:e2e:smoke` 28/28) is re-proven three consecutive times in Phase 4 per FR-5/AC-4.
