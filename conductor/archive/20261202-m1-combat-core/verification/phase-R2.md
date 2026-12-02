# Phase R2 — Round-2 Review Fixes

| Field | Value |
|---|---|
| Track | `20261202-m1-combat-core` |
| Phase | Phase R2 — Round-2 Review Fixes |
| Date | 2026-12-02 |
| Branch | `feat/20261202-m1-combat-core` |
| Base | `a5cf0ac` |
| Code head | `e24fa15` |
| Result | Verified: `bun run verify`, `bun run test:integration`, `bun run test:coverage`, the container build, container smoke, and the two-client E2E all pass (primary re-run at `b6d606d`) |
| Tasks | R2.T1–R2.T5 complete |

## Commands

| Command | Exit | Result |
|---|---:|---|
| `bun run verify` | 0 | 67 files typechecked; oxlint clean; 84 files formatted; 24 test files / 309 tests (5.74 s); client 875 modules / 411.66 kB entry; server 111 modules / 116.69 KB |
| `bun run test:integration` | 0 | 6 files / 61 tests passed in 4.66 s |
| `bun run test:coverage` | 0 | 24 files / 309 tests; 97.76% statements, 93.33% branches, 98.24% functions, 97.71% lines |
| `docker info` | — | **Blocked**: the executor returned `permission.rejected`; Docker never ran |
| `bun run test:e2e:smoke` | — | **Blocked**: needs the `emberfall:test` image and Docker, which are denied here |
| `bun run test:e2e` | — | **Blocked**: `playwright.config.ts` has no `webServer`, so it needs a server already listening on `127.0.0.1:3000`; background shell is denied |

### `bun run verify` breakdown

```
bun check -b            ✓ No type errors in 67 files across 1 project [172.08ms]
bun lint (oxlint)       ✓ no findings
bun fmt --check         ✓ All 84 files are formatted
vitest run              ✓ 24 files / 309 tests (5.74 s)
vite build (client)     ✓ 875 modules, 411.66 kB entry
bun build (server)      ✓ 111 modules, 116.69 KB
```

## Findings

| Finding | Resolution | File(s) and test | Commit |
|---|---|---|---|
| **N1** (Medium) A client-authored shot origin made range advisory | `SHOT_ORIGIN_TOLERANCE_PX = 64` and `clampShotOrigin(origin, avatar)` anchor the recorded origin to the server-tracked avatar; a non-finite or >64 px origin falls back to the avatar. `handleShot` finds the sender in `room.players` and registers the clamped origin. The R1 "far avatar with a near origin is accepted" integration case is replaced by a rejection case and a real-muzzle acceptance case. | `server/src/sim/world.ts`, `server/src/server.ts`; `tests/unit/damage.test.ts` (`clampShotOrigin`: 40 px kept, 65 px and NaN/Infinity fall back); `tests/integration/damage.test.ts` (forged origin 700 px from the avatar rejected with HP unchanged; 8 px muzzle inside range accepted) | `42d3e1c` (+ formatter `c613c9b`) |
| **N2** (Medium) The debug bridge shipped active in production | `isDebugEnabled(search)` is true only for `?debug=1`; `main.ts` installs the hook only under the flag and still removes it on close. `debugAttackEnemy` goes through `canPlayerAct`, fires from the real local position offset 8 px toward the target, and refuses targets beyond `PISTOL.range`. E2E fixtures navigate to `/?debug=1`. The hook code stays in the bundle by design (the E2E runs the production container), so the flag is the gate. | `client/src/debug.ts`, `client/src/main.ts`, `client/src/game/game.ts`, `tests/e2e/fixtures.ts`; `tests/unit/client-debug.test.ts` (`?debug=1` true; `''`, `?debug=0`, `?debug`, `?other=1` false) | `deb766d` |
| **N3** (Low) `removePlayer` left shot/hit maps behind | `removePlayer` deletes the id from `players`, `shotSeq`, `shotOrigins`, and `hitTimes`. | `server/src/sim/world.ts`; `tests/unit/world.test.ts` seeds all four maps for two players, removes one, and asserts only that id's entries are gone | `b94a0e8` |
| **N4** (Low) The E2E kill count could race the 5 s ramp | The kill proof reads Aria's own `self` position, waits up to 15 s (75 × 200 ms) for a Shade within 450 px, reads `#enemy-count`, fires three `attackEnemy` calls 350 ms apart, polls both tabs to `<= beforeCount - 1`, then asserts the target id is absent from `debugEnemies()` on both tabs. Movement and downed proofs are unchanged. | `tests/e2e/smoke.spec.ts` (`waitForEnemyNear`, `numericEnemyCount`, target-id assertion) | `e24fa15` |

## Acceptance and requirement mapping

| Item | Evidence |
|---|---|
| AC-6 (0 HP stops play, last player ends the room) | `debugAttackEnemy` now routes through `canPlayerAct({ downed, ended })`; the four-state unit matrix stays green and the E2E downed marker/companion roster proof is unchanged. |
| AC-9 (all configured checks and the two-client E2E pass) | `verify`, integration, and coverage pass here. The rewritten E2E (flag-gated hook, ramp-proof kill) is typechecked but must run in the primary's container, which Docker denies here. |
| FR-6 (server-validated hits) | Hit range is now measured from an origin no farther than 64 px from the server-tracked avatar; the forged-far-origin integration case proves the exploit is closed while the 8 px muzzle case keeps the accuracy. |
| FR-10 (kill clause in the browser E2E) | The kill proof attacks a real chasing Shade from the real muzzle and asserts the dead id disappears from both tabs' snapshots, so a ramp spawn cannot fake or mask the kill. |

## Deviations

| File | Reason |
|---|---|
| `server/src/server.ts` | A formatter-only follow-up commit (`c613c9b`) was needed because `bun fmt --check` flagged the collapsed `clampShotOrigin` call after the N1 commit; history is not amended. `bun run fmt` itself is denied to this executor, so the line was fixed by hand. |
| `tests/integration/damage.test.ts` | The N1 rejection case parks the avatar at `PISTOL.range + 180` px (~700 px) rather than the brief's "~700 px" literal, because `pointAtDistance` must also stay inside the arena and clear of obstacles. |
| `tests/e2e/smoke.spec.ts` | The 15 s enemy wait is a 75 × 200 ms loop rather than `expect.poll` so the found id can be returned directly with no clock read and a deterministic 15 s ceiling. |

## Notes

- `?debug=1` is now the only way to reach `window.__emberfallDebug`; the bundle still contains the hook, which is the accepted trade-off for running the E2E against the production image. `removeDebugHook()` runs on every close.
- `debugAttackEnemy` returns false when downed, ended, the enemy is unknown, or the enemy is beyond `PISTOL.range` from the 8 px muzzle. The server still validates sequence, rate, damage, and range.
- Coverage stays above the 80% gate (97.71% lines) with no threshold change.
- Docker is denied to this executor, so `emberfall:test` was not rebuilt and neither the container smoke nor the two-client E2E ran here. The primary should build the image and run `bun run smoke:container` and `bun run test:e2e:smoke`.

## Primary verification

Independently re-run by the orchestrator on the committed tree at `b6d606d` (no trust in the
subagent report). `.conductor/` is the only untracked path.

| Command | Result |
|---|---|
| `bun run verify` | **exit 0** — 67 files typechecked, oxlint clean, 84 files formatted, 24 test files / **309 tests**, client 875 modules (411.66 kB entry), server 116.69 KB |
| `bun run test:integration` | **exit 0** — 6 files / **61 tests** (4.58 s) |
| `bun run test:coverage` | **exit 0** — 97.76% statements, 93.33% branches, 98.24% functions, **97.71% lines**; `server/src/sim` 97.15% lines; gate 80% |
| `docker build -t emberfall:test .` | **exit 0** — image `sha256:935cebaf10a6…`; 875 client modules, 111 server modules |
| `bun run smoke:container` | **exit 0** — `container-smoke: ok — /health 200 and the client served on host port 32782` |
| `bun run test:e2e:smoke` | **exit 0** — `1 passed (11.0 s)`; the flag-gated, ramp-proof two-client spec runs against the built container |

Diff audit `a5cf0ac..HEAD`: 13 files, +306/−35 — the five R2 tasks, the R1 evidence correction, and
the R2 evidence, with no plan/metadata/protocol-version changes.

Code audit:

- `clampShotOrigin` keeps a finite origin within 64 px and otherwise returns the avatar; `handleShot`
  returns early when the sender is absent from `room.players` and registers the clamped origin.
- The forged-origin integration case measures from the clamped avatar and asserts `accepted: false`
  with HP unchanged on the next snapshot; the real 8 px muzzle case asserts `accepted: true`.
- `isDebugEnabled` accepts only `?debug=1`; `main.ts` installs the hook only under the flag;
  `debugAttackEnemy` uses `canPlayerAct`, the real local muzzle, and `PISTOL.range`.
- `removePlayer` clears all four per-player maps; the unit test proves other players survive.
- The E2E waits for a Shade within 450 px, asserts the count is `<= beforeCount - 1` on both tabs,
  and asserts the target id is gone from both snapshots.

Result: **verified** at head `b6d606d`.
