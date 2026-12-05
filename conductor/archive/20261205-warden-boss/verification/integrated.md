# Integrated verification — Boss Framework and the Warden (Night 5)

Branch: `feat/20261205-warden-boss`  
Final phase state: `e9b2af0` (Phase 6 state commit)  
Code tree: Phase 6 squash `49da438`; the state commit changes only `plan.md` and
`metadata.json`.  
Base: `main` at `55c4f62` (roadmap/product refinements included).

## Gate results

| Command | Exit | Result |
|---|---:|---|
| `bun run verify` | 0 | 163 files typechecked; lint clean; 185 files formatted; **72 test files / 1,105 tests passed**; client Vite build and server Bun bundle green |
| `bun run test:coverage` | 0 | 72 files / 1,105 tests; **92.7% statements, 86.48% branches, 95.6% functions, 92.66% lines** overall. `server/src` 82.89% statements / 79.47% branches / 85.24% functions; `server/src/sim/world.ts` 92.94 / 85.35 / 97.08; `shared/src` 98.23 / 95.42 / 99.01. The 80% new-code gate is met on statements/lines; the boss additions are heavily exercised by the unit/integration suites. |
| `bun run fetch-assets:check` | 0 | 57 assets / 1,397,867 bytes verified, including the Warden body and shield |
| `docker build -t emberfall:test .` | 0 | Image `sha256:8633683756268cbf3866f00732b0d373ca0ebb2e60bd69ea25031d76e66df09f`, rebuilt after the Phase 5 client and the projectile-target fix |
| `bun run test:e2e:smoke` | 0 | **12/12 tests passed** across 7 spec files: art 2, boss 1 (1.2 m), dev-console 1, restart 3, revive 2, smoke 1, stoke 2 |

The container suite ran on the Phase 6 code tree. The final state commit does not change
application code, so the result carries to `e9b2af0`. Details are in
`verification/phase-6.md`.

## Acceptance criteria

| AC | Evidence |
|---|---|
| AC-1 | `tests/integration/night-loop.test.ts` + `boss.test.ts` (warning, targetable only when active, night 4/6 unchanged); phase-2/6 evidence |
| AC-2 | `content.test.ts` HP-by-player rule (1,600/2,400/3,200/4,000); phase-1/2 evidence |
| AC-3 | `client-boss.test.ts` Bash cone hit/knockback + `boss.test.ts` fire-only-if-inside and 3.5 s cooldown; phase-3 evidence |
| AC-4 | `boss.test.ts` front-arc rejection/back acceptance, 50% speed, 3 s wall; phase-3 evidence |
| AC-5 | `client-boss.test.ts` Slam circle/knockback + `boss.test.ts` 90 px fire check and 4 s weak point; phase-3 evidence |
| AC-6 | `boss.test.ts` + `pressure.test.ts` phase-1/2 summons, 6-Swarmling and 12-add caps, pulse trash separate; phase-4 evidence |
| AC-7 | `boss.test.ts` 60% transition: attack cancel, 1.2 s stagger, shield gone, 4 s weak point, +30% speed; phase-2/3 evidence |
| AC-8 | `boss.test.ts` 2× inside / 1× outside weak point after validation; phase-3 evidence |
| AC-9 | `boss.test.ts` enrage cooldowns/summons + `client-boss.test.ts` HUD enrage mapping; phase-4/5 evidence |
| AC-10 | `boss.test.ts` single-payment death rewards (3 embers, +10 fire, one banked pick per connected player incl. downed) and dawn; phase-2 evidence |
| AC-11 | `pressure.test.ts` half pulse points + `night-loop.test.ts` boss night clock and non-boss timer; phase-4 evidence |
| AC-12 | `client-boss.test.ts` HUD model + `tests/e2e/boss.spec.ts` (name, meta, hidden night timer on both clients); phase-5/6 evidence |
| AC-13 | `client-boss.test.ts` telegraph view/shape/radius incl. Wall/Summon fallback; E2E shows the HUD during the fight; phase-5/6 evidence |
| AC-14 | `art-boss.test.ts` manifest/fallback; `fetch-assets:check` 57 assets; `?art=off` shape path; phase-5 evidence |
| AC-15 | `dev-console.test.ts` + `dev-edits.test.ts` all boss verbs under `DEV_TOOLS=1`, rejected otherwise; phase-6 evidence |
| AC-16 | `protocol.test.ts` v7 boss snapshot/attack round-trip, v6 rejection, raw-frame range checks, 1,221-byte snapshot budget; phase-1 evidence |
| AC-17 | Rebuilt-container suite 12/12 including the two-client Warden warning, shield block, phase transition, weak point, and death→dawn; phase-6 evidence |

## Cross-cutting checks

- **Determinism / authority:** boss timers use `world.simTimeMs`; the sim does not read
  the wall clock. Player HP damage remains client-resolved (approved spec decision);
  the server owns boss HP, fire damage, weak-point multiplier, shield rejection, and
  rewards. `game.ts` applies boss player damage at impact once per `attackId`.
- **Wire:** protocol 7; v6 peers are rejected; the boss block and attack event are
  encoded/decoded with finite-value and range checks; the snapshot is 1,221 bytes.
- **Coverage:** 92.7% statements overall; `world.ts` 92.94%; `dev.ts` 81.01%; `shared`
  98.23%. Client code is excluded from the 80% gate per `conductor/workflow.md`.
- **Art/licensing:** Tiny Dungeon CC0 knight and shield; licence note updated; manifest
  and `fetch-assets` verify.

## Known limits / deferred

- The human four-player night-5 clear is deferred to RM-7; this track proves mechanics
  automatically and makes no human-clear claim.
- The dawn flare does not chip the Warden: boss death ends the night before dawn
  resolves. Recorded as an as-built GDD note; the earlier chip idea was withdrawn.
- Audio and the Gaunt do not ship; night 7 remains a trash placeholder.
- Client presentation is verified by client unit tests plus the container E2E; the
  human fun/social gates are future playtests.

## Post-review verification (final code)

- Code state: `092c705 fix(review): cover the near-field Shield Wall tell (N1, N4)`, state `259dad9`.
- `bun run verify`: 163 files typechecked, 72 test files / 1,116 tests passed, client and server builds green. One review run hit the known timing-sensitive `tests/integration/revive.test.ts` flake under parallel load; the file passed 7/7 in isolation and the full rerun passed.
- Rebuilt `emberfall:test` from the final tree (`docker build`, exit 0) and ran `bun run test:e2e:smoke`: 12/12 across 7 specs, including the two-client night-five Warden spec at 1.3 m (warning, shield block, phase transition, weak point, death to dawn).
- AC-17's rebuilt-container half is satisfied on the final code; FR-15/AC-13 are covered after R2; N2/N3 remain recorded debt.
