# Phase 2 Verification — Solo Pause: Server Gate and Esc Menu Shell

- **Track:** 20261209-settings-presets-solo-pause — Settings, three difficulty presets, and solo pause
- **Phase:** 2 — Solo Pause — Server Gate and Esc Menu Shell
- **Date:** 2026-12-09
- **Branch:** `t3/conductor-implement-settings-presets-solo-pause`
- **Base commit:** `5eb37c14934621df2b06e751676dba9de7abe101` (includes phase-1 squashed commit 8252470, protocol v13)
- **Head commit:** `50bff11031d1d821711c30b4d04d0c9fbefb2a10`
- **Result:** verified

## Scope delivered

- **P2.T1 (protocol v14):** client→server `pause { paused }` message (tag 30, set semantics) and trailing `snapshot.paused` byte (always on the v14 wire; decoded field omitted when false). `PROTOCOL_VERSION` 13→14, exactly one bump. Fixtures, budget (+1 snapshot byte, 1272→1273), and version literals updated. Commit `83d1f8e`.
- **P2.T2 (server gate):** `handlePause` accepts pause only with exactly one active player (`activePlayers(...).length === 1`); freezes via existing `world.paused` step-skip semantics while snapshots keep flowing with the `paused` flag. Co-op `paused:true` refused with `invalid_phase` ("Pause is only available in a solo run."); ended runs refuse `invalid_phase`; co-op `paused:false` is a no-op (preserves dev-console pause, NFR-5). Auto-unpause on join-by-code and on rejoin when a second player becomes active; rejoin into a still-solo paused room stays paused; solo disconnect stays frozen under existing away/forfeit clocks (no new timers). Dev-console `pause` verb unchanged. Commit `4026179`.
- **P2.T3 (Esc menu shell):** new `client/src/ui/menu.ts` (`EscMenu` with Resume / Settings slot `#esc-menu-settings` / Leave), overlay markup reusing existing HUD overlay classes (no new stylesheet). Esc opens the menu in solo (pause overlay, title "Paused") and in co-op (menu only, never pauses). Snapshot `paused` drives the overlay and input suppression. Commit `0ef3339`.
- **P2.T4 (client wiring):** Esc toggles pause intent in solo via `sendPause` (set semantics); co-op Esc never sends pause. `visibilitychange` auto-pauses a solo run when the tab is hidden. Gameplay input suppressed while paused at two layers: `KeyboardInput.setPaused` (Escape still works to resume) and app-level `sendState` gate. Commit `0ef3339` (format fix `edfa125`).
- **P2.T5 (tests):** `tests/integration/solo-pause.test.ts` (frozen timers with continuing paused snapshots, co-op refusal, auto-unpause on second join, disconnect + still-solo rejoin stays paused) and a new e2e smoke test driving solo Esc pause over a real socket. Commit `9634bf0`; audio-spec interaction fix `50bff11`.

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| unit | `bunx vitest run tests/unit/protocol-messages.test.ts tests/unit/protocol-codec.test.ts tests/unit/presets.test.ts tests/unit/snapshot-budget.test.ts` | 0 | 171 passed after budget expectation 1272→1273 (initial budget-only failure fixed) |
| typecheck | `bun check -b` | 0 | No type errors in 256 files |
| verify (attempt 1) | `bun run verify` | 1 | `client/src/app.ts` fmt failure (fixed by `bun fmt`, commit `edfa125`) and one unrelated `night-loop.test.ts` boss-frame timeout under parallel load |
| targeted re-run | `bunx vitest run tests/integration/night-loop.test.ts` | 0 | 4 passed — confirms known parallel-load flake, unrelated to Phase 2 |
| verify (attempt 2) | `bun run verify` | 0 | Typecheck, lint, format check, full unit/integration suites, client + server build all pass |
| integration | `bun run test:integration` | 0 | 21 files, 153 tests passed (includes new `solo-pause.test.ts`, 4 tests) |
| docker | `docker build -t emberfall:test .` | 0 | Image rebuilt from head before smoke (smoke serves prebuilt image and never rebuilds), per brief E2E note |
| e2e smoke (attempts 1–2) | `bun run test:e2e:smoke` | 1 | New Esc test passed; pre-existing `audio.spec.ts` lobby test timed out: its Escape-to-close-popover step now also opens the solo pause menu (FR-5, correct new behavior), whose overlay blocks the later canvas click |
| e2e smoke (attempt 3) | `bun run test:e2e:smoke` | 0 | All specs pass, including `solo Esc opens the pause overlay and freezes the night clock`; audio spec fixed to dismiss the pause menu before canvas input (commit `50bff11`) |

Verification command from the brief (`bun run verify && bun run test:integration && bun run test:e2e:smoke`), with the Docker rebuild required by the brief's E2E note: final result exit 0 across all three legs (verify attempt 2, integration, smoke attempt 3). The image used for smoke was built from `edfa125`; the only later commit (`50bff11`) changes a host-side e2e spec and is not shipped in the image.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-6 | Esc pauses the server sim iff exactly one player is active; timers frozen, snapshots continue with `paused` (FR-5) | `solo-pause.test.ts` "freezes sim timers while snapshots continue with paused set" (`remainingMs` identical across later paused snapshots, resumes on `paused:false`); e2e "solo Esc opens the pause overlay and freezes the night clock" (real socket Esc → menu visible, `remainingMs` frozen 600ms, Esc resumes) | verified |
| AC-7 | Co-op Esc / pause request never freezes the sim | `solo-pause.test.ts` "refuses a co-op pause and never freezes the sim" (`invalid_phase` error; `remainingMs` keeps decreasing for both clients); server gate checks exactly one active player before setting `world.paused` | verified |
| AC-8 | Second active player auto-unpauses; rejoin into still-solo paused room stays paused; solo disconnect stays frozen under existing clocks (FR-6) | `solo-pause.test.ts` "auto-unpauses when a second player joins the paused solo room" and "stays paused across a disconnect and a still-solo rejoin"; auto-unpause hooks at join-by-code and rejoin in `handlers.ts`; no new timers introduced | verified |
| AC-13 | Protocol v14 carries `pause` (set semantics) and `snapshot.paused`; codec/fixtures/budget consistent | `PROTOCOL_VERSION` 13→14 (single bump); pause round-trip + snapshot paused-byte codec tests in `protocol-messages.test.ts`; raw fixture builder appends the v14 paused byte; snapshot budget 1273; `bun run verify` green | verified |
| AC-12 (shell slot only) | Esc menu shell exists with Settings mount point for Phase 3 (FR-10 slot) | `client/src/ui/menu.ts` + `#esc-menu-settings` mount in `client/index.html`; e2e asserts the slot is attached and Resume/Leave visible. Settings contents are Phase 3 | verified (shell only, per brief) |

## Evidence paths

- `tests/integration/solo-pause.test.ts`
- `tests/e2e/smoke.spec.ts` ("solo Esc opens the pause overlay and freezes the night clock")
- `tests/unit/protocol-messages.test.ts` (pause codec tests), `tests/unit/snapshot-budget.test.ts`, `tests/unit/protocol-fixtures.ts`
- `conductor/tracks/20261209-settings-presets-solo-pause/verification/phase-2.md` (this file)

## Deviations

- `client/index.html` — Esc menu overlay markup added (outside Touches; smallest necessary change, reuses existing HUD overlay classes so no stylesheet change was needed). Recorded per brief rule.
- `client/src/net/connection.ts` — `sendPause` added and incoming client-only `pause` ignored in dispatch (outside Touches; required by the new protocol message, mirrors existing `send*` methods).
- `client/src/app-types.ts` — `sendPause` added to `ConnectionView`, `MenuView` exported type, optional `menuFactory` app option (outside Touches; required to type the new wiring and keep injectable-test seams consistent).
- `tests/e2e/audio.spec.ts` — pre-existing lobby audio test updated: after Escape closes the HUD audio popover, it now also dismisses the solo pause menu (Escape → `#esc-menu` hidden) before clicking the canvas. Within Touches (`tests/e2e/*.spec.ts`); the menu overlay legitimately blocks canvas input while open, which timed out the old spec at 120s. Listed here because it changes a pre-existing spec beyond the new tests.

## Notes

- Pause freeze reuses the existing `world.paused` step-skip; dawn auto-pick was already guarded by `!world.paused`, and restart already resets `world.paused = false`, so no `server/src/sim/world.ts` or `server/src/broadcast.ts` changes were needed.
- `snapshot.paused` is optional on the `SnapshotMessage` type and omitted by the decoder when false, so pre-existing fixtures/objects are unchanged; the byte is unconditional on the v14 wire.
- Dev-console pause remains an ungated direct `world.paused` set (NFR-5); player pause is the separate gated path. A co-op `pause { paused:false }` is a no-op and does not clear a dev pause.
- Known flake observed and recorded, not hidden: `night-loop.test.ts` boss test timed out once under parallel load during verify attempt 1; targeted re-run passed (4/4), and verify attempt 2 passed fully.
- Phase 3 mounts Settings into `#esc-menu-settings`; no settings UI was built in this phase.

## Primary Verification (independent re-run, 2026-12-09)

Re-ran on head \99ea667\ after rebuilding the serve image from head (exit 0):

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| verify | \un run verify\ | 0 | green |
| integration | \un run test:integration\ | 0 | 21 files, 153 tests passed |
| e2e smoke | \un run test:e2e:smoke\ | 0 | smoke incl. solo Esc pause test + stoke passed |

Guard: ok, can_squash true. Deviations (index.html menu markup, connection/app-types sendPause plumbing, audio.spec solo-menu dismissal) are minimal and accepted. Phase commits squashed to one by primary.
