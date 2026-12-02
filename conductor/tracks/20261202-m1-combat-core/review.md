# Review — M1a: Combat Core

| Field | Value |
|---|---|
| Track | `20261202-m1-combat-core` |
| Type | mvp |
| Branch | `feat/20261202-m1-combat-core` |
| Range | `edb3ca1..e500ff8` |
| Date | 2026-12-02 |
| Verdict | **PASS WITH FINDINGS** |

## Summary

Round 3 confirms N1–N4 are fixed: the shot origin is anchored to the server-tracked avatar (forged
far origins rejected, real muzzle accepted), the debug bridge is gated behind `?debug=1`, leaving
clears every per-player map, and the E2E wait/kill flow is real. Two residual issues are recorded as
debt rather than blockers: the N4 count assertion can still false-fail against the 5 s spawn ramp
(the target-id assertion is the real proof), and the relayed shot trail still forwards the unclamped
origin (cosmetic). All round-1 and round-2 blockers are closed; the container E2E passes against the
built image.

## Verification

| Check | Result |
|---|---|
| `bun run verify` | pass — 67 files, 309 tests, both builds, 84 formatted |
| `bun run test:integration` | pass — 61 tests |
| `bun run test:coverage` | pass — 97.71% lines / 93.33% branches |
| container smoke / E2E | primary re-run: image `935cebaf10a6`, `/health` 200, `1 passed (11.0 s)` |

## Requirements

| ID | Status | Note |
|---|---|---|
| FR-1, FR-3, FR-4, FR-5, FR-6, FR-7 | covered | — |
| FR-2 | covered | startup-failure path now tested |
| FR-8 | covered | client control gate tested |
| FR-9 | partial | no automated render assertion; browser evidence only |
| FR-10 | covered | container E2E kills a real Shade and asserts the id is gone on both tabs |
| NFR-1 | partial | snapshot budget proven; 60 fps unmeasured |
| NFR-2 | covered | enemy id/kind encode ranges checked |
| NFR-3, NFR-4, NFR-5, NFR-6 | covered | — |
| AC-6 | covered | downed control gate and overlays tested; E2E marker |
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

- README covers the fire fallback, combat controls, and M1a limits.
- `PROTOCOL_VERSION` carries the tag-12 additive note.
- `verification/integrated.md` is refreshed to the post-fix head and records AC-6 as passing, N5/N6 as
  debt, and 60 fps as unverified.

## History

| Round | Verdict | Critical | High | Medium | Low |
|---|---|---|---|---|---|
| 1 | BLOCK | 0 | 1 | 4 | 3 |
| 2 | PASS WITH FINDINGS | 0 | 0 | 2 | 2 |
| 3 | PASS WITH FINDINGS | 0 | 0 | 1 | 1 |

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

## Round 3 - delta re-review of N1-N4

Range `a5cf0ac..e500ff8` (code head `c9447f8`; `e500ff8` is plan state). All four findings are
`fixed` with code and tests. Primary re-run at the code head: `verify` 67 files / 309 tests,
integration 61, coverage 97.71% lines, image `935cebaf10a6`, container smoke `/health` 200, two-client
E2E `1 passed (11.0 s)`.

Residual findings, recorded as debt (not blockers; fix-round budget spent):

### Medium

**N5 - The redundant count poll can false-fail against the 5 s ramp.**
`tests/e2e/smoke.spec.ts` samples `beforeCount`, then polls `<= beforeCount - 1`. A Shade spawning
between the sample and the kill restores the count and the poll fails for its whole 5 s window even
though the target-id assertion proves the kill. Remove the two count polls and keep the target-id
assertion; if a cross-tab count proof is wanted, assert snapshot parity instead of a delta.
*Requirement:* FR-10 / AC-9. *Risk:* CI retries 2 mask it; local and pre-merge runs can flake.

### Low

**N6 - The relayed shot trail carries the unclamped origin.**
`server.ts` validates `clampShotOrigin(...)` but builds `ShotEventMessage` from `message.x/y`, so
teammates can see a cosmetic trail from anywhere. Relay the clamped origin (one line) or comment the
intent.

The range-check residual is by design: a client can still misreport its own position, and spec.md
keeps player movement client-owned with anti-cheat out of M1a scope. The origin clamp closes the
origin-only exploit; it does not make range authoritative against a lying client.

## Debt (round 3)

- N5: make the container E2E count assertion ramp-proof by removing the delta polls (test-only).
- N6: relay the clamped shot origin, or document why the raw trail is intentional (cosmetic).
- `client/` remains excluded from coverage; NFR-1's 60 fps is unmeasured.
