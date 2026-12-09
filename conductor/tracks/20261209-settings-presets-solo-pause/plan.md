# Settings, Three Difficulty Presets, and Solo Pause — Implementation Plan

> **Branch:** `feat/20261209-settings-presets-solo-pause`
> **Base:** `main` @ `257069e`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Difficulty Presets — Protocol, Sim, and Selection

- **Goal:** Creator-chosen Ember/Blaze/Inferno locked at room creation drives fire HP, light shrink, revive speed, and non-boss scaling per GDD §14.3, with Blaze identical to pre-track tuning.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-4, AC-1, AC-2, AC-3, AC-4, AC-5, AC-13
- **Touches:** `shared/src/protocol.ts`, `shared/src/codec.ts`, `shared/src/constants.ts`, `content/src/tuning.ts`, `content/src/index.ts`, `server/src/rooms.ts`, `server/src/session.ts`, `server/src/handlers.ts`, `server/src/broadcast.ts`, `server/src/sim/world.ts`, `server/src/sim/nights.ts`, `server/src/sim/enemies.ts`, `server/src/sim/world-helpers.ts`, `server/src/sim/revive.ts`, `client/src/app.ts`, `client/src/net/connection.ts`, `client/src/ui/lobby.ts`, `client/src/ui/hud.ts`, `client/src/ui/victory.ts`, `tests/unit/*.test.ts`, `tests/integration/*.test.ts`, `tests/e2e/*.spec.ts`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified
- **Checkpoint:** `26ec7e9` feat(settings): remappable key bindings, capture UI, HUD hint (protocol v14 unchanged)
- **Evidence:** `verification/phase-4.md` (primary re-runs green; flakes targeted-pass) + `verification/integrated.md`
- **Checkpoint:** `8252470` feat(presets): lock difficulty preset at room creation (protocol v13)
- **Evidence:** `verification/phase-1.md` (primary independent re-run green: verify 0, integration 149/149, e2e smoke 0 on rebuilt image)

- [x] **P1.T1: Preset definitions and validation** — covers: FR-1, FR-2
  - [x] **P1.T1.1: Add preset table (fire HP, shrink, revive multiplier, scaling) to content tuning with shared enum type and Blaze default**
  - [x] **P1.T1.2: Validate preset values at the schema/protocol boundary (unknown value rejected, missing defaults to Blaze)**
- [x] **P1.T2: Protocol — preset on the wire** — covers: FR-1, FR-4, AC-13
  - [x] **P1.T2.1: Add create-only `preset` to join, `preset` to welcome and snapshot; bump PROTOCOL_VERSION**
  - [x] **P1.T2.2: Update codec/protocol fixtures for the new version and fields**
- [x] **P1.T3: Server room and world wiring** — covers: FR-1, FR-4
  - [x] **P1.T3.1: Store the locked preset on the room; handlers reject invalid create presets and ignore preset on join-by-code**
  - [x] **P1.T3.2: Pass preset into world creation/session; emit preset on welcome and snapshot; restart keeps the preset**
- [x] **P1.T4: Sim effects per preset** — covers: FR-2, FR-3, AC-1, AC-2, AC-5
  - [x] **P1.T4.1: Apply preset fire HP and light shrink at world creation/restart (Blaze values unchanged)**
  - [x] **P1.T4.2: Apply preset scaling multiplier to non-boss enemy HP and spawn-count scaling; apply Ember revive-rate multiplier**
  - [x] **P1.T4.3: Parameterised tests for all three presets plus Blaze golden regression against pre-track tuning**
- [x] **P1.T5: Client selection and display** — covers: FR-1, FR-4, AC-4
  - [x] **P1.T5.1: Host-Room preset picker in the lobby flow; connection sends preset only when creating**
  - [x] **P1.T5.2: Show locked preset in HUD and end-of-run/victory summary for all clients**
- [x] **P1.T6: Integration and smoke coverage** — covers: AC-3, AC-4, AC-13
  - [x] **P1.T6.1: Integration tests — create/invalid/late-join/restart preset round-trip; e2e smoke asserts preset visibility**

## Phase 2: Solo Pause — Server Gate and Esc Menu Shell

- **Goal:** Esc pauses the server sim iff exactly one player is active (frozen timers, snapshots continue with `paused`), with auto-unpause on second active player and a new Esc menu/pause overlay; co-op Esc never pauses.
- **Depends on:** Phase 1
- **Covers:** FR-5, FR-6, AC-6, AC-7, AC-8, AC-13
- **Touches:** `shared/src/protocol.ts`, `shared/src/codec.ts`, `server/src/handlers.ts`, `server/src/session.ts`, `server/src/broadcast.ts`, `server/src/sim/world.ts`, `client/src/app.ts`, `client/src/ui/menu.ts`, `client/src/game/*.ts`, `tests/unit/*.test.ts`, `tests/integration/*.test.ts`, `tests/e2e/*.spec.ts`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified
- **Checkpoint:** `d6348cb` feat(pause): solo pause gate, Esc menu shell, and hidden-tab auto-pause (protocol v14)
- **Evidence:** `verification/phase-2.md` (primary independent re-run green: verify 0, integration 153/153, e2e smoke 0 on rebuilt image)

- [x] **P2.T1: Protocol — pause message and snapshot flag** — covers: FR-5, AC-13
  - [x] **P2.T1.1: Add client→server `pause { paused }` (set semantics) and `snapshot.paused`; bump PROTOCOL_VERSION and update fixtures**
- [x] **P2.T2: Server pause gate and lifecycle** — covers: FR-5, FR-6, AC-6, AC-7, AC-8
  - [x] **P2.T2.1: Accept pause only with exactly one active player; freeze via existing paused-step semantics; snapshots continue with paused flag**
  - [x] **P2.T2.2: Auto-unpause when a second player becomes active (join/rejoin); rejoin while paused stays paused; solo disconnect keeps sim frozen under existing away/forfeit clocks**
- [x] **P2.T3: Esc menu / pause overlay shell** — covers: FR-5, FR-10, AC-12
  - [x] **P2.T3.1: New menu UI (Resume, Settings slot, Leave) opened by Esc in solo (pause overlay) and co-op (menu only, never pauses)**
  - [x] **P2.T3.2: Render paused state from snapshot for the local player; suppress gameplay input while paused**
- [x] **P2.T4: Client wiring** — covers: FR-5, FR-6, AC-6, AC-8
  - [x] **P2.T4.1: Esc toggles pause intent in solo; visibilitychange auto-pauses a solo run when tab hidden**
- [x] **P2.T5: Integration and smoke coverage** — covers: AC-6, AC-7, AC-8, AC-13
  - [x] **P2.T5.1: Integration tests for gate/refusal/auto-unpause/frozen timers; e2e smoke drives solo Esc pause over a real socket**

## Phase 3: Settings Surface — Store, Shake, UI Scale, Outlines, Credits

- **Goal:** Landing/Esc-menu Settings screen backed by a forgiving localStorage store; volume housed, shake slider wired to existing shake, UI scale and outline variants live-applied; credits reachable.
- **Depends on:** Phase 2
- **Covers:** FR-7, FR-8, FR-10, AC-9, AC-10, AC-12
- **Touches:** `client/src/settings/settings.ts`, `client/src/ui/settings.ts`, `client/src/ui/menu.ts`, `client/src/ui/audio-controls.ts`, `client/src/app.ts`, `client/src/game/feedback.ts`, `client/src/render/vfx.ts`, `client/src/render/actors.ts`, `client/src/styles/*.css`, `tests/unit/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- **Checkpoint:** `6bf1fc2` feat(settings): forgiving store, settings panel, shake/UI-scale/outlines (no protocol change)

- **Evidence:** `verification/phase-3.md` (primary independent re-run green: bun run verify exit 0)

- [x] **P3.T1: Settings store** — covers: FR-7, AC-9
  - [x] **P3.T1.1: Typed settings (volume mirror, shake, UI scale, outlines) with defaults and forgiving load/save mirroring audio settings**
  - [x] **P3.T1.2: Per-field fallback for corrupt/older stored shapes; change-notification for live apply**
- [x] **P3.T2: Settings screen and mounting** — covers: FR-8, FR-10, AC-12
  - [x] **P3.T2.1: Settings UI mounted from landing and from the Esc menu / solo pause overlay**
  - [x] **P3.T2.2: House the existing audio-controls (volume/mute) inside Settings**
  - [x] **P3.T2.3: Static credits list linked from Settings**
- [x] **P3.T3: Screen-shake wiring** — covers: FR-8, AC-10
  - [x] **P3.T3.1: Slider scales existing trauma shake (0 disables); OS reduced-motion still forces none**
- [x] **P3.T4: UI scale** — covers: FR-8, AC-10
  - [x] **P3.T4.1: 1×/1.5×/2× scale applied to the DOM UI root live via CSS variable**
- [x] **P3.T5: High-contrast outlines** — covers: FR-8, AC-10
  - [x] **P3.T5.1: Enemy outline render variant toggled by setting (default off = current rendering)**
- [x] **P3.T6: Unit coverage** — covers: AC-9, AC-10
  - [x] **P3.T6.1: Persistence round-trip, corrupt/healing load, and apply-mapping tests**

## Phase 4: Key Remapping and Integrated Verification

- **Goal:** All keyboard actions remappable with capture UI and persistence; integrated verification over the whole track passes with coverage recorded.
- **Depends on:** Phase 3
- **Covers:** FR-9, AC-11, AC-12 (integrated), NFR-2, NFR-3
- **Touches:** `client/src/game/input.ts`, `client/src/ui/settings.ts`, `client/src/ui/hud.ts`, `client/src/settings/settings.ts`, `client/src/app.ts`, `tests/unit/*.test.ts`, `conductor/tracks/20261209-settings-presets-solo-pause/verification/integrated.md`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke && bun run test:coverage`
- **Status:** verified

- [x] **P4.T1: Input binding-map refactor** — covers: FR-9, AC-11
  - [x] **P4.T1.1: Replace hardcoded keys with a binding map for move ×4, dash, interact, help-ping; fixed keys (Esc, mouse fire, dawn 1/2/3, dev backtick) unchanged**
  - [x] **P4.T1.2: Bindings load from the settings store and apply live without restarting input**
- [x] **P4.T2: Press-to-bind capture UI** — covers: FR-9, AC-11
  - [x] **P4.T2.1: Capture flow in Settings (press a key to bind; discrete presses only, auto-repeat ignored; Escape itself refused)**
  - [x] **P4.T2.2: Conflict rejected keeping old binding; Esc cancels capture without opening the menu**
- [x] **P4.T3: HUD hint reflects bindings** — covers: FR-9, AC-11
  - [x] **P4.T3.1: Controls hint renders current bindings and updates on rebind**
- [x] **P4.T4: Remap unit coverage** — covers: AC-11
  - [x] **P4.T4.1: Binding dispatch, conflict/cancel, and persistence round-trip tests**
- [x] **P4.T5: Integrated verification** — covers: NFR-2, NFR-3
  - [x] **P4.T5.1: Run full verification (verify, integration, e2e smoke, coverage) and record integrated evidence**

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F-1, F-2, F-3, F-4, F-5, F-6 from review round 1.
- **Depends on:** Phase 4
- **Covers:** F-1, F-2, F-3, F-4, F-5, F-6
- **Touches:** `client/src/game/input.ts`, `client/src/ui/settings.ts`, `client/src/ui/hud.ts`, `client/src/settings/settings.ts`, `client/src/app.ts`, `client/src/app-types.ts`, `tests/unit/*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Checkpoint:** `dc53be8` fix(settings): address review findings F-1..F-6 (R1)
- **Evidence:** `verification/phase-R1.md` (primary re-run green)

- [x] **R1.T1: Resolve F-1 (held-Escape repeat guard)** � covers: F-1
- [x] **R1.T2: Resolve F-2 (disarm capture on external hide)** � covers: F-2
- [x] **R1.T3: Resolve F-3 (reserved keys refused as binds)** � covers: F-3
- [x] **R1.T4: Resolve F-4 (revive prompts follow interact binding)** � covers: F-4
- [x] **R1.T5: Resolve F-5 (healBindings no-duplicate consistency)** � covers: F-5
- [x] **R1.T6: Resolve F-6 (co-op dev-pause Esc menu dismissible)** � covers: F-6

