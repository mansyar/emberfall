# Review — M1a: Combat Core

| Field | Value |
|---|---|
| Track | `20261202-m1-combat-core` |
| Type | mvp |
| Branch | `feat/20261202-m1-combat-core` |
| Range | `edb3ca1..918ebe8` |
| Date | 2026-12-02 |
| Verdict | **PASS WITH FINDINGS** |

## Summary

The protocol, simulation, and client combat are well-separated by authority and unusually well
tested: the codec has a length/version/non-finite case for every branch, the sim takes `nowMs` and
`dtMs` rather than reading the clock, hit validation is ordered and documented, and the integration
suite drives the real socket loop. Two problems block the merge: production spawns are seeded with
`Math.random`, and the container E2E's movement proof is a false positive because the fire pulses and
Shades walk. The container E2E also never exercises FR-10's kill clause, encode range checks miss the
new enemy fields, and AC-6's downed marker has no test.

## Verification

| Check | Result |
|---|---|
| `bun run verify` | pass — 61 files, 278 tests, both builds, ~7 s |
| `bun run test:integration` | pass — 59 tests |
| `bun run test:coverage` | pass — 97.58% lines / 93.01% branches |
| container smoke / E2E | not run by reviewer (Docker excluded); recorded in integrated evidence |

## Requirements

| ID | Status | Note |
|---|---|---|
| FR-1, FR-3, FR-4, FR-5, FR-6, FR-7 | covered | — |
| FR-2 | partial | startup-failure path untested (F8) |
| FR-8 | partial | client stop-moving untested (F5) |
| FR-9 | partial | no automated render assertion; browser evidence only |
| FR-10 | partial | container E2E movement is a false positive (F2) and never kills (F3) |
| NFR-1 | partial | snapshot budget proven; 60 fps unmeasured |
| NFR-2 | partial | enemy id/kind encode range unchecked (F4) |
| NFR-3, NFR-4, NFR-5, NFR-6 | covered | — |
| AC-6 | partial | downed control gate and marker untested (F5) |
| AC-1..AC-5, AC-7..AC-9 | covered | AC-9 still passes after fixes |

## Findings

### High

**F1 — Production simulation uses `Math.random`.**
`server/src/sim/world.ts:131` defaults `createWorld(random = Math.random)` and
`server/src/server.ts:119` calls `createWorld()` with no argument, so `spawnShade`'s point pick at
`world.ts:403` is unseeded in every real room. There is no `shared/src/rng.ts`. Unit tests inject a
stub and hide it.
*Why:* room behaviour is not reproducible for debugging or for later night/wave generators, and it
violates the determinism rule in the TypeScript style guide §4.
*Fix:* add a seeded PRNG in `shared/`, derive the seed from the room code, make the random source
required, and assert same-seed worlds match.
*Requirement:* FR-4.

### Medium

**F2 — E2E movement proof cannot fail for the right reason.**
`tests/e2e/smoke.spec.ts:43-55` compares full-canvas screenshots while the fire glow pulses and
Shades walk, so a broken state relay still passes.
*Fix:* assert remote coordinates through a debug hook.

**F3 — FR-10's kill clause is missing from the container E2E.**
The smoke never fires; the three-hit kill only exists in-process.
*Fix:* add a deterministic target hook and assert the enemy count drops on both tabs.

**F4 — Snapshot encode skips enemy field range checks.**
`shared/src/codec.ts:261-268` writes `enemy.id`/`enemy.kind` unchecked; `assertUint16Fields` covers
other `enemyId` fields but not this one, and `kind` has no check. NFR-2 requires every new field to be
range-checked on encode.
*Fix:* validate both, with tests.

**F5 — AC-6 downed behaviour is untested.**
`client/src/game/game.ts:268` gates movement and fire on `downed`, and the marker is DOM, but no unit
or browser test reaches it. Solo play shows the ended overlay instead, so the marker path exists only
with 2+ players and is never automated.
*Fix:* extract the control predicate, unit-test it, and add a two-client downed check.

### Low

**F6 — A due respawn is discarded when spawning fails.**
`world.ts:574-584` consumes the due time even when `spawnShade` returns null, replacing the 8 s
contract with the 5 s ramp.

**F7 — Hit range origin differs by the muzzle offset.**
The client fires from an 8 px muzzle and expires 520 px from there; the server measures 520 px from
the avatar, leaving an 8–16 px band of silently rejected hits.
*Fix:* validate from the accepted shot's origin with a collision-radius tolerance.

**F8 — P1.T2.2's startup-failure test was not written.**
`validateContent` is only called directly in tests; dropping the module-level call would not fail CI.

## Overrides

None.

## Plan compliance

All six phases delivered; every checkpoint matches its result. Four deviations are documented in
`verification/integrated.md` and justified. Two promises narrowed the work: the missing startup test
(F8) and the container E2E dropping FR-10's kill (F3).

## Out of scope

No waves, nights, embers, revive, audio, upgrades, or persistence. Tag 12 `enemyContact` is additive
and documented.

## Debt

- `client/` remains excluded from coverage; the downed/ended overlays and combat gate are the first
  untested client behaviour (F5).
- NFR-1's 60 fps line should be marked unverified or measured.
- The container E2E's screenshot diff should stay only as a render smoke, not a movement proof.

## Doc sync

- README should name the fire fallback in the Shade chase sentence.
- `PROTOCOL_VERSION` needs a comment that tag 12 is additive-only.
- `verification/integrated.md` should promote AC-6's honest status after the fix and mark 60 fps
  unverified.

## History

| Round | Verdict | Critical | High | Medium | Low |
|---|---|---|---|---|---|
| 1 | BLOCK | 0 | 1 | 4 | 3 |
| 2 | PASS WITH FINDINGS | 0 | 0 | 2 | 2 |

## Round 2 - delta re-review of F1-F8

Range `75e7048..4cad89b`. All eight round-1 findings are `fixed` with real code and tests. The
container E2E ran on the rebuilt image: `1 passed (11.2 s)`, `/health` 200, image `67118ba5d61c`.
Round-2 checks: 302 tests, 60 integration, 97.69% lines.

New findings created by the R1 fixes:

### Medium

**N1 - The shot-origin fix makes range advisory.** `server.ts:337` stores the client's `{x,y}` and
`world.ts:366-372` measures from it, so any client can claim a muzzle beside a Shade and hit from any
distance. *Fix:* clamp the recorded origin to 64 px of the server-tracked avatar, falling back to the
avatar; prove a forged far origin cannot land a hit.

**N2 - The debug bridge ships in the production bundle.** `main.ts:187` installs
`window.__emberfallDebug` on every welcome. *Fix:* require `?debug=1` (the E2E passes it), and route
`attackEnemy` through `canPlayerAct`. *Doc:* `phase-R1.md:85` overstates its isolation.

### Low

**N3 - `removePlayer` leaves shot/hit maps behind.** Delete `shotSeq`, `shotOrigins`, `hitTimes` with
the player.

**N4 - The E2E kill count can race the 5 s ramp.** Poll `<= beforeCount - 1` and assert the target id
is absent from `debugEnemies()`, which is ramp-proof and stronger.

Round-1 partials FR-2, FR-8, FR-10, NFR-2, and AC-6 are now covered. FR-9 (render evidence) and
NFR-1's 60 fps remain partial by design and are recorded as known limits.
