# Emberfall HTML/CSS Style Guide

> Based on the Google HTML/CSS Style Guide, adapted to the DOM menus and HUD chrome.
> `bun fmt` is the formatting authority; this guide covers structure and conventions.

## 1. General

- 2-space indent, lowercase code, UTF-8, `<!doctype html>`, no trailing whitespace.
- **No CSS frameworks** (no Tailwind, no Bootstrap). Plain CSS with custom properties.
- Keep structure (HTML), presentation (CSS), and behavior (TS) in separate files.

## 2. HTML

- Semantic elements: `<button>` for actions, `<a>` for navigation, `<label>` for inputs.
- Double quotes for attributes.
- Omit `type` on `<script>` and `<link>`.
- `alt` text for images; `aria-label` for icon-only controls.
- **No inline styles.** Dynamic values go through classes or CSS custom properties.
- The canvas uses `image-rendering: pixelated; touch-action: none; user-select: none;`.
- Menus are real DOM, keyboard-navigable, and hidden with the `hidden` attribute or a state class — never `display: none` on focusable content without moving focus first.
- Every interactive element has a visible `:focus-visible` state.

## 3. CSS

- **Class selectors only** for styling. No ID selectors.
- Kebab-case, block-prefixed names: `.lobby`, `.lobby-code`, `.lobby-code--error`. At most two levels of nesting.
- **Tokens via custom properties:** `--color-firelight`, `--space-2`, `--text-lg`, `--ui-scale`. Never raw hex in a component.
- **8 px spacing grid.** `px` units for pixel-perfect UI; no `em` for layout.
- No `!important`. No `outline: none` without a `:focus-visible` replacement.
- Respect `prefers-reduced-motion`: disable non-essential transitions, shakes, and parallax.
- Dark theme only; colors come from the palette tokens.
- Buttons: `cursor: pointer`, a disabled state, and a minimum 32×32 px hit area (44×44 preferred).
- Pixel font: `-webkit-font-smoothing: none; font-smooth: never;` and integer `font-size`.
- No text shadows except a 1 px dark outline where contrast requires it.
- No animation that flashes above 3 Hz.

## 4. Layout

- The playfield is a fixed **1280×720** canvas, scaled to fit with integer factors.
- Menus overlay the canvas in a centered panel; main screens do not scroll at 1280×720.
- Use flex/grid. Absolute positioning is for overlays and world-anchored pings only.
- UI scale is applied with a root custom property or class. **Avoid `zoom`** (inconsistent across browsers).

## 5. Accessibility

- Focus is always visible, and keyboard order matches visual order.
- Body text meets 4.5:1 contrast; muted text is for secondary labels only.
- State is never color-only — add an icon, text, or shape.
- `prefers-reduced-motion` is respected.
- Buttons have accessible names; icon-only buttons use `aria-label`.
- Modals trap focus and restore it on close.

## 6. Naming

| Kind | Pattern | Example |
|---|---|---|
| Block | `.block` | `.lobby`, `.dawn`, `.settings` |
| Element | `.block-element` | `.lobby-code`, `.dawn-card` |
| Modifier | `.block-element--modifier` | `.lobby-code--error`, `.dawn-card--picked` |
| State | `.is-state` | `.is-hidden`, `.is-disabled`, `.is-afk` |

No camelCase, no underscores, no IDs for styling.

## 7. Files

- One stylesheet per screen or component area: `lobby.css`, `dawn.css`, `hud.css`.
- Shared foundations: `tokens.css` and `base.css`.
- Import order: tokens → base → layout → components → screens.
- No CSS-in-JS.

## 8. Formatting

- 2-space indent, one declaration per line, semicolons, a space after the colon, a space before `{`.
- Group declarations logically: layout → box → typography → color → motion.
- `bun fmt` is the authority; do not hand-align.
