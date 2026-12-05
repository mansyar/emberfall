# Phase 5 Verification — Lobby & HUD Mute Toggle and Collapsible Volume Popover

- **Track:** 20261206-audio-foundation
- **Phase:** 5 — Lobby & HUD Mute Toggle and Collapsible Volume Popover
- **Date:** 2026-12-06
- **Branch:** `feat/20261206-audio-foundation`
- **Base commit:** `1d038449532f81a11d286ab094447f7f674e9442`
- **Head commit:** `234a9edff974d997db8b5ab29f6748832bfafa6e`
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Format | `bun fmt` | 0 | Reformatted `client/index.html`; all 209 files now formatted. |
| Types | `bun check -b` | 0 | No type errors in 183 files. |
| Focused unit | `bunx vitest run tests/unit/client-audio-ui.test.ts` | 0 | 14 tests passed (1 file). |
| Flake triage | `bunx vitest run tests/integration/revive.test.ts` | 0 | 7 tests passed when run alone. |
| Full verify | `bun run verify` | 0 | `bun check -b`, `bun lint`, `bun fmt --check`, `vitest run` (79 files / 1202 tests), client Vite build and server bundle all succeeded. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 | Four buses plus global mute (`M`, ignored while typing) with persistence | `client/src/ui/audio-controls.ts` calls `setVolume`/`toggleMute` on the shared engine; `bindAudioMuteShortcut` filters modifiers, repeat, inputs, textareas, selects and contenteditable. Unit tests cover shortcut suppression and volume clamping; persistence remains in the existing mixer, exercised by the full suite. | pass |
| FR-7 | Compact pixel-styled control in Lobby and HUD, synchronized, reusable for RM-17 | `client/src/ui/audio-controls.ts` exposes `AudioControlTarget` + `AudioControls`; `client/index.html` mounts both pixel-panel controls with all 22 IDs; `client/src/main.ts` mounts both on one engine. Tests assert Lobby ↔ HUD sync and initial render. | pass |
| NFR-5 | Accessibility, sentence case, `#151327`/`#FFB347` pixel styling, focus, ARIA | `client/src/styles/audio.css` uses tokens only (no raw hex, no new art URLs, no rounded pills), `.audio-control` opts back into `pointer-events: auto` inside the HUD, and keeps `z-index: 1` below overlays (2) and dev console (3). Buttons carry `aria-pressed`, toggles `aria-expanded`/`aria-controls`, sliders `aria-valuenow`/`aria-valuetext`; labels are sentence-case. Unit tests assert ARIA state and Escape focus return. | pass |
| AC-1 | Volume/mute changes update buses, persist, restore, and `M` is ignored while typing | Controller writes 0..1 volumes through `setVolume` and toggles via `toggleMute` (existing mixer persists to `emberfall.audio.v1`); tests cover clamping, mute state and all suppression cases. | pass |
| AC-7 | Both screens show the control; keyboard, focus, ARIA and two-way sync | Markup and CSS tests assert both mounts and their IDs; controller tests assert popover open/close via toggle, Escape and outside click, ARIA updates, and that a Lobby slider change immediately updates the HUD instance. | pass |

## Evidence paths

- `client/src/ui/audio-controls.ts` — reusable controller, pure shortcut helpers.
- `client/src/styles/audio.css` — token-only pixel styling for both mounts.
- `client/index.html` — Lobby and HUD markup, stylesheet link.
- `client/src/main.ts` — both mounts and the single global `M` binding.
- `tests/unit/client-audio-ui.test.ts` — mock-DOM controller, shortcut, markup and CSS tests.
- Commit `234a9edff974d997db8b5ab29f6748832bfafa6e` — all phase code and tests.

## Deviations

None. All changes stay within the phase Touches plus this evidence file.

## Notes

- One intermediate `bun run verify` run failed on `tests/integration/revive.test.ts` ("ignores a down report that was already in flight when the grant landed", expected hp 50 / got 100). That test passed on the first verify run, passed when run alone, and the final full `bun run verify` passed cleanly; it is an unrelated timing flake, not touched by this phase.
- `AudioControlPanel.hidden` is typed `boolean | string` because the DOM lib types `HTMLElement.hidden` that way; the controller only ever writes booleans.
- A small `.hud-overlay--ended { z-index: 2 }` rule was added in `audio.css` so the new `z-index: 1` control stays beneath the end-of-run modal as well as the existing dawn/victory and dev-console layers.
- `bun fmt` reformatted the new `index.html` markup only; no generated artifacts were committed.


## Primary verification

- **Date:** 2026-12-06T03:05:40+11:00
- **Command:** `bun run verify`
- **Exit code:** 0
- **Result:** verified (`bun check -b` 0 errors across 183 files, `oxlint` 0 warnings/0 errors, `bun fmt --check` all 209 files formatted, `vitest run` 79 files / 1202 tests passed, client Vite 922 modules & server Bun builds succeeded)
- **Deviation review:** None (zero deviations).
- **Squashed checkpoint:** `231529a`
