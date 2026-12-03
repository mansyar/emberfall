# Phase 4 verification — Client Presentation and Summary

Track: `20261203-down-revive`
Phase: 4 — Client Presentation and Summary
Branch: `feat/20261203-down-revive`
Phase base: `daa49a314170e7dfddf8d6baa235846d5ee2787d`

## Commands

| # | Command | Exit | Notes |
|---|---|---|---|
| 1 | `bun run test -- tests/unit/client-revive-ui.test.ts tests/unit/client-ui-art.test.ts` | 0 | 2 files, 25 tests |
| 2 | `bun run verify` | 0 | final full pass (typecheck, lint, fmt check, 65 test files / 857 tests, client + server build) |

Earlier `bun run verify` attempts failed only on `bun fmt --check` in
`client/src/game/game.ts`, `client/src/main.ts`, and `client/src/ui/hud.ts`
while the new code was being stabilised; the final run reports
`All 167 files are formatted.` No integration or Docker E2E were run (Phase 5 owns them).

## Acceptance criteria

| AC | Result | Evidence |
|---|---|---|
| AC-9 — end-of-run summary shows the local revive count | Pass | `formatSummary` renders `Nights N · Kills K · Revives R`; `VictoryOverlay` re-renders on `revives`; `applyPhase` passes `localPlayer.revives`; `#ended-summary` shows `Revives R` on defeat. Tested in `client-revive-ui.test.ts` (`formatSummary`) and `client-ui-art.test.ts` (markup id). |
| AC-11 — art-on wisp is a tinted sprite with glow, art-off uses shapes, reduced motion suppresses pulses | Pass | `PlayerVisual.setReviveState` is Graphics-only and tints the body only when a sprite exists (`wispBodyStyle`); the 20 px glow pulses 0.9–1.1 only when `reducedMotion` is false; the Help marker pulses only when motion is allowed. Helpers tested in `client-revive-ui.test.ts`. |
| FR-9 — revive count in the run summary | Pass | See AC-9. |
| FR-11 — wisp/ring/prompt work with existing art and `?art=off`, reduced motion respected | Pass | All new visuals are `Graphics`/`Text` on the existing player container and effect layer; no new textures, art URLs, or manifest entries. `hud.css` reduced-motion block disables prompt/toast transitions and the toast animation. |
| NFR-5 — state is never conveyed by color alone | Pass | Downed overlay carries title, instructional text, and a text timer (`Bleedout 12.4s` / `Waiting for dawn`); the prompt and toast are text; the toast has `role="status"`. |
| FR-8 client half — Help ping | Pass | `onHelpPing` anchors `createHelpPingMarker` at the world `x,y`, TTL `REVIVE.pingTtlMs`, replaced on each new ping, fades via `setProgress`. |
| FR-6 client half — spectate copy | Pass | `formatDownedState` returns the `Spectating` title with `Waiting for dawn` when `bleedoutMs` is 0. |

## Coverage of the brief's behaviour

- Net: `ConnectionHandlers` gains `onRevived`, `onReviveBurst`, `onHelpPing`;
  `sendRevive(targetId)` and `sendHelpPing()` send `{ type: 'revive', targetId }`
  and `{ type: 'helpPing' }`; the three server messages dispatch instead of no-op.
- `main.ts`: revive/burst/ping handlers show toasts and drive `Game`; snapshot
  refresh sets `setDownedState` and `setRevivePrompt` from `game.getReviveState()`;
  `applyPhase` threads `revives` into `VictoryOverlay` and `setEnded`;
  `handleWelcome` clears the new panels; `Game` callbacks include
  `sendRevive`/`sendHelpPing`.
- `game.ts`: presentation-only additions (`getReviveState`, `getPlayerName`,
  `showReviveBurst`, `showHelpPing`, per-avatar `setReviveState`, burst pruning,
  help-ping TTL). Movement, bleedout, and channel math are untouched.
- HUD: pure `formatBleedout`, `formatDownedState`, `formatRevivePrompt`,
  `formatSummary`; `setDownedState`, `setRevivePrompt`, `setToast` (single
  pending timer), and `setEnded(..., revives)`.
- Markup/styles: downed title/text/timer/meter, `#hud-prompt` with meter,
  `#hud-toast role="status"`, `#ended-summary`; `.hud-prompt`, `.hud-toast`,
  `.hud-overlay-timer` styles plus a reduced-motion block.
- Render: `PlayerVisual.setReviveState` (wisp tint/alpha/glow, bleedout arc,
  revive bar, burst ring) and `render/markers.ts` (`Help!` ring + text).

## Files changed

- `client/src/net/connection.ts`
- `client/src/ui/hud.ts`
- `client/src/ui/victory.ts`
- `client/src/render/playfield.ts`
- `client/src/render/markers.ts` (new)
- `client/src/game/game.ts` (presentation only)
- `client/src/styles/hud.css`
- `client/src/main.ts`
- `client/index.html`
- `tests/unit/client-ui-art.test.ts`
- `tests/unit/client-revive-ui.test.ts` (new)

## Commits

- `0167476` feat(client): render wisp, bleedout ring, and revive burst
- `43d5280` feat(client): wire revive events into the HUD and run summary
- `06ef099` test(client): cover revive HUD copy, helpers, and markup

## Deviations

- `COLOR_COOL_HIGHLIGHT` from the brief does not exist; used
  `COLOR_COLD_HIGHLIGHT` (`#8e86a8`) from `client/src/game/constants.ts`.
- `wispBodyStyle(artOn)`: art-on returns `{ alpha: 0.55, tint: '#8e86a8' }`;
  art-off keeps the shape's seat color (`#ffffff`) and marks the wisp by alpha
  only. This keeps `?art=off` shapes readable while still signalling downed.
- `showHelpPing(_playerId, x, y)` ignores `playerId`: the marker is placed from
  the server's world coordinates and the id adds no client-side presentation.
- Help marker label uses `COLOR_TEXT` for contrast; the ring uses
  `COLOR_COLD_HIGHLIGHT`.
- Inline formatter shapes were extracted to exported view types
  (`DownedView`, `RevivePromptView`, `RunSummary`) and the toast timer callback
  was named `clear`, to keep lines formatter-stable. Runtime behaviour is
  unchanged.

## Notes

- `bun run verify` covers typecheck, lint, format check, unit tests, and build;
  no E2E was run per the brief.
- No server/shared/content/`debug.ts` changes; `getDebugState` unchanged.
- `plan.md`, `spec.md`, and metadata were not touched.

## Primary verification

| Check | Command | Result |
|---|---|---|
| Working tree | `git status --porcelain` | Only `.conductor/` and this evidence file. |
| Files changed | `git diff --name-only daa49a3..HEAD` | 11 files, all inside Touches; `game.ts` was authorized in the plan before the phase. |
| Gate | `bun run verify` | Exit 0: 167 files formatted, 65 test files / 857 tests, client and server builds. |
| Review | Read of the net, `main.ts`, `game.ts`, render, HUD, CSS, and test diffs | All three server events dispatch; senders exist; wisp/ring/bar/burst are Graphics-only; the Help marker is world-anchored with a TTL; summary revives flow through `applyPhase`; reduced motion disables pulses and CSS motion. |
| AC-9 | `client-revive-ui.test.ts` `formatSummary`, `client-ui-art.test.ts` markup | Pass. Defeat uses `setEnded(..., revives)` and victory uses `formatSummary` + the re-render signature. |
| AC-11 | `client-revive-ui.test.ts` helpers, `hud.css` reduced-motion rule | Pass. `wispBodyStyle` keeps art-off shapes readable; no new art URLs. |

Accepted deviations: `COLOR_COLD_HIGHLIGHT` replaces the brief's non-existent `COLOR_COOL_HIGHLIGHT`; art-off marks the wisp by alpha (the shape keeps its seat color); `showHelpPing` ignores the id and uses the server position; the marker label uses `COLOR_TEXT` for contrast; formatter view types were extracted for `bun fmt` stability.
