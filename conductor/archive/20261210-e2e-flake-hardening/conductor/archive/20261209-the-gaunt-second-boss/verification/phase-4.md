# Phase 4 Verification — Integrated Boss-Night Verification

- **Track:** `20261209-the-gaunt-second-boss` — The Gaunt: second boss and its night-7 fight
- **Phase:** 4 — Integrated Boss-Night Verification
- **Date:** 2026-12-09
- **Branch:** `t3/c75a1ee4`
- **Base commit:** `d21dadf`
- **Head commit:** `b2dadde` (implementation; this evidence file is committed after it)
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Brief verification (exact) | `bun run test:integration && bun run test:e2e:smoke && bun run smoke` | 0 | Integration 19 files / 133 tests passed; all 8 e2e specs passed (20 tests, including 7 in `boss.spec.ts`); `/health` smoke returned 200. |
| Supporting | `bun run verify` | 0 | No type errors in 247 files; oxlint clean; 273 files formatted; 109 unit files / 1527 tests passed; Vite client + Bun server builds succeeded. |
| Environment prerequisite | `docker build -t emberfall:test .` | 0 | Rebuilt the smoke image from current source; the pre-existing image predated Gaunt content (night 7 had no `bossId`) and could not spawn the Gaunt. |
| Format remediation | `bun fmt --no-script tests/e2e/boss.spec.ts` | 0 | Reformatted the new spec after an intermediate edit; no semantic change. |

No check was retried more than twice. The first smoke run failed because the stale Docker image never spawned the Gaunt; the rebuilt image resolved it. An intermediate cooldown assertion used the wrong pre-tick sim time; it was corrected to read the cooldown immediately before the enrage tick. A local-source Playwright run (`E2E_BASE_URL=http://localhost:5173`) was used to diagnose those failures; stray dev-server children were stopped before the final chain, which then passed cleanly.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-1 | Invalid boss id/kind duplicates or dangling night references fail validation | Phase 1 content validation (`92b593b`) and the full unit suite (`bun run verify`, 1527 tests) remain green; no content was touched. | done |
| AC-2 | Gaunt spawns only on night 7 after the 1 s warning at a clear point | New browser test `two clients see the night-seven Gaunt phase two and victory` spawns via `night 7`, asserts `BOSS_STATE.warning`, HUD `Entering`/`Night 7`, no shield, and both clients' name; Phase 2 unit tests cover the clear spawn point and nights 1–6 absence. | done |
| AC-3 | Snapshot boss block with Gaunt kind/current attack, no protocol bump, under 2 KB | New Node-side test `the four-player Gaunt snapshot stays under 2 KB` builds a 4-player/40-enemy/64-byte-name snapshot with boss `kind: GAUNT.kind` and an in-flight attack, encodes it to **1270 bytes (< 2048)**, decodes it losslessly, and asserts the decoded boss kind. `PROTOCOL_VERSION` remains 10; no protocol file changed. | done |
| AC-4 | Fire-only aggro, standoff, no contact damage, server-side push-out | Phase 2 sim tests (`tests/unit/boss.test.ts`) establish these Gaunt behaviors; all unit and integration suites pass unchanged in this phase. | done |
| AC-5 | Cone/circle attacks damage only inside post-telegraph shapes; cooldowns respected | Phase 2 sim tests cover Gaunt cone/circle/multi-circle damage and cooldown gating; new client unit test asserts Gaunt `bash` → cone, `slam` → circle, `summon` → ring telegraph views. | done |
| AC-6 | Exactly one phase transition, then phase-2 speed and attack set | New browser test forces `boss phase 2` and asserts HUD `Phase 2` without `Shield up`; new edge test asserts `enterPhaseTwo` yields exactly one stagger, opens the weak point, and that no attack fires until the stagger ends. Phase 2 unit tests cover the 30% speed multiplier and signature attack unlock. | done |
| AC-7 | Phase-2 signature attack cannot fire or resolve before the transition | New edge test asserts `attackKind === none` through the entire stagger; Phase 2 test asserts `startBossAttack(summon)` is rejected before the transition. | done |
| AC-8 | Night-7 trash continues; Gaunt spawns no adds | Phase 2 test `keeps night-7 trash pulses alive while the Gaunt summons nothing` remains green in the full unit suite; new replay test projects 60 ticks of enemies and boss state deterministically. | done |
| AC-9 | Max HP scales base/+50%/+100%/+150% at 1–4 players | Phase 1/2 scaling tests `[1800, 2700, 3600, 4500]` remain green; new mid-boss join test asserts the joined client's `maxHp === bossHpForPlayers(GAUNT, 1)`. | done |
| AC-10 | Enrage speeds cadence by the configured percentage, nothing else | New edge test makes enrage due during a stagger, proves it is deferred until the staggered branch releases, then asserts `boss.enraged === true` and the remaining bash cooldown equals `enrageSimMs + (until - enrageSimMs) * (1 - 0.25)`; Phase 2 test proves `triple_grave` remains usable. | done |
| AC-11 | Rewards and victory paid once; no double payout | New edge test kills the Gaunt with a downed `p2` present, asserts banked picks for both players, `GAUNT.rewards.embers` dropped, `NIGHT_PHASE.victory`, and a repeated death signal rejected with `no_enemy`/0 HP and no extra payout; browser test asserts `#victory` on both clients. Phase 2 defeat paths (fire-0/full wipe) remain green. | done |
| AC-12 | Client renders Gaunt, shape+color telegraphs (≤3 Hz), HUD phase | New unit `describe('night-seven Gaunt client model (AC-12)')` pins `actor.gaunt`, no shield (Warden keeps one), `Phase 2 · Weak point`, `Enrage 1:30`, warning marker visibility, and cone/circle/ring views with no shield visual; browser test asserts live HUD `#boss-name`, `#boss-meta`, hidden `#night-timer`, and hidden HUD after death. | done |
| AC-13 | Identical seeds replay identical spawn/attacks; no wall-clock dependence | **Closed here:** `identical seeds replay the same Gaunt fight with no wall-clock dependence` runs two 60-tick 4-player fights at seed 7 and compares the full projected boss/enemy state string; a `+5,000,000` ms wall-clock offset yields the identical string, seed 11 differs. | done |
| AC-14 | Boss suites pass at 4 players within the 20 Hz loop budget | New Node-side test steps 20 fixed 50 ms ticks with 4 players, the Gaunt and the 40-enemy cap; sim time is exactly 1000 ms, enemy cap holds, wall time was **9.34 ms** (< 1000 ms). Integration (19/133) and all 7 boss e2e tests pass. | done |

## Edge cases (brief P4.T1)

- Same-tick death vs night clock: night clock reaches 0 with the boss alive (clock held), the kill then yields victory and `rewardsPaid`; a later hit is rejected as `no_enemy` with 0 HP.
- Enrage during stagger: enrage remains false and no attack fires until the stagger ends; cooldown compression applies to the remaining time on the first active tick.
- Warning hit and post-death hit rejected: both return `{ accepted: false, reason: 'no_enemy', enemyHp: <hp|0> }`.
- Mid-boss join: a second integration client receives the existing Gaunt boss block (`id`, `kind`, HP, `maxHp`) in its first snapshot after joining.
- Downed player on kill: paid the banked pick once alongside the living shooter; repeated death signal pays nothing.
- Defeat paths (fire-0/full wipe): covered by Phase 2 tests and still green; no reward and no victory.

## Non-functional requirements

| ID | Requirement | Evidence | Status |
|---|---|---|---|
| NFR-1 | Protocol v7 unchanged; boss snapshot under 2 KB | No protocol change; measured 1270 bytes for the worst-case 4-player boss snapshot. | met |
| NFR-2 | Server owns Gaunt state; malformed/replayed hits cannot bypass windows | Warning/post-death hit rejections, stagger attack lockout, enrage timing and once-only payout are asserted at the sim layer in `boss.spec.ts`. | met |
| NFR-3 | Sim deterministic under room seed, no wall-clock reads | Seed-replay equality with an offset wall clock (AC-13) plus fixed-tick tests throughout. | met |
| NFR-4 | 20 Hz loop holds with 4 players, Gaunt and enemy cap | 20 ticks in 9.34 ms wall time; integration/e2e suites green. | met |

## Evidence paths

- `tests/e2e/boss.spec.ts` — new night-7 Gaunt browser test plus Node-side sim contracts: edge cases, determinism, snapshot budget, loop timing, mid-boss join (all collected by the fixed `test:e2e:smoke` chain).
- `tests/unit/client-boss.test.ts` — new Gaunt client model/HUD/telegraph unit tests (collected by `bun run verify`).
- `tests/integration/boss-entry.ts`, `tests/integration/victory-entry.ts` — left unchanged; they are spawned fixture servers, not vitest-collected specs, so no assertions were added there (see Notes).
- Commits: `b2dadde` (tests), this file (docs, committed separately).

## Deviations

None. All code edits stayed inside the brief's `Touches`; no production, protocol, content, plan, spec or product-doc file was changed.

## Notes

- The two integration `*-entry.ts` files in `Touches` are spawned server fixtures. Vitest's default include only collects `*.test.ts`/`*.spec.ts`, so putting `describe`/`it` blocks there would never run. Sim-level guarantees were therefore placed in `tests/e2e/boss.spec.ts`, which the fixed `test:e2e:smoke` chain collects; the fixtures required no changes because their night-7 durations were already set in Phase 2.
- The pre-existing `emberfall:test` image contained an older server build with no boss on night 7, so the Gaunt browser test could not pass until the image was rebuilt from current source. This is an environment artifact, not a repository change; the fixed chain command was not altered.
- `boss gaunt` remains an unsupported dev verb; the browser test uses `night 7` (the supported `jumpToNight` path). No dev-tool gating changed.
- `stepWorld` evaluates boss timers from the pre-tick sim time; the enrage cooldown assertion accounts for this explicitly.
- The intermediate local-server Playwright run showed flakiness unrelated to the code (browser join/hook timeouts after a long Vite session); the final Docker-based smoke chain passed all specs.
- No new runtime dependency or protocol bump; no coverage gate change.

## Primary verification

- **Command:** `bun run test:integration && bun run test:e2e:smoke && bun run smoke`
- **Exit code:** 0
- **Result:** verified — 19 integration files/133 tests, 8 e2e specs/20 tests (7 boss tests including AC-13 replay equality, 1270-byte snapshot, 9.34 ms loop, and all edge cases), and `/health` smoke all green. Supporting `bun run verify` exit 0: typecheck, lint, format, 1527 unit tests and both builds green.

## Primary verification (independent)

- **Command:** `bun run test:integration && bun run test:e2e:smoke && bun run smoke`
- **Exit code:** 0
- **Result:** verified on independent re-runs. Deterministic guard `ok: true`, tree clean, no state/secret violations, `can_squash: true`. First combined attempt failed on environment load (orphaned smoke processes from the phase run starved server boot; browser specs timed out, including pre-existing ones). After killing those orphans: integration 19 files / 133 tests green, e2e smoke 8 specs / 20 tests green (Gaunt browser test passed; snapshot 1270 bytes; loop 20 ticks in 61.56 ms), `/health` smoke 200. Phase squashed to checkpoint `f4f5797`.
