# Settings, Three Difficulty Presets, and Solo Pause — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

This track completes the remaining player-facing layer of milestone M3: three
difficulty presets chosen at room creation (Ember / Blaze / Inferno, GDD
§14.3), a server-authoritative solo pause (D72), and the GDD §22 settings
surface (volume, screen shake, UI scale, high-contrast outlines, full key
remapping) persisted client-side. It closes roadmap item RM-17.

## Problem / Motivation

Every run today is implicitly tuned to Blaze: there is no preset in the
protocol, sim, or UI, so a casual sibling and an experienced one get the same
challenge. A solo player cannot pause without the dev console. Accessibility
settings beyond audio do not exist, and keyboard input is hardcoded. M3's exit
criterion — "siblings play a full evening unaided" — needs a gentler on-ramp
(Ember), a real pause for single-player evenings, and settings that adapt the
game to mixed ages/skill (product principle: protect the casual player).

## Goals & Success Metrics

- **Goal:** a creator can pick Ember/Blaze/Inferno at room creation and the
  whole run (sim, wire, HUD, summary) consistently applies it; a solo player
  can Esc-pause/resume the server sim; every §22-floor setting (except the two
  deferred features below) exists, persists, and applies live.
- **Metric:** preset-parameterised unit/integration tests prove the GDD §14.3
  table and Blaze==pre-track tuning; e2e smoke covers preset + pause on the
  wire; settings persistence/remap unit tests pass; `bun run verify` green.

## Scope

### In Scope

- Preset definitions (GDD §14.3 values), creator selection at Host-Room
  creation (default Blaze), server validation, room/world storage, locked for
  the run, inherited by Run It Back and late joiners, carried on
  welcome/snapshot, shown in HUD and end-of-run summary.
- Preset effects on sim: fire HP, light shrink, revive speed (Ember), non-boss
  enemy HP/spawn scaling.
- Solo pause: client `pause` message gated server-side to exactly-one-active-
  player rooms; frozen sim via existing `world.paused`; `snapshot.paused`;
  Esc menu/pause overlay (new shell, also hosts Settings); tab-hidden
  auto-pause in solo; auto-unpause when a second player becomes active.
- Settings: forgiving localStorage store; volume (existing audio controls
  housed), shake slider incl. off, UI scale 1×/1.5×/2×, high-contrast
  outlines, full key remapping with capture UI; entry from landing and Esc
  menu; static credits list linked from Settings.

### Out of Scope

- Host migration / host authority beyond creator-picks-preset (RM-23).
- Run-record persistence and Records/history UI (RM-19). No SQLite writer
  exists today; RM-19's writer will persist the preset this track carries.
- Damage-numbers renderer (default-off toggle would be a no-op without it)
  and the D80 contextual-hints system + "Reset hints" row — deferred features,
  tracked as follow-ups.
- Balance retuning and a headless balance-sim runner (RM-7). No `bun run sim`
  script exists today despite docs references; preset evidence here is
  parameterised world tests.
- Lobby-start rework (combat currently starts immediately on create/join),
  gamepad, colorblind palette, server-synced profiles, mid-run preset change.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | The room creator picks Ember, Blaze (default), or Inferno at Host-Room creation. The server validates the value against the preset enum; an invalid value on create is rejected and no room is created. A preset sent when joining by code is ignored — the room's locked preset wins. The preset is locked for the run and inherited by Run It Back and late joiners. | must |
| FR-2 | Preset effects follow GDD §14.3 exactly: fire HP Ember 150 / Blaze 100 / Inferno 75; light shrink 3 / 5 / 8 px per night; Ember revive 20% faster (channel rate ×1.2); scaling ×0.85 / ×1.0 / ×1.2 applied to non-boss enemy HP scaling and spawn-count scaling. Boss HP and dawn fire heal are not preset-scaled. | must |
| FR-3 | Blaze reproduces pre-track tuning exactly (fire HP, shrink, revive, scaling, pulses) — guarded by regression tests. | must |
| FR-4 | The locked preset is carried on `welcome` and `snapshot`, displayed in the HUD, and shown in the end-of-run/victory summary. It is kept in memory for RM-19's future run-record writer; this track writes no database record. | must |
| FR-5 | In a room with exactly one active player, Esc toggles a server-authoritative pause: the sim freezes (night/dawn/down timers included) via the existing paused-step semantics, snapshots continue and carry `paused: true` while paused, and Esc/resume unpauses. Pause requests from rooms with ≠1 active players are rejected/no-op. | must |
| FR-6 | Pause edges: a second player becoming active (join/rejoin) while paused auto-unpauses server-side; tab-hidden auto-pauses a solo run; co-op Esc opens the menu but never pauses (D72); rejoining a still-paused solo run shows paused until resumed; if a paused solo player disconnects, the sim stays frozen while the wall-clock away window runs and forfeit ends the run via the existing path. | must |
| FR-7 | Settings persist in `localStorage` only (per browser; no cookies/accounts), load forgivingly (missing/corrupt ⇒ defaults, mirroring audio settings), and apply live where safe (shake, UI scale, outlines, volume, keys). | must |
| FR-8 | Settings controls: volume (existing audio mixer controls), screen-shake slider 0–100 including off (OS reduced-motion still forces no shake), UI scale 1×/1.5×/2× applied to the DOM UI, high-contrast enemy-outlines toggle (default off). | must |
| FR-9 | Keyboard actions — move ×4, dash, interact, help-ping — are remappable via press-to-bind capture; bindings persist and apply immediately; binding an already-bound key is rejected and keeps the old binding; Esc during capture cancels capture only (opens no menu); Esc/menu, mouse fire, dawn 1/2/3, and the dev-console backtick stay fixed. The HUD controls hint reflects current bindings. | must |
| FR-10 | Settings are reachable from the landing screen and the in-game Esc menu (including the solo pause overlay). A static credits list is linked from Settings. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Protocol version bumped for preset-in-join/welcome/snapshot, the `pause` message, and `snapshot.paused`; codec/protocol fixtures updated in the same phases. |
| NFR-2 | Test-first for `shared/`/`server/` logic; 80% coverage gate on new `shared/`/`server/` code, recorded with `bun run test:coverage` at integrated verification (note: `bun run verify` itself excludes coverage). |
| NFR-3 | Wire-changing phases (1–2) carry e2e smoke evidence (`bun run test:e2e:smoke`). |
| NFR-4 | Settings apply on change only — no per-frame allocation or polling; pause reuses existing paused-step semantics (snapshots continue, sim frozen). |
| NFR-5 | Dev-console pause remains dev-only (`DEV_TOOLS=1`) and unchanged; no dev path is used to satisfy player-facing pause. |
| NFR-6 | No cookies, accounts, or server-side profile/settings storage is introduced (guidelines §9, D103). |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Worlds created per preset show fire HP 150/100/75, shrink 3/5/8, scaling ×0.85/×1.0/×1.2 (unit/world tests). | FR-2 |
| AC-2 | Under Blaze, pre-track tuning values (fire HP, pulses, enemy HP scale, shrink, revive timings) are unchanged (golden regression tests). | FR-3 |
| AC-3 | Create with an invalid preset value is rejected and creates no room; create with no preset defaults to Blaze. | FR-1 |
| AC-4 | Joiner and late joiner receive the locked preset on welcome/snapshot; Run It Back keeps the preset; HUD and end summary display it. | FR-1, FR-4 |
| AC-5 | Ember revive channel completes 20% faster than Blaze (unit test); Blaze/Inferno revive unchanged. | FR-2 |
| AC-6 | Solo Esc pauses server-side: sim time and dawn/down timers freeze, snapshots keep arriving with `paused: true`; Esc resumes. | FR-5 |
| AC-7 | With two active players, pause is refused and Esc never pauses; a second player joining/rejoining a paused solo room auto-unpauses. | FR-5, FR-6 |
| AC-8 | Tab-hidden in solo auto-pauses; drop-and-rejoin while paused lands still-paused. | FR-6 |
| AC-9 | Settings survive reload (localStorage round-trip); corrupt stored value boots to defaults without errors. | FR-7 |
| AC-10 | Shake 0 disables shake and intermediate values scale it, reduced-motion overrides the slider; UI scale visibly scales DOM UI; outlines toggle switches enemy outline rendering; volume drives the existing mixer. | FR-8 |
| AC-11 | Rebinding move/dash/interact/help-ping works live and persists; conflicting rebind is rejected keeping the old binding; Esc cancels capture without opening the menu; HUD hint shows the new bindings. | FR-9 |
| AC-12 | Settings open from landing and from the Esc menu (co-op) and solo pause overlay; credits list is reachable from Settings. | FR-10 |
| AC-13 | Protocol version bumped with fixtures updated; e2e smoke exercises preset selection/visibility and solo pause over real sockets. | NFR-1, NFR-3 |

## Edge Cases

- Preset field present on a join-by-code message: ignored, room preset wins (FR-1).
- Creator creates room then immediately leaves (away/forfeit): preset stays locked on the room; no re-pick (host authority is RM-23).
- Solo pause then disconnect: sim frozen; wall-clock away expiry still forfeits the seat and ends the run (FR-6).
- Second player joins during a dawn pause: auto-unpause, dawn resumes from frozen timer.
- Capture-bind while a key is held / auto-repeat keydown: ignored (capture takes discrete presses only); binding `Escape` itself is refused (fixed key).
- Corrupt/partial settings JSON (older shape, wrong types): per-field fallback to defaults.
- UI scale at 2× with browser zoom: DOM scale composes; layout may scroll rather than break (menus are DOM).

## Dependencies

- **Tracks:** `20261206-audio-foundation` (roadmap RM-15) — satisfied; archived complete and its merge commit is an ancestor of `main` @ `257069e` (verified live). Its audio settings store and controls UI are the pattern/host for FR-7/FR-8.
- **External:** none.

## Open Questions & Assumptions

- **Assumption:** preset "scaling" multiplies the combined night×player enemy HP scaling and spawn-count/pulse scaling for non-boss enemies; the exact composition point is a Phase 1 implementation detail constrained by AC-2 (Blaze identical).
- **Assumption:** boss HP is not preset-scaled (boss nights already run 50% trash pressure); retuning bosses per preset is RM-7.
- **Assumption:** dawn fire heal (+15) is not preset-scaled (not a §14.3 axis).
- **Assumption:** strings follow the existing per-module UI convention; no new strings module is created (guidelines §8 describes one that does not exist yet).
- **Assumption:** pause requests carry no sequence/ack beyond `snapshot.paused` confirmation; rapid Esc toggling is idempotent server-side (set, not flip, semantics from the client intent).

## References

- GDD §14.3 presets (D22), §14.1–14.2 scaling (D36/D39), §16.3 solo pause (D72), §17.1 screens, §22 accessibility (D27/D28/D77), D55 Blaze win-rate target.
- `conductor/product-guidelines.md` §3 pause/AFK, §4 v1 accessibility floor, §7 tab-hidden, §9 storage/identity, §10 credits-from-Settings.
- Roadmap RM-17 (this track); RM-23 (host migration), RM-19 (records), RM-7 (balance) as follow-ups.
