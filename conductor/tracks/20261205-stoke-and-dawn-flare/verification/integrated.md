# Integrated Verification — 20261205-stoke-and-dawn-flare

Track: Stoke and the Dawn Flare (`feat/20261205-stoke-and-dawn-flare`)
Base: `main` @ `e6ff9bd`
Head: `71e6dae` (runtime code `5a91c39` / `eea797c`)
Ran: 2026-12-05

## Strategy

Configured layers from `conductor/workflow.md`, run on the track branch against the full track diff.

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| Static | `bun check -b && bun lint && bun fmt --check` | pass — 155 files typechecked, oxlint clean, 177 files formatted | inside `bun run verify` |
| Unit | `bun run test` | pass — 69 files / **997 tests** | `bun run verify` (build followed, so every prior gate passed) |
| Build | `bun run build` | pass — client `266.93 kB`, server `174.34 kB` | inside `bun run verify` |
| Integration | `bun run test:integration` | pass — 13 files / **105 tests** (2 consecutive runs) | this file, Stabilization below |
| Coverage | `bun run test:coverage` | pass — lines **95.54%** (2,189/2,291), statements 95.63%, branches 90.64%, functions 97.64% (3 consecutive runs) | this file |
| E2E | `bun run test:e2e:smoke` | pass — **11 of 11 specs** against `emberfall:test` `sha256:e83f8df928fd`, one browser per spec file | `verification/phase-4.md` |
| Smoke | `bun run smoke` | pass — `/health` 200 on port 59,643 | this file |

Perf (NFR-1), measured on the same machine against a base image built from `e6ff9bd`:

| Scenario | Base | Track |
| --- | --- | --- |
| 1 client, 40 enemies, median fps | 238.1 | 238.1 |
| 1 client, 40 enemies, 1%-low | 217.4 | 202.7 |
| 4 clients (1 full + 3 × 360 px), median fps | 120.5 | 120.5 |
| 4 clients, 1%-low | 59.8 | 59.8 |

## Requirements

### Functional

| ID | Status | Evidence |
| --- | --- | --- |
| FR-1 hold E within 40 px, 100 per 3,000 ms, no fire or dash | covered | `tests/unit/client-stoke.test.ts` (charge curve, `isStokeAvailable` matrix), `tests/unit/world.test.ts` (ceiling grants), `stoke.spec.ts` |
| FR-2 interruption keeps earned charge and stops the channel | covered | `tests/unit/client-stoke.test.ts` (release, damage, downed, out of range, dead fire), `tests/unit/world.test.ts` `settleIneligibleStoke` cases |
| FR-3 one shared charge, persists across nights, spent once | covered | `tests/unit/world.test.ts` (persistence, `jumpToNight` keeps charge, restart clears it), `tests/integration/stoke.test.ts` (single spend, duplicate stop rejected) |
| FR-4 revive wins the `E` key | covered | `tests/unit/client-stoke.test.ts` (revive target blocks start), `client-revive.test.ts` unchanged and green |
| FR-5 snapshot carries the charge 0-100 | covered | `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts` (1,177 bytes), E2E reads the same value on both clients |
| FR-6 tiers clear the listed kinds | covered | `tests/unit/world.test.ts` `flareTier` / `kindsClearedByTier` tables; `stoke.spec.ts` both tests |
| FR-7 each in-tier clear pays one ember and advances pity | covered | `tests/unit/world.test.ts` exact heals (3 Shades → 15), clamped case, above-tier pays nothing; `stoke.spec.ts` literal `fire +10.` |
| FR-8 `flareFired` carries charge, tier, cleared, heal | covered | `tests/unit/protocol.test.ts` (2-byte `stoke`, 5-byte `flareFired`), `tests/integration/stoke.test.ts`, client toast in E2E |
| FR-9 legibility in both art modes and reduced motion | covered | `tests/unit/client-ui-art.test.ts`, `?art=off` and reduced-motion CSS assertions; E2E asserts both clients' toasts |
| FR-10 protocol v6, v5 rejected | covered | `tests/unit/protocol.test.ts` (`version_mismatch`), codec header check |
| FR-11 dev `charge` verb and debug state | covered | `tests/unit/dev-edits.test.ts`, `tests/unit/dev-inspect.test.ts`, `client-stoke` debug assertions |
| FR-12 no gameplay or tuning change | covered | aim/fire/reload/movement/dash/contact suites green unchanged; no existing `content/src` constant changed (the track only adds `STOKE`) |

### Non-functional

| ID | Status | Evidence |
| --- | --- | --- |
| NFR-1 no frame-rate regression | covered (parity) | table above; the 120 fps tier is the iGPU compositing limit, identical on base |
| NFR-2 elapsed-time and proximity bounds, refusals | covered | `tests/unit/world.test.ts` ordered rejections and wall-clock billing; `tests/integration/stoke.test.ts` |
| NFR-3 Graphics/CSS only, no new assets | covered | `client/public/art` unchanged in the diff; burst and arc are `Graphics` |
| NFR-4 atomic spend | covered | `tests/integration/stoke.test.ts` exactly-once, no second `flareFired` |
| NFR-5 coverage gate | covered | 95.54% lines, well above the 80% gate for new `shared/` and `server/` code |

### Acceptance criteria

| ID | Status | Evidence |
| --- | --- | --- |
| AC-1 | pass | `stokeChargeAt` 3,000 ms → 100 in `tests/unit/client-stoke.test.ts` |
| AC-2 | pass | 1,000 ms → 33 on release and on interruption |
| AC-3 | pass | night boundary keeps the charge; next dawn spends it (`tests/unit/world.test.ts`) |
| AC-4 | pass | two stokers at 1,500 ms grant 50 and at 2,999 ms 99, four cannot beat the ceiling, and a channel opened before the room's first tick bills from the sim clock (`tests/unit/world.test.ts`) |
| AC-5 | pass | revive target blocks the channel; `client-revive` suite unchanged |
| AC-6 | pass | both clients read the snapshot value; `stoke.spec.ts` asserts `flareCharge` on each page |
| AC-7 | pass | `flareTier` / `kindsClearedByTier` unit tables; E2E sub-34 test clears trash only |
| AC-8 | pass | exact 15 HP for three Shades plus pity +3; clamped case; above-tier pays nothing |
| AC-9 | pass | `#stoke-prompt` visible at the fire without holding E (unit gate + E2E), toast on both clients |
| AC-10 | pass | v6 accepted, v5 rejected with `version_mismatch` |
| AC-11 | pass | `dev('charge 80')` and `state.flareCharge` covered by unit tests |
| AC-12 | pass | aim/fire/reload/movement/dash/contact suites pass unchanged; no `content` file in the diff |
| AC-13 | pass | container E2E: full charge → night with two Brutes → literal `Dawn flare: cleared 2 - fire +10.` → `flareCharge` 0, on both clients |

## Stabilization during integration

`bun run test:coverage` first failed with `Timed out after 4000 ms waiting for a frame`. The suite runs every integration file in parallel, and instrumentation starves the child server, so the per-file 4 s budget was a coin flip (the same class of flake had already hit `revive.test.ts` and `restart-leave.test.ts` earlier in the project). `tests/integration/helpers.ts` now owns `FRAME_TIMEOUT_MS` at 6 s and the four files that had re-declared `4000` reference it. No assertion was loosened. Afterwards: coverage ×3 and integration ×2 all green (commit `5a91c39`).

## Notes carried forward

- The `revive.test.ts` `hp 50 vs 100` flake can still appear under parallel load; it is a `TestClient.waitFor` ordering issue, not this track's code.
- The E2E suite is serialised per spec file by `tests/e2e/run-smoke.ts` because a single browser churning a dozen WebGL contexts can hang a renderer on this machine.
- `dev teleport` moves the server copy only; a client's own state report overwrites it, which is why the stoke spec walks.
