# Phase 5 Evidence — UI Shell

**Track:** Art Identity (`20261203-art-identity`)
**Phase:** 5 — UI Shell
**Branch:** `feat/20261203-art-identity`
**Base:** `33609ba` (phase start)
**Goal:** Every screen outside the playfield shares the CC0 pixel identity and
stays accessible: pixel font, 9-slice panels, warm borders, inset inputs,
pressed buttons, styled HUD, dawn cards, victory/defeat, and the dev console.
No layout measurements change, no gameplay or protocol behavior changes, no
UI-scale setting, no new features.

## Commits

| Task | Commit | Subject |
|---|---|---|
| P5.T1 (font, tokens, chrome) | `b3d8502` | feat(ui): add pixel font, 9-slice tokens, and font loader |
| P5.T2–T5 (screens) | `54467cf` | feat(ui): dress lobby, HUD, dawn, victory, and dev console |
| P5.T6 (tests) | `0b73961` | test(ui): prove pixel shell styles, art references, and font loader |

The markup class hooks (`pixel-panel`, `pixel-inset`, `pixel-backing`) landed
with the first commit alongside `fonts.css`, `tokens.css`, `base.css`, and the
font helper so every later commit builds; the screen stylesheets that consume
them followed in the second.

## Files Changed

- `client/src/styles/fonts.css` (new) — `@font-face` for `Kenpixel`,
  `/art/fonts/kenpixel.ttf`, `format('truetype')`, `font-display: swap`.
- `client/index.html` — links `fonts.css` first; adds the pixel chrome classes
  to the lobby form/inputs/buttons, HUD blocks, dawn/victory/disconnect panels,
  and the dev console. IDs, labels, tab order, and button text are untouched.
- `client/src/styles/tokens.css` — `--font-ui: 'Kenpixel', ui-monospace,
  monospace`; size tokens unchanged; `--panel-slice`, `--panel-border-width`,
  the four `/art/ui/*` image tokens, warm/cool border tokens, panel fill, the
  white-slice tint, and the two landing glow colors.
- `client/src/styles/base.css` — `.pixel-panel` / `.pixel-backing` 9-slice
  chrome, grey/pressed/cool/compact variants, `.pixel-inset` for inputs,
  pressed/hover/disabled buttons, and reduced-motion coverage for the meter.
- `client/src/styles/lobby.css` — vignette + bottom ember glow, layered title
  shadow, panel/input/button chrome; no grid, width, or padding change.
- `client/src/styles/hud.css` — backing panels for fire, night/timer, HP, ammo,
  embers, roster, room, hint, ping, and status (`:empty` stays hidden); room
  code and labels gain 1 px dark outlines; roster dots and downed styling
  unchanged.
- `client/src/styles/dawn.css` — dawn/victory panels join the same family;
  card hover stays amber; the picked card keeps full opacity, swaps to the
  pressed slice, and appends a `✓` to its name.
- `client/src/styles/dev.css` — pixel font, panel chrome, inset log surface,
  inset input; command behavior and key bindings untouched.
- `client/src/ui/font.ts` (new) — `loadUiFont(fonts?)` loads `12px Kenpixel`,
  awaits `fonts.ready`, resolves when `document.fonts` is absent, and logs a
  failed face instead of rejecting.
- `client/src/main.ts` — `handleWelcome` awaits `loadUiFont()` before `new
  Game(...)`, so Pixi name tags are measured with the pixel face.
- `client/src/render/playfield.ts` — player name-tag `Text` style uses
  `fontFamily: 'Kenpixel'` (the only canvas label).
- `client/src/ui/dawn.ts` — cards carry the panel classes and a `data-card-id`;
  `pick()` marks the chosen card `dawn-card--picked`. Pick, Ready, timer,
  focus trap, and focus restore behavior are unchanged.
- `tests/unit/client-ui-art.test.ts` (new) — 9 tests.

## Verification

Command (exact):

```powershell
bun run verify
```

Result: **exit 0**.

- `bun check -b --no-script`: no type errors in 136 files.
- `bun lint` (oxlint): passed.
- `bun fmt --check`: all 158 files formatted.
- `vitest run`: 59 test files, **746 tests passed** (9 new in
  `client-ui-art.test.ts`).
- `vite build`: 902 client modules transformed, client CSS 12.54 kB
  (2.97 kB gzip); `bun build` server: 120 modules, 162.15 kB.

Command (exact):

```powershell
bun run test:integration
```

Result: **exit 0** — 10 test files, **86 tests passed**.

No Docker, Playwright, browser, or screenshot capture was run in this lane.
The lobby/HUD/dawn/victory screenshots remain owned by the primary agent.

## Selector and layout table

| Area | Selector(s) touched | Why the layout does not move |
|---|---|---|
| Lobby shell | `.lobby`, `.lobby-panel`, `.lobby-title` | Same flex centering, `min-height`, `padding`, `max-width: 360px`; only `background`, `border` (1→2 px inside a border-box), and text shadow change. |
| Lobby controls | `.lobby-input`, `.button` (pixel classes) | Same `min-height: 32px`, `padding`, `gap`; the inset slice is the 2 px border already in the box. |
| HUD | `.hud-roster`, `.hud-room`, `.hud-fire`, `.hud-self`, `.hud-hint`, `.hud-ping`, `.hud-status` | Backings are `::before` layers inset by `8 px`, so absolute anchors, widths, and text metrics are untouched; no new padding. |
| HUD bars | `.hud-meter`, `.hud-meter-fill` | Unchanged 8 px bar; only the reduced-motion block now also zeroes its transition. |
| Overlays | `.hud-overlay-panel`, `.disconnect-panel`, `.dawn-panel`, `.victory-panel` | Same `min-width`/`width`/`max-width`/`padding`/`gap`; background and border moved onto `.pixel-panel` (2 px border, border-box). |
| Dawn | `.dawn-card`, `.dawn-card--picked`, `.dawn-card-name::after` | Same grid, `min-height: 132px`, `padding`, `gap`. The picked `✓` is inline in an existing text span; no row is added. |
| Dev console | `.dev-console`, `.dev-console-log`, `.dev-console-input` | Same fixed width, `max-height`, `padding`, `gap`, `min-height: 32px`; `maxlength="512"` and key handling untouched. |

## Deviations

- `client/src/render/playfield.ts` is outside `Touches`, but P5.T1 explicitly
  requires `fontFamily: 'Kenpixel'` on Pixi text. One style value changed; no
  geometry, anchor, or behavior.
- The committed White 9-slice (`ui/panel.png`, `panel_pressed.png`,
  `panel_grey.png`, `inset.png`) is an opaque white fill. Applied with `fill`
  as written it would paint white panels and drop firelight text below 4.5:1.
  The same `border-image: var(--panel-image) 12 fill / 12px stretch` is drawn
  on a behind-content `::before` layer and inverted by `--panel-tint`, keeping
  the 9-slice geometry and the dark palette while text keeps full contrast.
  Inputs are replaced elements, so their frame is the border itself
  (`border-image: var(--panel-inset-image) 8 / 2px stretch`).
- `.hud-status:empty` is `display: none` so the empty status line does not
  paint a backing panel before an error exists.

## Reduced motion, focus, and contrast

- `@media (prefers-reduced-motion: reduce)` disables the button and HUD meter
  transitions; no new animation was added (the landing glow is static).
- The global `:focus-visible` 2 px fire-mid outline with 2 px offset is kept on
  buttons, inputs, and cards; the dev-console input keeps its own outline.
- Disabled controls retain `opacity: 0.5`, the grey slice, and
  `cursor: not-allowed`; state is never color-only (picked cards add `✓`,
  downed roster rows keep the line-through).

## Art references proven

The test collects every `url('/art/...')` in the seven stylesheets and asserts
each path is listed in `client/public/art/manifest.json` and exists on disk:
`/art/fonts/kenpixel.ttf`, `/art/ui/panel.png`, `/art/ui/panel_pressed.png`,
`/art/ui/panel_grey.png`, `/art/ui/inset.png`. No asset was added or fetched.

## Primary verification

Independent re-run on the phase tree (`84b5974`):

| Check | Command | Result |
|---|---|---|
| Static + unit + build | `bun run verify` | exit 0 — 136 files typechecked, oxlint clean, 158 formatted, 59 test files / **746 tests**, client 902 modules, server 162.15 kB |
| Integration | `bun run test:integration` | exit 0 — 10 files / 86 tests |
| Browser shell capture | `.conductor/capture-ui.ts` | lobby, HUD, dawn, victory, defeat saved; zero page/console errors |
| Diff audit | `git diff --stat 33609ba..HEAD` | 14 files, +515/−60 — all inside Touches plus the declared `playfield.ts` font value |

Screenshots under `.conductor/media/20261203-art-identity/` (never committed):

- `ui-lobby.png` — pixel title, 9-slice lobby panel, inset inputs, framed
  Create/Join buttons. Vision QA: readable, no clipping, overlap, white boxes,
  or layout break; only normal pixel-edge aliasing and a focused Create button.
- `ui-hud.png` — fire 42/100 over the bright camp, HP/ammo/embers/kills,
  roster, room code, ping, and hint. Vision QA: readable at both bright firelight
  and dark edge, no critical overlap or clipping.
- `ui-dawn.png` — three private cards with stack/tag, timer, Ready. Vision QA:
  all content visible, no clipping; card description uses the muted token and
  remains legible (noted as a minor polish opportunity, not an accessibility
  failure).
- `ui-victory.png` — Dawn breaks, nights/kills, room seed, Copy seed, Restart.
  Vision QA: pass, no clipping or layout break.
- `ui-defeat.png` — The fire is out / The dark takes the camp.
  Vision QA: pass, high-contrast title, no clipping.

The visual pass confirms the 9-slice inversion keeps frames dark instead of
white, the warm primary button stays distinct from the secondary button, and
the pixel font reaches both DOM and Pixi name tags. No code change was needed
after the screenshots.

Note: the phase plan's original P5.T6.1 mentioned UI scale; the approved build
has no UI-scale setting, so the task was corrected to the shipped focus/panel/
reduced-motion hooks and the setting stays in RM-6.
