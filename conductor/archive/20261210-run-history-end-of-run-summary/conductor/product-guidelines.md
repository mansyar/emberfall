# Emberfall — Product Guidelines

> **Status:** Draft v1.0
> **Design Source:** [Game Design Document](../docs/GDD.md)

This document defines how Emberfall looks, sounds, speaks, and behaves across every screen. The GDD defines *what* the game is; this defines *how it presents itself*.

---

## 1. Voice & Tone

### The narrator is the campfire

The game speaks in a **gentle folklore narrator**: as if the campfire itself is telling the story of the night. Warm, unhurried, a little mythic. It addresses the team as **"you"** (plural) and a solo player as **"you"** (singular).

- **Short and rhythmic.** One or two sentences at a time. Concrete images: ember, frost, pine, stone, ash.
- **Warm, never grimdark.** Spooky silhouettes, not gore. The dark is dangerous, not cruel.
- **Hopeful.** A sunrise is always worth reaching. Failure is a quiet ending, not a scolding.
- **No irony, no slang, no fourth-wall breaks.** No memes, pop-culture references, or modern idioms.
- **No lore dumps.** The story lives in a line at the start and a line at dawn, not in cutscenes or dialogue trees.

### Where the voice appears

| Moment | Example |
|---|---|
| Run start | "The fire is small. The night is not." |
| Night cleared | "The dark pulls back. Dawn counts what you kept." |
| Downed | "Your light gutters. Someone is coming." |
| Fire low | "The fire leans on you now." |
| Victory (night 10) | "The sun finds you." |
| Defeat | "The fire dims. The dark leans close." |

During play the HUD stays **terse** — labels and numbers, no narration. The narrator speaks at transitions, not over combat.

### Boss introductions (one line, once)

- **The Warden:** "Something in armor remembers the road."
- **The Gaunt:** "The dark grows a shape, and the shape is hungry."

### Never

- "Game Over", "You died", "Try again!" — use the quiet ending and a plain **Run it back** button.
- Exclamation marks, except none. Let the art carry the emphasis.
- Sarcasm, memes, or references that will age.
- Scolding the player for losing, idling, or picking a "bad" card.

---

## 2. UX Principles

1. **One screen, no hidden information.** The whole arena fits 1280×720. Every threat, pickup, and teammate is visible (GDD §5.4).
2. **Readable chaos.** Four players and up to 40 enemies must stay legible. Readability beats spectacle every time.
3. **Input first, menus second.** The game is playable with keyboard + mouse and no mouse-heavy nesting. Menus are DOM, fast, and keyboard-navigable.
4. **Forgiving defaults.** Damage numbers off, screen shake adjustable, smart auto-pick, AFK protection, late-join catch-up. The casual player is protected by default.
5. **No dead ends.** Every error state names what happened and what to do next.
6. **The host facilitates, not gatekeeps.** The host creates the room, sets difficulty, and starts the run; if they leave, the next player takes over (D79).
7. **Immediate feedback.** Every hit flashes, every big hit stops for 40 ms, the fire pulses when it takes damage. The player should never wonder whether something worked.
8. **Protect the casual player.** Shared fire, catch-up cards, generous revives, Last Ember. Skill gap is a design input, not a failure.
9. **The fire is always legible.** HP, light radius, and stoke state are readable at a glance from anywhere on screen.
10. **Never hide a threat behind another.** Telegraphs render above sprites; outlines separate enemies from the floor.

---

## 3. Interaction Patterns

### Controls (all remappable, D28)

| Action | Input |
|---|---|
| Move | `WASD` / arrow keys |
| Aim | Mouse |
| Fire | Hold left mouse |
| Dash | `Space` |
| Interact / revive / stoke | Hold `E` |
| Ping wheel | Hold `Q`, flick a direction |
| Pause / menu | `Esc` |

**Hold vs. toggle:** stoke and revive are **holds** (release cancels). The ping wheel is **hold + flick** (release sends). Fire is hold-to-fire; there is no reload.

### Dawn

- 20 s maximum, with an **all-ready skip** (D74).
- Each player sees **their own three cards privately**; the team sees only the chosen tag (GDD §12.3).
- If a player does not choose, the game **smart auto-picks** the best tag-synergy card (D75).
- One card per player per dawn, unless a card grants extra choices.

### Ping wheel

Four pings: **Help**, **Here**, **Danger**, **Nice** (D76). Each has a distinct shape, color, and sound, and anchors to a world position for ~2 s. Cooldown 2 s. Pings are the only in-game communication; voice lives in Discord.

### AFK & disconnects

- Idle for 30 s → **AFK badge**, removed from enemy targeting, and does not block the dawn ready-check (D30).
- Any input clears AFK.
- Disconnect → 60 s rejoin window; rejoin restores seat, loadout, and embers, and respawns at the fire at 50% HP (D63).

### Pause

- **Solo:** `Esc` pauses the simulation.
- **Co-op:** `Esc` opens the menu but the run continues; there is no team pause (D72).

### Host

- The host creates the room, chooses the difficulty preset, and starts the run.
- If the host leaves, the **next player is promoted** automatically (D79). No run loss.

### Buttons & confirmations

- Sentence case, verb-first: **Create room**, **Join room**, **Copy code**, **Run it back**, **Leave run**.
- No generic **OK**; use the specific verb.
- Confirm only destructive actions: leaving a run, clearing stats. Starting a run needs no confirmation.
- Destructive buttons are visually secondary, never the default focus.

---

## 4. Accessibility (v1 floor)

These are **locked defaults**, not stretch goals (GDD §22):

- **Remappable keys** for every action.
- **UI scale** 1× / 1.5× / 2× (D77).
- **Screen-shake slider**, 0–100%, default on; 0 disables it.
- **Damage numbers off** by default; toggle in Settings.
- **Telegraphs use shape + motion + color**, never color alone.
- **High-contrast enemy outlines** toggle.
- **No audio-only cues** for critical events; every sound has a visual equivalent.
- **No flashing above 3 Hz.** The dawn flare is a warm pulse, not a strobe.
- **Ping/latency indicator** in the HUD.
- **AFK badge** visible to the whole team.
- **Identity is color + name**, never color alone.
- **Readability test:** at 1280×720 with four players, a new player can name every threat.

**Not in v1:** a dedicated colorblind palette (shape + motion covers the critical cases), screen-reader support for the action game (menus are DOM and keyboard-navigable), and full controller remapping.

---

## 5. Design System

### Palette

| Role | Hex |
|---|---|
| Night floor | `#0B0A14` |
| Deep shadow | `#151327` |
| Stone / structure | `#2A2740` |
| Mid tone | `#4A4560` |
| Muted text | `#8E86A8` |
| Firelight | `#FFE9B0` |
| Amber | `#FFB347` |
| Ember orange | `#E8622C` |
| Danger | `#E94560` |

Player colors: **teal** `#3DD6C4`, **rose** `#F26D85`, **violet** `#A98BFF`, **lime** `#B8E36E`.

### Pixel rules

- 16×16 base tiles, **2× nearest-neighbor** scaling, integer scale factors only.
- No smoothing, no sub-pixel positions for sprites, no rotated pixel art.
- Player sprites 12×12 with a 1 px outline; enemies 16×16 or larger with a 1 px dark outline.
- Ground shadows are flat ellipses at 25% opacity; no soft blur.

### UI

- **Font:** Kenney pixel font only. Sizes 8 / 16 / 24 / 32 px (pixel multiples).
- **Panels:** dark 9-slice (`#151327`) with a 1 px amber border (`#FFB347`).
- **Text:** firelight `#FFE9B0` on dark; muted `#8E86A8` for secondary text.
- **Spacing:** 8 px grid; 4 px for tight icon gaps.
- **Icons:** 16×16 or 24×24; no emoji, no anti-aliased glyphs.
- **Buttons:** dark fill, 1 px amber border, brighten on hover, visible keyboard focus ring.
- **Motion:** 120–200 ms transitions, pixel-snapped, no bouncy easing.
- **Density:** no more than three type sizes and one accent color per screen.

### Combat feedback

- Hit flash: white, ~60 ms.
- Hit-stop: 40 ms on big hits only, attacker's client only (D71).
- Particles: embers, dust, ice shards; capped per frame.
- Fire damage: screen-edge warm pulse + a crackle, never a full-screen flash.
- Boss weak point: amber core + slow pulse; unmistakable at a glance.

### Art sources

- **Kenney Tiny Dungeon** (CC0): heroes, Warden, props.
- **Tiny Creatures** (clintbellanger, CC0): all five enemies and the Gaunt.
- **Kenney Roguelike/RPG Pack** (CC0): environment, props, UI frames.
- No mixed art styles. When in doubt, pick the asset that matches the 16×16 grid.

---

## 6. Content Style & Terminology

### Canonical terms

| Use | Not |
|---|---|
| **campfire** (object, HUD, cards) | bonfire, hearth (except the card "Wider Hearth") |
| **fire** (shorthand for HP/light) | base, objective, core |
| **embers** (currency) | coins, gold, souls |
| **stoke** (hold `E` at the fire) | fuel, tend |
| **flare** (the dawn pulse) | nuke, clear, bomb |
| **wisp** (downed player) | ghost, corpse |
| **dawn** (upgrade phase) | shop, intermission |
| **night** (one wave) | round, level, stage |
| **Last Ember** (comeback buff) | clutch, last stand |
| **downed** | dead, incapacitated |
| **revive** | resurrect, rez |
| **run** (a full 10-night attempt) | game, session, match |
| **room** (the lobby) | server, lobby (in UI) |

### Names

- Enemies: **Swarmling**, **Shade**, **Spitter**, **Cinder**, **Brute**.
- Bosses: **the Warden**, **the Gaunt** (always with "the").
- Weapons: **Ember Pistol**, **Scattergun**, **Needle Bow**, **Flame Wand**, **Chain Spark**, **Dawn Bell**.
- Arenas: **The Campsite**, **Ruined Chapel**, **The Frozen Pond**.
- Upgrade tags: **Fire**, **Pierce**, **Support**, **Greed** (capitalized in UI).

### Copy rules

- Sentence case for buttons, labels, and headings. Proper nouns keep their capitals.
- Verb-first buttons ("Copy code", not "Code copy").
- Numbers with units and a space: **3 embers**, **20 HP**, **1.5 s**.
- Card effects are plain and exact: "+20% damage", "Revive 40% faster".
- Errors say **what happened + what to do**: "That code didn't match a room. Check the four letters and try again."
- Empty states are quiet, not cute: "No runs yet. The fire is waiting."
- No abbreviations in player-facing prose; **HP** is fine, **DPS** is not.
- No exclamation marks. No "Oops!" No "Uh oh."

---

## 7. Platform Conventions

- **Desktop browser**, 1280×720 minimum; PWA install supported (D100).
- **Keyboard + mouse only** in v1; gamepad is post-v1, but the input layer abstracts actions now.
- **Esc** always opens the menu. No pointer lock; aim follows the cursor inside the canvas.
- Right-click context menu is disabled on the canvas.
- Audio starts only after a user gesture (browser autoplay policy).
- **No cookies.** Settings and the player UUID live in `localStorage`.
- Tab hidden: solo pauses; co-op continues and AFK protection engages after 30 s.
- Fullscreen is optional; the canvas and UI scale independently.
- Browser zoom must not break the layout; UI scale is the in-game control.

---

## 8. Internationalization

- **English only in v1.**
- All player-facing strings live in **one module** (`client/src/strings/en.ts`) — no inline literals in components.
- No string concatenation; use templates with named placeholders.
- Avoid idioms that do not translate; the storybook voice should survive a literal translation.
- The string module is the seam for future locales; no i18n library in v1.

---

## 9. Legal, Privacy & Compliance

- **No analytics, no cookies, no tracking, no ads, no microtransactions.**
- Identity is a **local UUID + display name**; there are no accounts, passwords, or emails (D103).
- The server stores **completed-run records only** in SQLite: display name, night reached, duration, players, preset (D102, D104).
- **Clear my stats** deletes that UUID's records. No shadow copies.
- No PII beyond the display name the player chooses. Names are not unique.
- Server logs are transient connection logs only; **no persistent IP storage**.
- Voice chat is external (Discord); the game neither records nor transmits voice.
- Children can play safely: no accounts, no chat, no data collection, no purchases.
- All art and audio are **CC0**; a credits screen lists sources even though attribution is not required.

---

## 10. Open Questions & Assumptions

### Open

1. **Pointer lock vs. free cursor:** free cursor is the default; revisit only if mouse aim feels imprecise at the screen edge.
2. **Colorblind palette:** shape + motion covers v1; a dedicated palette is post-v1.
3. **Card flavor text:** none in v1; the narrator speaks at dawn instead. Revisit if cards feel flat.
4. **Credits screen:** a simple static list, linked from Settings.

### Assumptions

- The siblings use Discord (or similar) for voice; the game does not need voice chat.
- Display names are chosen freely and are not unique; the UUID is the identity.
- Connections are home broadband; 200 ms is the worst acceptable round trip.
- English is sufficient for the family; localization is a later concern.
- Mixed ages means the copy stays gentle and the difficulty presets carry the challenge, not the text.
