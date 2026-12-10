## Summary

Ships the GDD §14.3 difficulty presets (Ember/Blaze/Inferno, locked at room creation, protocol v13), a server-authoritative solo pause with an Esc menu shell (protocol v14), and the §22 settings surface: a forgiving localStorage store with housed audio controls, screen-shake and UI-scale controls, high-contrast outlines, credits, and fully remappable keyboard bindings with press-to-bind capture. Blaze reproduces pre-track tuning exactly (golden-tested), so existing rooms and balance are unchanged by default.

## Track

- **ID:** `20261209-settings-presets-solo-pause`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261209-settings-presets-solo-pause/spec.md`](conductor/archive/20261209-settings-presets-solo-pause/spec.md)
- **Plan:** [`conductor/archive/20261209-settings-presets-solo-pause/plan.md`](conductor/archive/20261209-settings-presets-solo-pause/plan.md)
- **Review:** [`conductor/archive/20261209-settings-presets-solo-pause/review.md`](conductor/archive/20261209-settings-presets-solo-pause/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Difficulty Presets — Protocol, Sim, Selection | Preset definitions, v13 wire carriage, locked room preset, sim effects, lobby picker | verified | `8252470` | Blaze golden-identical; boss HP and dawn heal unscaled |
| 2: Solo Pause and Esc Menu Shell | `pause{paused}` v14, exactly-one-active server gate, auto-unpause, Esc menu, hidden-tab auto-pause | verified | `d6348cb` | Co-op pause refused server-side; frozen sim with snapshots flowing |
| 3: Settings Surface — Store, Shake, UI Scale, Outlines, Credits | Forgiving settings store + panel on landing/Esc menu, housed volume, shake/UI-scale/outlines live-applied | verified | `6bf1fc2` | Audio store stays authoritative for volume; settings mirrors |
| 4: Key Remapping and Integrated Verification | Binding map for move×4/dash/interact/help-ping, press-to-bind capture, HUD hint, full-track verification + coverage | verified | `26ec7e9` | Coverage 88.18% stmts / 80.19% branches; no protocol change |
| R1: Review Fixes (round 1) | Resolve F-1…F-6 | verified | `dc53be8` | Held-Escape repeat guard, capture disarm on external hides, reserved keys refused, revive prompts follow bindings, heal no-duplicate, co-op dev-pause menu |
| R2: Review Fixes (round 2, fast path) | Resolve F-7/F-8 delta findings | verified | `d26366b` | Unbound-interact prompt fallback; co-op Esc opens menu during dev pause |

## Requirements

- [x] `FR-1` — Preset locked on the room at creation; join-by-code preset ignored; invalid create rejected with no room
- [x] `FR-2` — GDD §14.3 values: fire HP 150/100/75, shrink 3/5/8, Ember revive ×1.2, scaling ×0.85/×1.0/×1.2 (boss HP and dawn heal unscaled)
- [x] `FR-3` — Blaze == pre-track tuning (golden regression tests)
- [x] `FR-4` — Preset carried on welcome/snapshot; shown in HUD and end-of-run summary; Run It Back inherits
- [x] `FR-5` — Solo pause server-gated to exactly one active player; co-op pause refused; Esc menu in both modes
- [x] `FR-6` — Second active player auto-unpauses; tab-hidden solo auto-pauses; drop/rejoin semantics per spec
- [x] `FR-7` — Forgiving per-field settings store (localStorage only)
- [x] `FR-8` — Shake slider incl. 0/off (reduced-motion forces none), UI scale 1×/1.5×/2×, outlines toggle default off, volume housed
- [x] `FR-9` — Remappable move×4/dash/interact/help-ping with capture UI; fixed Esc/mouse/dawn-keys/backtick; HUD hint reflects bindings
- [x] `FR-10` — Settings reachable from landing and Esc menu; credits linked from Settings
- [x] `NFR-1`…`NFR-6` — Protocol bumps with fixtures (v13, v14), test-first shared/server code, coverage recorded, e2e smoke on wire phases
- [x] `AC-1`…`AC-13` — per `verification/integrated.md` roll-up

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| unit/lint/typecheck/build | `bun run verify` | pass (1660 tests; see R2 evidence for final head) | `conductor/archive/20261209-settings-presets-solo-pause/verification/integrated.md` |
| integration | `bun run test:integration` | pass (153 tests; targeted re-runs for known load flakes) | `verification/phase-2.md`, `verification/integrated.md` |
| e2e smoke | `bun run test:e2e:smoke` (image rebuilt from head) | pass — incl. preset-lock and solo-pause wire tests | `verification/integrated.md` |
| coverage | `bun run test:coverage` | pass — 88.18% statements / 80.19% branches / 91.45% functions / 88.11% lines | `verification/integrated.md` |

Phase-by-phase evidence: `verification/phase-1.md` … `phase-4.md`, `verification/phase-R1.md`, `verification/phase-R2.md`.

## Media

- No media captured in this PR: a faithful capture needs a Docker image rebuild from the final tree (R1/R2 changed client code after the integrated rebuild) plus a scripted drive of landing/Esc flows; the e2e smoke suite already drives the real HUD preset label and solo-pause overlay over sockets. Say the word and a capture can follow.

## Review

- **Verdict:** `PASS`
- **Rounds:** 2 (round 1 BLOCK with 1 High / 1 Medium / 4 Low → R1 fixes; round-2 delta re-review PASS WITH FINDINGS with 2 new Low cross-effects → R2 fast-path fixes)
- **Fixed:** 8 findings (F-1…F-8)
- **Accepted/deferred:** 0

## Deviations and risks

- Per-phase minimal plumbing outside plan Touches, each recorded in phase evidence: lobby picker/HUD markup in `client/index.html`, client preset plumbing, connection `sendPause`, render/Game setters for shake/outlines/bindings, and test-fixture room literals for the now-required `Room.preset`.
- Binding press-to-bind replaces an action's whole key list (defaults keep WASD + arrows); a pathological corrupt-storage heal can leave an action unbound (panel shows blank; prompts fall back to "your interact key") — rebindable from the panel.
- Known unrelated integration-test wall-clock flakes under parallel load (documented in phase evidence; always targeted-green).

## Follow-ups

- none

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

- Wire protocol moves v12 → v13 (presets) → v14 (pause): reverting restores the earlier version and older clients are rejected cleanly with `version_mismatch` in the meantime. No server-side data migration: settings are localStorage-only, presets carry no persisted state beyond the room.
