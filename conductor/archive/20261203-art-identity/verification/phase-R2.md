# Phase R2 Verification — Round-2 Review Fixes

- **Track:** 20261203-art-identity
- **Phase:** R2 — Round-2 Review Fixes
- **Date:** 2026-12-03
- **Branch:** `feat/20261203-art-identity`
- **Base:** `9858e6a`
- **Result:** verified

## Findings addressed

| ID | Fix | Evidence |
| --- | --- | --- |
| N1 | `Game.start` re-checks `this.destroyed` after `loadUiFont`, after `app.init`, and after `startArt`; a locally created `Application` is destroyed if the game closed mid-start. | `client/src/game/game.ts`; typecheck |
| N2 | `setRoster` stores the first roster in `pendingRoster` and defers `PlayerVisual` creation until `start` has loaded the UI font and created the app; `start` then applies the stored roster. | `client/src/game/game.ts` (`setRoster`, `applyRoster`, `start`) |
| N3 | F7 evidence now states teardown is proven by typecheck and inspection, not by Playwright context disposal. | `verification/phase-R1.md` |

## Commands

| Command | Result |
| --- | --- |
| `bun run check -b` | exit 0, 140 files |
| `bun run verify` | exit 0, 140 files typechecked, 162 formatted, 62 files / 763 tests, client + server builds |
| `bun run test:integration` | exit 0, 10 files / 86 tests |

## Primary verification

- Start guards are ordered so every await that can outlive `destroy()` is followed
  by a `destroyed` check; the app created in that window is destroyed with
  `removeView` and children before returning.
- `setRoster` no longer creates text before the font resolves. The first roster is
  applied synchronously after `this.app = app`, so name tags are measured against
  Kenpixel and avatar colors come from the same pinned seat registry as the HUD.
- No protocol, server, content, or authority change.
- Container E2E was not rerun for this delta; the change is client lifecycle only
  and the full suite plus build is green. Round-3 review may ask for a container run.
