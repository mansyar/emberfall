# Emberfall — Game Design Document

> **Status:** Draft v1.1 — CI image pipeline specified (2026-12-02)
> **Working title:** Emberfall
> **Genre:** Online co-op top-down survival (PvE)
> **Players:** 1–4, online, drop-in/drop-out
> **Platform:** Desktop web browser (Tauri wrapper later)
> **Engine:** TypeScript + PixiJS (client) · Bun + WebSocket (server)
> **Art:** Kenney / CC0 pixel assets
> **Last updated:** 2026-12-09

---

## 0. How to read this document

Each section carries a status:

| Status | Meaning |
|---|---|
| **Locked** | Decided; changing it means changing the plan. |
| **Draft** | Written and playable in intent, still tunable. |
| **TODO** | Structure exists; content not designed yet. |

### 0.1 Decision Log

The log is authoritative. If a section body disagrees with the log, the log wins until the body is reconciled.

| # | Decision | Supersedes |
|---|---|---|
| D01 | Web-first; Tauri desktop wrapper later | — |
| D02 | Server-simulated world + client-owned avatars; 20 Hz snapshots | — |
| D03 | Client-reported player damage (trusted family co-op) | — |
| D04 | Follow camera over the 1280×720 design playfield: 48 px dead zone, zoom 1.75 (1.6–2.0), ~90 ms smoothing, arena clamp, reduced-motion snap, `?camera=fixed` fallback | Session-1 finding F2 (one-screen fixed view) |
| D05 | Private 4-letter room codes only; no accounts, no public matchmaking | — |
| D06 | Pure run-based v1; no gameplay persistence. SQLite is used only for run records (D102) | §9, §20.5 |
| D07 | Hybrid fire economy: timer + ember pickups | §6 |
| D08 | Stoking the fire charges a dawn flare: one server-owned shared charge, retained across nights, spent exactly once at dawn; a session bills `max(simulated, real)` elapsed time | §6 |
| D09 | Light radius shrinks ~5 px per night | §6 |
| D10 | Embers: auto-pickup (cap 3), auto-deposit within 40 px, 5 HP each | §6 |
| D11 | Selfish-with-spillover support cards (no free-rider tax) | §12 |
| D12 | Last Ember comeback + bleedout slows inside the light | §8 |
| D13 | Revive time scales down with player count: 1.5 / 1.25 / 1.0 s | §8 |
| D14 | Enemies ignore wisps; downed players can ping and emit a small light | §8 |
| D15 | Bleedout expiry → spectate → free revive at dawn | §8 |
| D16 | All players down → run ends, even if the fire is alive | §8 |
| D17 | Dawn is 20 s with a Ready vote to skip | §9 |
| D18 | Max 3 stacks per upgrade card; weapons are unique | §9 |
| D19 | Card offers filter owned/maxed and guarantee one matching tag | §9 |
| D20 | Late joiners get 1 catch-up card per 2 nights (cap 3) | §16 |
| D21 | Victory at night 10 ("Dawn of the Tenth"); endless continues on the same run | §14 |
| D22 | Difficulty presets at room creation: Ember / Blaze / Inferno | §14 |
| D23 | Three arenas, one picked by the room creator at room creation (amended 2026-12-09; was random per run) | §13 |
| D24 | Six weapons; five enemies + two bosses | §10, §11 |
| D25 | No enemy status effects on players in v1 | §7 |
| D26 | Friendly fire permanently off | §7 |
| D27 | Damage numbers off by default; screen-shake slider | §22 |
| D28 | Key remapping ships in v1 | §22 |
| D29 | Ping wheel in v1: Help / Here / Danger / Nice | §17 |
| D30 | Auto-AFK after 30 s; AFK players leave the target pool | §16 |
| D31 | Run seed shown on the summary and copyable | §17 |
| D32 | Night 1 is the tutorial; one-time contextual hints | §17 |
| D33 | Players identified by four colors + short name tags | §17 |
| D34 | Solo is pure scaling; no AI companion | §16 |
| D35 | Warden at night 5; Gaunt at night 7 | §15 |
| D36 | Difficulty is driven by **pressure** (spawn rate vs clear rate + 40 concurrent cap), not a total HP budget | §14 |
| D37 | TTK anchor: a Shade takes ~3 base-pistol hits at N1 and ~8 at N10 | §10, §14 |
| D38 | Stat stacking is **additive within a stat**, multiplicative across stats | §9, §12 |
| D39 | Player scaling at 4p: enemy HP ×2.5, spawn count ×1.75 | §14 |
| D40 | Embers use a **pity counter**: guaranteed every 5 kills; threshold drops to 3 while fire < 50% | §6 |
| D41 | A downed player drops carried embers at the wisp | §8 |
| D42 | A focused damage build reaches ~3.5× base DPS by N10 | §12 |
| D43 | Card offers are uniform among valid cards, plus the tag guarantee | §9 |
| D44 | Bosses threaten the fire with telegraphed attacks | §15 |
| D45 | Boss weak points are **timed windows**, not positional | §15 |
| D46 | Boss HP uses the same ×2.5 at 4p rule | §15 |
| D47 | At most 12 adds alive during a boss fight | §15 |
| D48 | Soft enrage: Warden at 120 s, Gaunt at 150 s | §15 |
| D49 | Boss reward: fire heal + embers + a guaranteed upgrade card | §15 |
| D50 | Warden art: Kenney full-plate knight + separate shield, 2× nearest-neighbor | §15, §18 |
| D51 | Gaunt art: Tiny Creatures dark gargoyle, 2–3× nearest-neighbor | §15, §18 |
| D52 | Bosses are scaled 16×16 CC0 sprites, not custom or DCSS tiles | §18 |
| D53 | Warden shield is a separate sprite; blocks front projectiles; shatters at 60% | §15 |
| D54 | Boss palette: cold shadow + amber weak point | §18 |
| D55 | Tone: cozy-dark and hopeful; Blaze targets ~50% 4-player win rate | §2, §14 |
| D56 | Asset sources: Kenney Tiny Dungeon + Tiny Creatures (both CC0); no DCSS tiles | §18, App. B |
| D57 | Player projectiles are **client-simulated**; damage is client-reported; the server does not simulate them | §16 |
| D58 | Enemy attacks are broadcast as hitboxes; each client checks its own avatar and reports HP | §16 |
| D59 | Snapshots are **compact binary**, quantized | §16 |
| D60 | 20 Hz server tick and snapshots; 60 fps client render | §16 |
| D61 | Fixed 100 ms interpolation; 250 ms extrapolation cap | §16 |
| D62 | Attack-start events are sent immediately with a server timestamp | §16 |
| D63 | Reconnect restores seat/loadout/embers and respawns at the fire at 50% HP | §16 |
| D64 | Server owns the upgrade loadout; both sides compute stats from the same modifiers | §16 |
| D65 | Palette locked: near-black indigo nights, amber fire, desaturated enemies, cool bright players | §18 |
| D66 | Player colors teal/rose/violet/lime; identification is color + name only (no shape icons) | §17.6, §18 |
| D67 | All five enemies and both bosses use Tiny Creatures sprites, recolored per type | §18 |
| D68 | Music: CC0 ambient night loop + Kenney jingles for dawn/victory | §19 |
| D69 | Dynamic mix: fire HP drives crackle/music intensity; enemy count raises the night pulse | §19 |
| D70 | UI: Kenney pixel font, dark 9-slice panels, amber borders, tag-colored card edges | §17, §18 |
| D71 | Juice: hit flash, 40 ms hit-stop on big hits, shake slider, particles, ground shadows | §18 |
| D72 | Solo rooms can pause the server simulation with Esc | §16.3, §17 |
| D73 | AFK players are ignored by enemy targeting and do not block dawn | §16.3 |
| D74 | Dawn auto-pick is smart: best tag-synergy card when time expires | §5.7, §17 |
| D75 | Dawn is 20 s max, with an all-ready skip | §5.7, §17 |
| D76 | Ping wheel has four intents: Help / Here / Danger / Nice | §17.3 |
| D77 | UI scale is adjustable: 1× / 1.5× / 2× | §17.8 |
| D78 | The room creator hosts; if they leave, the next player is promoted | §16.3 |
| D79 | Run It Back returns to the lobby with the same team and difficulty, new seed | §17.1 |
| D80 | Hints are per player and client-side; "Reset hints" in Settings | §17.5 |
| D81 | Deploy to the user's Coolify server: one Bun container, one replica, no DB | §20.4 |
| D82 | Third arena is The Frozen Pond; only the thin-ice patches are slippery | §13 |
| D83 | Obstacles block movement and projectiles; flow-field pathing + separation | §13 |
| D84 | Hazards damage enemies too, with a per-activation cap; bosses immune | §13 |
| D85 | 8 edge spawns, >220 px from players, 0.8 s puff, batches of 2–4 | §13 |
| D86 | Bosses use the same arena and enter from the least-occupied edge | §13 |
| D87 | Base move speed 150 px/s; 0.07 s acceleration | §5.2 |
| D88 | Dash 51 px (320 px/s × 0.16 s), 0.18 s i-frames, 1.4 s cooldown | §5.2 |
| D89 | Base light radius 160 px | §6 |
| D90 | Knockback 60 px over 0.15 s, then 0.5 s immunity | §5.2 |
| D91 | Hit-stop 40 ms on big hits, attacker-only | §5.2 |
| D92 | Contact damage ticks every 0.5 s per enemy | §5.2 |
| D93 | Warden weak point opens 4 s after each Ground Slam in phase 2 | §15.1 |
| D94 | Bosses target the fire only; they ignore players unless attacked | §15 |
| D95 | Boss bodies are solid with a soft push; players cannot stand inside | §15 |
| D96 | Gaunt fight length is 45–60 s | §15.2 |
| D97 | Boss telegraphs are shape + color (cone/line/circle/ring) + a distinct sound | §15.3 |
| D98 | Phase transitions stagger 1.0–1.2 s, expose the weak point, and raise speed | §15.3 |
| D99 | Boss HP re-derived from fight length: Warden ~4,000 at 4p, Gaunt ~7,500 at 4p; sim refines | §15 |
| D100 | Desktop delivery is web + PWA install; no Tauri in v1 | §20.4 |
| D101 | GitHub Actions runs typecheck + tests, then triggers the Coolify deploy webhook only on success | §20.4 |
| D102 | SQLite stores run history and per-player totals; gameplay stays pure run-based | §20.5 |
| D103 | Player identity is a UUID in localStorage plus a display name; no accounts | §20.5 |
| D104 | Deploys happen between sessions, not during play | §20.4 |
| D105 | CI builds the Docker image on every PR (no push) and runs it for `/health` + E2E; only `main` pushes GHCR tags and triggers Coolify | §20.4 |

### 0.2 Document map

| § | Section | Status |
|---|---|---|
| 1 | Overview & High Concept | Locked |
| 2 | Vision, Pillars & Anti-goals | Locked |
| 3 | Target Audience & Platform | Locked |
| 4 | Core Loop | Locked |
| 5 | Controls & Player Mechanics | Locked |
| 6 | Campfire, Light, Embers & Stoking | Locked |
| 7 | Combat | Locked |
| 8 | Down / Revive | Locked |
| 9 | Progression & Upgrades | Locked |
| 10 | Enemies | Draft |
| 11 | Weapons | Draft |
| 12 | Upgrade Pool | Draft |
| 13 | Arenas | Locked |
| 14 | Waves, Difficulty & Victory | Draft |
| 15 | Bosses | Locked |
| 16 | Multiplayer & Networking | Locked |
| 17 | UI / UX | Locked |
| 18 | Art Direction | Locked |
| 19 | Audio Direction | Locked |
| 20 | Technical Architecture | Locked |
| 21 | Content Pipeline & Extensibility | Locked |
| 22 | Accessibility | Locked |
| 23 | Testing & QA | Draft |
| 24 | Roadmap & Milestones | Locked |
| 25 | Risks | Draft |
| 26 | Open Questions | — |
| A | Appendix: Data Schemas | Draft |
| B | Appendix: Asset List | Draft |
| C | Appendix: Glossary | Draft |

---

## 1. Overview & High Concept

Emberfall is a one-screen, top-down co-op survival game. You and up to three siblings are the last keepers of a dying campfire. Each night, shadow creatures crawl out of the dark to smother the flame. Survive, spend the dawn choosing upgrades, and hold out one more night.

**One-line pitch:** *A campfire, four siblings, and an endless dark that wants the light out.*

**Elevator hook:** The campfire is both your health bar and your light. Stepping out of the light makes you deadlier but exposed — so every night becomes a negotiation between playing it safe and pushing into the dark together.

---

## 2. Vision, Pillars & Anti-goals

### 2.1 Vision

A run you can finish in 12–18 minutes, laugh through, lose together, and immediately want to replay. Built first for siblings in different cities: someone can join late, someone can be worse at aiming, and the night still works.

**Tone (D55):** cozy-dark and hopeful. Warm fire against cold dark; spooky silhouettes rather than gore; a sunrise worth reaching.

### 2.2 Design pillars

1. **The fire is the hero.** Every mechanic points back to protecting and using the light.
2. **Co-op or nothing.** Revives, shared light, and upgrade synergy make solo possible but company better.
3. **Readable chaos.** Four players and 40 enemies on one screen must stay legible.
4. **Twelve minutes to a story.** Short runs, fast restarts, one more night.
5. **Data over code.** Enemies, weapons, upgrades, waves, and arenas are content files, not engine changes.

### 2.3 Anti-goals

- Not competitive. No PvP, no leaderboards in v1.
- Not a loot grind. No inventory management, no rarity spam.
- Not a campaign. No dialogue trees, cutscenes, or authored narrative levels.
- Not twitch-hard. Difficulty comes from coordination and positioning, not frame-perfect execution.
- Not mobile. Desktop keyboard + mouse only for now.

---

## 3. Target Audience & Platform

| Item | Decision |
|---|---|
| Audience | 1–4 siblings/friends, mixed ages and skill, casual-to-mid, short evening sessions |
| Session length | 12–18 minutes per run; 30–60 minute evenings |
| Platform | Desktop browser (Chrome/Edge/Firefox; Safari best-effort), 1280×720+ |
| Input | Keyboard + mouse (gamepad: post-v1) |
| Distribution | Private URL + 4-letter room code |
| Packaging | Web + PWA install; native wrapper post-v1 (D100) |
| Online | Default. Local same-screen not required. |

**Why web:** zero installs, one URL for everyone, hot-reload iteration, and automated multi-browser testing. PWA install covers the desktop feel in v1; a native wrapper can come later without a gameplay rewrite (D100).

---

## 4. Core Loop

```
        ┌─────────────────────────────────────────────┐
        │                                             │
        ▼                                             │
   ┌─────────┐      ┌──────────┐      ┌──────────┐    │
   │  NIGHT  │ ───► │   DAWN   │ ───► │  NIGHT   │ ───┘
   │ survive │      │ upgrade  │      │  harder  │
   └─────────┘      └──────────┘      └──────────┘
        │
        ▼
   ┌─────────┐
   │  FIRE   │  run ends → summary → restart
   │  DIES   │
   └─────────┘
```

- **Night (45–80 s):** waves of enemies attack. Players fight, reposition, collect embers, revive.
- **Dawn (20 s + Ready vote):** fire flares, each player picks 1 of 3 upgrades, fire heals +15.
- **Repeat** until the fire dies, the team wipes, or the team survives night 10.
- **Victory — Dawn of the Tenth:** surviving night 10 ends the run in a sunrise. An optional "keep going" continues into endless escalation.
- **Summary:** nights, kills, revives, damage, seed, "next run."

**Run length target:** 12–18 minutes (roughly 8–12 nights).

---

## 5. Controls & Player Mechanics

### 5.1 Controls

| Action | Input |
|---|---|
| Move | `WASD` / arrow keys |
| Aim | Mouse |
| Fire | Hold left mouse |
| Dash | `Space` |
| Interact / revive / stoke | Hold `E` — revive a downed ally in range first; otherwise hold at the fire to stoke |
| Ping wheel | `Q` — Help ping while downed (wheel later) |
| Reload | Automatic |
| Pause / menu | `Esc` |

All keys remappable (D28).

### 5.2 Player stats (draft)

| Stat | Value |
|---|---|
| Radius | 6 px (12×12 sprite) |
| Move speed | 150 px/s |
| Acceleration | 0.07 s to full speed; 0.1 s to stop |
| Dash speed / duration | 320 px/s for 0.16 s (51 px) |
| Dash i-frames | 0.18 s |
| Dash cooldown | 1.4 s |
| Max HP | 100 |
| Invulnerability after hit | 0.5 s |
| Knockback | 60 px over 0.15 s; 0.5 s immunity after |
| Hit-stop | 40 ms on big hits, attacker-only |
| Contact damage tick | 0.5 s per enemy |
| Revive channel | 1.5 / 1.25 / 1.0 s (2 / 3 / 4 players) |
| Revive range | 24 px |
| Respawn (revived) HP | 50% |

### 5.3 Movement feel

- 0.07 s acceleration to full speed; 0.1 s to stop. Slight friction, not instant.
- Dash grants 0.18 s of i-frames; the dash itself lasts 0.16 s.
- Knockback: 60 px over 0.15 s, then 0.5 s of knockback immunity so groups can't chain-lock a player.
- Hit-stop: 40 ms on big hits only, applied to the attacker's client (D71).
- Players never collide with each other; they do collide with walls/pillars.
- Player damage is client-reported (D03); the server never decides a player got hit. This keeps dash-through-bullets feeling correct.

### 5.4 Camera

Follow camera over the fixed 1280×720 design space (D04; this supersedes the earlier fixed-view decision, session 1 finding F2). The camera tracks the local avatar inside a 48 px dead zone: the avatar moves freely within ±48 px of the view centre and the view only scrolls once it leaves that box. Default zoom is 1.75, with 1.6–2.0 as the supported range. Motion is exponentially smoothed over ~90 ms (frame steps clamped at 64 ms) and the view is clamped to the arena bounds, so it never shows past the campsite. With reduced motion requested the camera snaps instead of smoothing. `?camera=fixed` restores the shipped one-screen 1280×720 view at zoom 1 for presentation only; gameplay and netcode are identical. The follow view keeps four players legible while letting the arena extend past one screen.

---

## 6. Campfire, Light, Embers & Stoking

The campfire sits at arena center. It is the run's shared health bar, its light source, and its emotional center.

| Property | Value (Blaze baseline) |
|---|---|
| Campfire max HP | 100 |
| Base light radius | 160 px |
| Light shrink per night | 5 px (Inferno: 8 px) |
| Light radius per Ember upgrade | +18 px |
| Campfire heals at dawn | +15 HP |
| Ember pickup cap | 3 |
| Ember deposit range | 40 px |
| Ember heal | +5 HP each |
| Stoke channel | Hold `E` near fire; cannot fire while stoking |

### 6.1 Fire damage sources

Only three enemies can hurt the fire. This prevents 40 swarmlings from deleting it instantly.

| Enemy | Fire damage |
|---|---|
| Shade | 5 |
| Cinder | 20 |
| Brute | 15 |
| Swarmling | 0 (ignores fire) |
| Spitter | 0 (ignores fire) |

### 6.2 Embers

- **Pity counter (D40):** every 5 kills guarantees an ember; while fire HP is below 50%, the threshold drops to 3. Swarmlings count as half a kill.
- Walking over an ember picks it up (no button). Cap 3.
- Walking within 40 px of the fire auto-deposits all carried embers for +5 HP each.
- Embers are the only mid-night fire healing. Low fire becomes a decision: *do we send someone out to feed it, or hold the line?*

### 6.3 Stoking & the dawn flare

- Holding `E` at the fire channels a **flare charge** (0–100 over ~3 s). Taking damage interrupts the channel; the charge earned so far is retained. Revive always wins `E`.
- The charge is shared by the room, owned by the server, and persists across nights. It is spent exactly once at dawn; an open channel bills `max(simulated, real)` elapsed time (D08), so concurrent stokers cannot stack charge.
- The client gates stoking at `STOKE.rangePx` (40 px). The server accepts up to `STOKE.rangePx + STOKE.rangeTolerancePx` (48 px) as a latency allowance: a position report that lands a few pixels late should not be refused.
- At dawn the fire always pulses and removes every leftover enemy, whatever the tier (no hunting phase). Only enemies inside the tier's kinds pay out; above-tier leftovers are removed for free.

| Flare charge | Kinds cleared and paid |
|---|---|
| 0 | Pays nothing by tier; dawn still removes every leftover. |
| 1–33 | Swarmling, Spitter |
| 34–66 | The above plus Shade, Cinder |
| 67–100 | The above plus Brute |

- Every in-tier clear pays exactly one ember — `STOKE.emberHealPerCleared` (5 HP) — to the fire, clamped to its maximum, credited to the last stoker (or the first roster player). The clear also advances that player's pity counter by one kill, so a later ordinary kill can drop; the flare never pays the pity drop again.
- This gives home defense a real job: someone stokes while others cover them.

### 6.4 Inside the light

- **+2 HP/s regeneration** after 3 s without taking damage.
- **+20% reload speed**, **+10% fire rate**.
- Enemies are silhouetted; projectiles easier to read.

### 6.5 Outside the light

- **+15% damage dealt.**
- No regeneration.
- **+10% damage taken.**
- Screen edges darken; the fire becomes a beacon to return to.

### 6.6 Design intent

The light is safety and the dark is power. A player who never leaves survives but contributes little; a player who never returns dies alone. The tension is cooperative: *"cover me, I'm going out."*

The shrinking light (D09) means upgrades fight an escalating baseline instead of making the arena permanently safe.

---

## 7. Combat

### 7.1 Model

- Projectile-based, twin-stick style. No melee in v1.
- Weapons auto-reload when the magazine empties.
- Enemy HP and deaths are server-arbitrated; player damage is client-reported (D03).
- Hit feedback: white flash, knockback, impact particles. Damage numbers off by default (D27).

### 7.2 Damage & defense

| Concept | Rule |
|---|---|
| Player damage | Reduced by armor upgrades (flat + %) |
| Enemy damage to player | Contact or projectile; 0.5 s i-frames |
| Enemy damage to campfire | Only Shade/Cinder/Brute (§6.1) |
| Friendly fire | **Permanently off** (D26) |
| Enemy status effects on players | **None in v1** (D25) |
| Piercing | Projectiles pass through N enemies |
| Burn | Player-applied DoT (`fire` tag) |
| Slow | Player-applied control (`support`/control) |

### 7.3 Telegraphed attacks

Every enemy attack has a wind-up ≥ 0.25 s and a distinct shape tell. Telegraphs are shape-coded, not color-only (accessibility). **Enemy projectiles are always red-violet diamonds; player projectiles never are.**

### 7.4 Readability rules

- Enemy cap: 40 alive; excess waves queue.
- Off-light enemies get a subtle outline.
- Hit-stop (40 ms) applies only on the attacker's client, never to the world.

---

## 8. Down / Revive

**Locked.**

- At 0 HP a player becomes a **wisp**:
  - 40% move speed.
  - Emits a small 20 px light.
  - Can ping.
  - Cannot attack or interact.
  - **Enemies ignore wisps** (D14).
  - **Drops carried embers at the wisp's position** (D41).
- Bleed-out timer: **20 s**. Timer slows 50% while the wisp is inside the light (D12).
- The server owns the bleedout clock and broadcasts the remaining time in every snapshot, so every client draws the same ring.
- An ally holds `E` within 24 px to revive at 50% HP. Revive time is **1.5 / 1.25 / 1.0 s** for 2 / 3 / 4 players (D13).
- The server validates the revive grant — alive requester, downed and unexpired target, both in range, night phase — before awarding **50% max HP**.
- Reviving is interrupted by damage; progress decays rather than resetting instantly.
- When bleed-out expires: the player **spectates** until dawn, then auto-revives at 50% HP for free (D15).
- **All players down simultaneously → run ends**, even if the fire still lives (D16).

**Last Ember (D12):** while 2+ players are down, survivors gain **+25% damage** and **+50% revive speed**. A comeback window, not a handout.

**Why it matters:** the revive is the co-op verb. Every design choice should make reviving tense, visible, and worth risking the dark for.

---

## 9. Progression & Upgrades

**v1 is pure run-based (D06). No accounts, no gameplay persistence; SQLite stores completed-run records only (D102).**

- Everyone starts with the **Ember Pistol** (D34).
- At each dawn, each player privately picks **1 of 3** cards from a shared pool.
- **Dawn lasts 20 s max**, with an all-ready skip (D17, D75).
- Picks are simultaneous; if time expires, the game **auto-picks the best tag-synergy card** (D74).
- **Max 3 stacks per card; weapons are unique** (D18).
- Upgrades stack; tags create synergies (see §12).
- **Stacking is additive within a stat, multiplicative across stats (D38).** Three +20% damage cards = +60% damage; damage × fire-rate still compounds.
- **Power target (D42):** a focused damage build reaches ~3.5× base DPS by night 10; a support build stays around 1.5–2×.
- The run ends on fire death, team wipe, or victory at night 10.
- **Victory — Dawn of the Tenth:** surviving night 10 triggers a sunrise ending; "keep going" continues into endless (D21).

### 9.1 Card offer algorithm (D19)

1. Exclude weapons the player already owns.
2. Exclude cards at max stacks.
3. Guarantee at least one card matching a tag the player already has (if any).
4. Fill the remaining slots from the valid pool.
5. If fewer than 3 valid cards exist, allow duplicates of non-maxed cards.

### 9.2 Late joiners (D20)

A player joining at night N receives **one catch-up pick per two nights survived**, capped at 3, offered privately on spawn. They arrive behind but functional.

### 9.3 Tag feedback

When a pick creates a tag synergy, show a small flare and a team buff icon. Players should learn the system by playing, not by reading.

---

## 10. Enemies

All enemies are data-defined in `content/enemies.ts`. **Five enemies + two bosses** (D24).

| ID | Name | HP | Speed | Damage | Behavior | Fire dmg | First night |
|---|---|---|---|---|---|---|---|
| `swarmling` | Swarmling | 6 | 110 | 4 | Loose swarm; seeks players; dies in one hit | 0 | 1 |
| `shade` | Shade | 24 | 70 | 10 | Chases nearest target; lunges when close | 5 | 1 |
| `spitter` | Spitter | 18 | 50 | 8 (projectile) | Keeps distance, fires slow globs | 0 | 2 |
| `cinder` | Cinder | 14 | 85 | 25 (AoE) | Charges the fire; detonates on death/contact | 20 | 2 |
| `brute` | Brute | 90 | 40 | 22 | Slow, heavy, knockback; prefers the fire | 15 | 3 |
| `warden` | The Warden | 4,000 | 55 | 18 | Night 5 mini-boss; shield phases (§15) | 10 | 5 |
| `gaunt` | The Gaunt | 7,500 | 45 | 20 | Night 7 boss; summons and slams (§15) | 12 | 7 |

**TTK anchor (D37):** with the base Ember Pistol (8 dmg), a Shade takes 3 hits at night 1 and ~8 at night 10. Enemy HP scales to ~2.67× by night 10; upgrades then shorten the felt TTK. Boss HP in the table is the 4-player value; solo is 1,600 (Warden) / 3,000 (Gaunt) under the ×2.5 rule (D46, D99).

### 10.1 Spawning rules

- Spawn from arena edges or marked dark pockets.
- Pulses every 5 s with a 0.6 s shimmer warning.
- Spawn rate is tuned against team clear rate; there is no total-HP budget (D36).
- Never spawn on top of players or inside the light.
- Concurrent cap 40 alive; excess queues.
- Swarmlings and Spitters ignore the fire; Cinders and Brutes prefer it.
- **Leash rule:** enemies re-target every ~3 s so a single player cannot kite the entire horde forever.

### 10.2 Target selection

1. Nearest player **outside** the light.
2. Otherwise nearest player.
3. Cinder and Brute prefer the campfire.
4. **Never a wisp** (D14).
5. AFK players are removed from the pool (D30).

---

## 11. Weapons

**Six weapons** (D24). Acquired only through dawn cards.

| ID | Name | Damage | Fire rate | Mag | Projectile | Notes |
|---|---|---|---|---|---|---|
| `ember_pistol` | Ember Pistol | 8 | 3/s | 12 | Fast, small | Starter; reliable |
| `scatter` | Scattergun | 5×6 | 1.2/s | 6 | Cone spread | Close range, high burst |
| `needle` | Needle Bow | 18 | 1.5/s | 8 | Fast, pierces 2 | Rewards lining up enemies |
| `flamewand` | Flame Wand | 6/s tick | continuous | 40 | Short cone | Applies Burn (`fire` tag) |
| `spark` | Chain Spark | 10 | 2/s | 10 | Chains to 3 | Great vs swarms |
| `bell` | Dawn Bell | 0 | 1/6 s | — | Pulse | Support: heals allies, slows enemies |

### 11.1 Weapon rules

- One weapon per player. Picking a weapon card replaces the current one.
- Weapon mods (damage, rate, pierce, multishot) apply to whatever you hold.
- Ammo is per-weapon; auto-reload 1.2 s (0.96 s inside the light).

---

## 12. Upgrade Pool

Draft pool of ~22 cards. **Max 3 stacks; weapons unique** (D18). **Support cards are selfish-with-spillover** (D11): the public benefit is bundled with a personal one.

### 12.1 Tags

| Tag | Theme | Example synergy |
|---|---|---|
| `fire` | Burn, area, aggression | Burn stacks; bonus vs burning |
| `pierce` | Precision, lines, single-target | Pierce count; crit on lined-up hits |
| `support` | Healing, buffs, control | Auras, revive speed, slow |
| `greed` | Risk/reward, dark power | Bonuses while outside the light |

### 12.1.1 Balance targets

- **Additive within a stat (D38).** Three `dmg1` stacks = +60% damage, not +73%.
- **Damage build (D42):** ~3.5× base DPS by N10.
- **Support build:** ~1.5–2× DPS, stronger regen/revive/light.
- **TTK (D37):** Shade 3 base-pistol hits at N1, ~8 at N10.

### 12.2 Draft pool

| ID | Name | Tag | Effect | Max |
|---|---|---|---|---|
| `w_scatter` | Scattergun | — | Replace weapon: Scattergun | 1 |
| `w_needle` | Needle Bow | `pierce` | Replace weapon: Needle Bow | 1 |
| `w_flame` | Flame Wand | `fire` | Replace weapon: Flame Wand | 1 |
| `w_spark` | Chain Spark | `pierce` | Replace weapon: Chain Spark | 1 |
| `w_bell` | Dawn Bell | `support` | Replace weapon: Dawn Bell | 1 |
| `dmg1` | Sharpened Embers | — | +20% damage | 3 |
| `rate1` | Quick Hands | — | +15% fire rate | 3 |
| `mag1` | Deep Pockets | — | +50% magazine | 2 |
| `pierce1` | Through and Through | `pierce` | +1 pierce | 2 |
| `multi1` | Split Shot | `pierce` | +1 projectile, −10% damage each | 2 |
| `burn1` | Kindling | `fire` | Attacks apply Burn (3 dmg/s, 3 s) | 2 |
| `burn2` | Wildfire | `fire` | Burn spreads to one nearby enemy | 1 |
| `crit1` | Ember Sight | `pierce` | +10% crit, +50% crit damage | 3 |
| `hp1` | Thicker Cloak | — | +20 max HP | 3 |
| `regen1` | Slow Warmth | `support` | +1 HP/s regen inside light *(self)* | 2 |
| `dash1` | Quick Step | — | −30% dash cooldown | 2 |
| `revive1` | Kind Hands | `support` | Revive 40% faster, grants 25% shield *(self)* | 1 |
| `aura1` | Shared Warmth | `support` | Allies within 80 px gain +1 HP/s; **you** gain +1 HP/s too | 1 |
| `ember1` | Wider Hearth | `support` | +18 px light **and** +1 HP/s regen for you | 2 |
| `dark1` | Night Eyes | `greed` | +10% damage, +5% speed outside light | 2 |
| `greed1` | Ember Pact | `greed` | +25% damage outside light, −10 max HP | 1 |
| `reroll1` | Second Dawn | `greed` | +1 card choice (4 cards) | 1 |

### 12.3 Presentation

- Each player sees their own cards privately; the team sees only the chosen tag.
- Cards show name, icon, tag color, stack count, and one-line effect.

---

## 13. Arenas

One-screen (1280×720) layouts. **Three arenas, one picked by the room creator at room creation** (D23).

| ID | Name | Layout | Gimmick |
|---|---|---|---|
| `campsite` | The Campsite | Open clearing, 3 tree clusters, 4 rocks | Baseline; no hazard; teaches light/dark |
| `chapel` | Ruined Chapel | 6 pillars in a ring, broken pews | Cover, chokepoints, blocked projectiles; falling debris |
| `pond` | The Frozen Pond | Ice sheet, 4 boulders, 2 frozen trees | Patch ice + thin-ice holes; movement risk |

### 13.1 Layout rules

- Campfire always at center.
- **Obstacles block movement and projectiles (D83).** Enemies path around them with a coarse flow field (16 px grid, recomputed every ~200 ms) plus separation steering.
- **Spawns (D85):** 8 edge points, weighted toward points >220 px from any player and outside the light; 0.8 s dark-puff telegraph; batches of 2–4; 40 concurrent cap.
- **Bosses (D86)** enter from the least-occupied edge and use the same layout; no separate boss room.
- Destructible cover is post-v1.

### 13.2 Hazards

| Arena | Hazard | Effect |
|---|---|---|
| Campsite | None | Tutorial arena |
| Chapel | Falling debris | 3 telegraphed 48 px circles near pillars every 18–22 s; 1.5 s telegraph, then 20 damage + brief slow |
| Pond | Thin ice | 3 telegraphed 64 px patches; crack 1.5 s (no damage), open 3 s; 5 damage/s while inside, slippery only while open |

- **Hazards damage enemies too, with a per-activation cap (D84)** so they can't clear a wave alone. Bosses are immune.
- **Pond ice (D82):** only the thin-ice patches are slippery; the rest of the arena is normal snow.

---

## 14. Waves, Difficulty & Victory

### 14.1 Night structure

Nights are tuned by **pressure**, not a total HP pool (D36). Every 5 s the server spawns a pulse of threat points; if the team's clear rate falls behind, the arena fills toward the 40-enemy cap. Difficulty comes from being overwhelmed, not from a fixed damage check.

| Night | Duration | Pulse points | Composition |
|---|---|---|---|
| 1 | 45 s | 1 | Swarmlings + 1 Shade (tutorial) |
| 2 | 50 s | 2 | + Spitters, Cinders |
| 3 | 55 s | 3 | + Brutes |
| 4 | 60 s | 4 | Mixed pressure |
| 5 | 70 s | 4 + **Warden** | Mini-boss night; trash pulses at 50% |
| 6 | 60 s | 5 | Escalation |
| 7 | 80 s | 5 + **Gaunt** | First full boss; trash pulses at 50% |
| 8 | 60 s | 6 | — |
| 9 | 65 s | 7 | — |
| 10 | 70 s | 8 | **Victory — Dawn of the Tenth** |
| 11+ | 60 s | +1/night | Endless; boss every 3 nights |

- **Threat costs:** Swarmling 1, Shade 2, Cinder 2, Spitter 3, Brute 5.
- **Pulse cadence:** every 5 s, with a 0.6 s shimmer warning.
- **Concurrent cap:** 40 alive; excess queues.
- **Player scaling (D39):** at 2p/3p/4p, enemy HP ×1.5/×2.0/×2.5 and spawn count ×1.25/×1.5/×1.75.
- **Night ends on the timer**, not on a full clear. The dawn flare cleans up leftovers.

### 14.2 Scaling formulas (draft)

```
threatCost = { swarmling: 1, shade: 2, cinder: 2, spitter: 3, brute: 5 }
pulse(night) = 1 + 0.8 * (night - 1)                 // points per 5 s
hpScale(night) = 1 + 0.185 * (night - 1)             // ~2.67x at N10
playerHpScale(players) = 1 + 0.5 * (players - 1)     // 2.5x at 4p
countScale(players) = 1 + 0.25 * (players - 1)       // 1.75x at 4p
dmgScale(night) = 1 + 0.08 * (night - 1)
```

### 14.3 Difficulty presets (D22)

| Preset | Fire HP | Revive | Scaling | Light shrink |
|---|---|---|---|---|
| **Ember** | 150 | 20% faster | 0.85× | 3 px/night |
| **Blaze** | 100 | Baseline | 1.0× | 5 px/night |
| **Inferno** | 75 | Baseline | 1.2× | 8 px/night |

Chosen at room creation.

**Blaze is tuned so a competent 4-player team reaches night 10 about half the time (D55).**

### 14.4 Dawn

- 20 s + Ready vote (D17).
- Fire heals +15.
- Bleed-out players auto-revive at 50%.
- Upgrade cards appear; then the next night starts.

### 14.5 Victory

Surviving night 10 triggers **Dawn of the Tenth**: the fire flares, the screen warms, a sunrise plays, and the run is scored. The team may **keep going** into endless escalation on the same build (D21).

---

## 15. Bosses

Two bosses anchor the run: the **Warden** at night 5 and the **Gaunt** at night 7 (D35). Both are scaled 16×16 CC0 sprites rendered at 2×/3× with nearest-neighbor (D52), tinted cold shadow with an amber weak point (D54). Boss nights spawn trash at 50% pressure; adds come from the boss, capped at 12 alive (D47). Bosses threaten the fire with telegraphed attacks (D44), expose **timed weak-point windows** (D45), and are solid bodies with a soft push (D95).

**Design HP (D99):** set from the target fight length × expected team DPS × 70% uptime, then refined in the sim. Warden **1,600 solo → 4,000 at 4p**; Gaunt **3,000 solo → 7,500 at 4p**. The ×2.5 at 4p rule still applies (D46).

### 15.1 The Warden — night 5

**Fantasy:** a cursed suit of armor with a tower shield. Teaches "wait for the opening, then focus fire."

**Art:** Kenney Tiny Dungeon full-plate knight, scaled 2×. The shield is a separate Kenney shield sprite (D50, D53).

| Attack | Wind-up | Active | Recovery | Cooldown | Damage | Notes |
|---|---|---|---|---|---|---|
| Shield Bash | 0.7 s (90° cone, 70 px) | 0.12 s | 0.5 s | 3.5 s | 18 + 10 fire | 80 px knockback |
| Shield Wall | 0.3 s | 3.0 s | 0.4 s | 12 s | — | Blocks front projectiles; 50% move speed |
| Ground Slam (P2) | 0.8 s (90 px circle) | 0.15 s | 0.9 s | 6 s | 25 + 15 fire | Weak point 4 s after |
| Summon | 0.5 s | — | — | 12 s / 15 s | — | Adds capped at 12 |

| Phase | HP | Behavior |
|---|---|---|
| 1 | 100–60% | Slow march toward the fire. Shield Bash + Shield Wall. Summons 3 Swarmlings every 12 s (max 6). |
| 2 | 60–0% | 1.2 s stagger, shield shatters, weak point 4 s, +30% speed. Ground Slam; weak point opens 4 s after each Slam (D93). Summons 2 Cinders every 15 s. |

- **Shield:** separate sprite; blocks projectiles from the front while up; shatters at 60% into particles and is gone for the fight (D53).
- **Weak point:** timed window, solo-viable (D45); 2× damage.
- **Aggro:** fire-only (D94).
- **Soft enrage:** at 120 s, +25% attack speed and no more summons (D48).
- **Death:** drops 3 embers, fire heals +10, grants a guaranteed upgrade card (D49).
- **Target fight length:** 30–45 s.

**As-built note (this track):** the Warden holds a 40 px standoff from the fire and
applies a soft push to players (D95), rather than closing to melee range. It ships with
a knight body and a separate shield sprite, a 1 s entry warning and boss HUD/telegraphs,
a 4 s weak point at the 60% phase-2 transition, and the 120 s enrage above. The death
reward is one extra dawn pick for every connected player, including downed players,
rather than an immediate card. The `?art=off` query falls back to shapes for the body
and shield. Night 7 still uses trash placeholders; the Gaunt and audio do not ship, and
no four-player clear is claimed here.

### 15.2 The Gaunt — night 7

**Fantasy:** a tall, long-armed shadow that hunts the fire and punishes clumping.

**Art:** Tiny Creatures dark gargoyle, scaled 2–3× (D51).

| Attack | Wind-up | Active | Recovery | Cooldown | Damage | Notes |
|---|---|---|---|---|---|---|
| Claw Sweep | 0.6 s (120° arc, 60 px) | 0.1 s | 0.4 s | 2.8 s | 20 | 70 px knockback |
| Lunge | 0.5 s (line 200×40) | 0.25 s (600 px/s) | 0.6 s | 5 s | 15 | 80 px knockback |
| Slam (P2) | 0.9 s (100 px circle) | 0.15 s | 1.0 s | 7 s | 25 | Core exposed 4 s; 2 slow pools |
| Summon | 0.5 s | — | — | 10 s / 12 s | — | Adds capped at 12 |

| Phase | HP | Behavior |
|---|---|---|
| 1 | 100–50% | Targets the fire. Claw Sweep + Lunge. Summons 4 Swarmlings every 10 s (max 8). |
| 2 | 50–0% | 1.0 s stagger, core exposed 4 s, +25% speed. Slam (core exposed 4 s; 2 slow pools). Summons 2 Cinders every 12 s. |

- **Aggro:** fire-only (D94).
- **Soft enrage:** at 150 s, continuous summoning and faster attacks (D48).
- **Death:** drops 4 embers, fire heals +20, grants a guaranteed upgrade card (D49).
- **Target fight length:** 45–60 s (D96).

### 15.3 Shared boss rules

- Bosses are immune to arena hazards (D84). The design states they are also immune to
  the dawn flare, which only chips them; **as built** the Warden's death ends the night
  before dawn resolves, so the flare never chips it in this version.
- Bosses enter from an edge with a 1 s warning; never on top of players.
- Boss bodies are solid with a soft push (D95); players cannot stand inside them.
- Attack telegraphs are shape + color: cone/line/circle/ring in danger red with a white edge (D97). **As built:** per-attack audio is deferred; no audio ships in this track.
- Phase transitions are a 1.0–1.2 s stagger with a visible weak point and a speed increase (D98).
- **As built:** boss nights do not end on the 70 s night timer. While the boss lives the
  timer is clamped and ignored; the Warden's death ends night 5 immediately.
- Endless: every 3 nights after night 7, alternate Warden and Gaunt with escalating HP and damage.

---

## 16. Multiplayer & Networking

**Locked.**

### 16.1 Model (D02, D03, D57–D64)

**Server owns the world; each client owns its avatar.**

| Thing | Owner | Notes |
|---|---|---|
| Player position / movement | Client | Sent at 20 Hz; server uses it for enemy targeting only |
| Player HP / downed | Client | Reported to the server for wipe/revive state |
| Player projectiles + damage | Client | Server does not simulate them; other clients render cosmetic copies (D57) |
| Enemy position / attacks | Server | Broadcast; clients render |
| Enemy HP / death | Server | Applied from client hit reports |
| Campfire HP / light | Server | Authoritative |
| Embers | Server | Spawns; pickup validated against reported positions |
| Upgrades | Server | Server owns the loadout and offers; both sides compute stats (D64) |
| Waves / night | Server | Authoritative |

- 20 Hz server simulation and snapshots; 60 fps client render (D60).
- **Enemy attacks are broadcast as hitboxes; each client checks its own avatar and reports HP (D58).** This is why dashing through a projectile feels correct.
- **Player projectiles are client-simulated and client-reported (D57).** The server never needs to hit-test players or simulate player bullets.
- Snapshots are **compact binary, quantized** (D59).
- Fixed **100 ms interpolation**, 250 ms extrapolation cap (D61); the local avatar is never interpolated.
- Attack-start events are sent **immediately** with a server timestamp so telegraphs appear on time despite interpolation (D62).

### 16.2 Rooms (D05)

- 4-letter room code (e.g., `K7QP`), case-insensitive.
- Create → get code; Join → enter code.
- Max 4 players; 5th gets "room full."
- Empty rooms expire after 10 minutes.
- **No public matchmaking.**

### 16.3 Join / leave / AFK

- Join mid-run: spawn at the campfire at full HP with the starter weapon and catch-up cards (D20).
- Leave: avatar removed; upgrades lost.
- Disconnect: 60 s rejoin window, same seat. On rejoin, restore seat, loadout, and embers; respawn at the fire at 50% HP (D63).
- **Auto-AFK after 30 s idle**: badge shown, removed from enemy targeting, and does not block dawn (D30, D73). A room with no active players for 2 minutes closes.
- **Solo pause:** in a 1-player room, Esc pauses the server simulation (D72).
- **Host:** the room creator controls difficulty and start; if the host leaves, the next player is promoted (D78).

### 16.4 Protocol (draft)

| Direction | Message | Purpose |
|---|---|---|
| C→S | `join` | room code, display name, reconnect token |
| S→C | `welcome` | player id, seat, full snapshot, reconnect token |
| C→S | `state` | position, velocity, aim, avatar state (D57) |
| C→S | `hit` | target enemy id, damage, weapon |
| C→S | `hp` | current HP, downed state |
| C→S | `revive` | target player id, start/stop |
| C→S | `stoke` | start/stop |
| C→S | `pickup` | ember id (server validates distance) |
| C→S | `ping` | ping type, world position |
| C→S | `afk` | idle state |
| C→S | `pick` | upgrade id |
| S→C | `snapshot` | binary entity/fire/wave state (D59) |
| S→C | `event` | attackStart, spawn, death, dawn, boss, ping, flare (D62) |
| Both | `ping`/`pong` | latency + clock sync |

### 16.5 Latency budget

| Path | Target |
|---|---|
| Same city | < 30 ms |
| Cross-city | 60–120 ms |
| Worst acceptable | 200 ms |
| Interpolation | 100 ms |
| Extrapolation cap | 250 ms |
| Snapshot size | < 2 KB |
| Bandwidth | < 40 KB/s per client |

### 16.6 Anti-cheat

None in v1. Trusted family co-op. The server still validates message shape, enemy IDs, card offers, and room membership. If public servers ever happen, move hit validation server-side without changing message shapes.

---

## 17. UI / UX

### 17.1 Screens

1. **Landing** — Play Solo, Host Room, Join Room, Records, Settings, How to Play.
2. **Lobby** — room code (large, copyable), difficulty preset (host), 4 seats, Ready.
3. **Game HUD** — see below; Esc pauses in solo only.
4. **Dawn overlay** — private cards, 20 s max, all-ready skip, smart auto-pick.
5. **Summary** — nights, victory, kills, revives, embers, seed (copyable), personal-best callout. The shipped end-of-run cards (M1b defeat and victory) offer **Restart**, which resets the run in place for the same room and roster (same seed, night 1, full HP; any player may ask, including a downed or spectating player), and **Back to lobby**, which removes the caller from the roster and returns them to the lobby. Neither action reloads the page.
6. **Settings** — volume, screen shake, damage numbers, key remapping, UI scale (1×/1.5×/2×), reset hints.

### 17.2 HUD layout

| Area | Element |
|---|---|
| Top center | Campfire HP bar + night number + night timer |
| Bottom left | Player HP, weapon, ammo, dash cooldown, embers carried |
| Bottom center | Teammate status pips (HP, downed, AFK) |
| Around fire | Light radius (visual), flare charge |
| Near cursor | Subtle aim line |

### 17.3 Ping wheel (D29)

Hold `Q`, flick in a direction:

- **Help** — "I need backup / revive me."
- **Here** — "Come to this spot."
- **Danger** — "Enemies here / don't go."
- **Nice** — "Good job."

Pings are world-anchored, audible, and visible to all players. 2 s cooldown per player.

**M1b slice:** only **Help** ships, as a tap of `Q` by a downed player with the 2 s cooldown. The four-intent hold-and-flick wheel is planned, not shipped.

### 17.4 Feedback rules

- Campfire hit: strong screen pulse + audio sting.
- Ally downed: distinct audio + HUD flash.
- Upgrade available: pulsing card fan.
- AFK: badge on the player's pip.
- Everything important readable at 1280×720 with four players.

### 17.5 Onboarding (D32)

- Night 1 is the tutorial: only Swarmlings and one Shade.
- One-time contextual hints: dash, revive, stoke, embers, upgrades. Hints are **per player** and stored client-side, so an experienced host doesn't suppress a newcomer's hints (D80). "Reset hints" in Settings.
- No separate tutorial level in v1.

### 17.6 Identity (D33)

Four distinct colors — teal, rose, violet, lime (D66) — plus short name tags. Names appear above avatars at all times. No shape icons in v1; color + name only.

### 17.7 Seeds (D31)

The summary shows a short run seed with a copy button. Entering a seed in the lobby reproduces spawns and card offers.

### 17.8 Accessibility

- Remappable keys; UI scale 1×/1.5×/2× (D77).
- Screen-shake slider including off; damage numbers off by default.
- Telegraphs are shape + motion, never color alone; no flashing above 3 Hz.
- Critical audio cues have visual equivalents (no voice chat, §19).

### 17.9 Error states

Plain language for: wrong code, room full, run in progress, reconnecting (60 s countdown), version mismatch ("refresh to update"), server unreachable.

---

## 18. Art Direction

**Pixel top-down, cozy-dark.**

- **Palette (D65):** warm campfire ambers against cold blue-violet dark. Enemies desaturated with bright attack tells.

| Role | Hex | Use |
|---|---|---|
| Night | `#0B0A14` | Background, outside the light |
| Deep shadow | `#151327` | Vignette, enemy bodies |
| Cool mid | `#2A2740` | Walls, props |
| Muted stone | `#4A4560` | Terrain detail |
| Cold highlight | `#8E86A8` | Enemy outlines, UI secondary |
| Fire core | `#FFE9B0` | Fire center, ember glow |
| Fire mid | `#FFB347` | Light radius, warm UI border |
| Fire deep | `#E8622C` | Fire edges, damage |
| Danger | `#E94560` | Enemy attack tells |
| Player teal | `#3DD6C4` | Player 1 |
| Player rose | `#F26D85` | Player 2 |
| Player violet | `#A98BFF` | Player 3 |
| Player lime | `#B8E36E` | Player 4 |

- **Player colors (D66):** teal, rose, violet, lime — all cool/bright so they never blend into the fire.
- **Readability:** players get a 1 px white outline and a name tag; enemies stay desaturated; attack tells use `#E94560`; telegraphs are shape + motion, never color alone.
- **UI (D70):** Kenney pixel font, dark 9-slice panels, warm amber borders, tag-colored card edges.
- **Scale:** 16 px tiles; 12×12 players; 16–32 px enemies; 32–48 px bosses.
- **Silhouettes first:** each enemy identifiable in pure black at 16 px.
- **Lighting:** one radial additive glow around the campfire; vignette outside the light; no dynamic shadows in v1.
- **Animation:** 2–4 frame loops for idle/walk; hit flash; death poof.
- **Juice:** screen shake (slider, default on), hit-stop 40 ms on big hits (attacker only), particles for embers/impacts/deaths.
- **Bosses:** scaled 2×/3× from 16×16 CC0 sprites (D52); Warden = Kenney full-plate knight + separate shield (D50); Gaunt = Tiny Creatures dark gargoyle (D51); cold shadow tint + amber weak point (D54).
- **Assets (D56, D67):** Kenney Tiny Dungeon (tiles, heroes, shield), Tiny Creatures (all five enemies and both bosses), Kenney Particle Pack, Kenney Pixel UI, Kenney Interface Sounds. No DCSS tiles. All referenced through `asset-manifest.json`.

### 18.1 Visual hierarchy

1. Campfire and its light.
2. Player avatars.
3. Enemy attack telegraphs.
4. Enemies.
5. Projectiles.
6. Ground detail.

---

## 19. Audio Direction

**Cozy-dark, hopeful. Fire is the emotional anchor.**

- **Music (D68):** one calm ambient loop for menu/lobby; one low pulsing CC0 night loop; Kenney jingles for dawn and victory; a sunrise theme at night 10.
- **Ambience:** fire crackle looping; wind; distant night.
- **Dynamic mix (D69):** crackle volume and music intensity scale with campfire HP; the night pulse rises with enemy count.
- **SFX:** per-weapon fire, hit, enemy death, player hurt, downed, revive, campfire hit, wave start, upgrade pick, ping.
- **Mix:** campfire hits, ally-downed, and revives always cut through; music ducks at dawn.
- **Source:** Kenney Interface Sounds + Kenney jingles + a CC0 ambient loop. License file in `public/assets/LICENSES.md`.
- **No voice chat:** siblings use Discord; every critical cue has a visual equivalent.

---

## 20. Technical Architecture

**Locked.**

```
Browser (PixiJS)  ⇄  WebSocket  ⇄  Bun server
   client-owned avatar            authoritative enemies / fire / waves
   interpolation                  room + snapshots
```

### 20.1 Repo layout

```
emberfall/
  client/     Vite + TS + PixiJS
    src/
      render/     sprites, follow camera, particles
      input/      keyboard + mouse + remap
      net/        socket, interpolation
      state/      local world mirror
      ui/         HUD, lobby, dawn, summary, ping wheel
  server/     Bun.serve
    src/
      rooms.ts    codes, seats, lifecycle, AFK
      sim/        enemies, projectiles, waves, campfire, bosses
      net/        handlers, snapshots
  shared/     protocol.ts, types.ts, rng.ts, math.ts
  content/    enemies.ts weapons.ts upgrades.ts waves.ts arenas.ts
  scripts/    fetch-assets.ts, balance-sim.ts
  public/assets/
  tests/      unit/ (vitest)  e2e/ (playwright)
  docs/       GDD.md, ARCHITECTURE.md, CONTENT.md
```

### 20.2 Runtime

- Client fixed-step logic at 60 Hz; render interpolated.
- Server tick at 20 Hz; snapshots at 20 Hz.
- Shared deterministic RNG seeded per run (D31).
- Content validated by zod at boot; invalid content fails loudly.

### 20.3 Commands

| Command | Does |
|---|---|
| `bun run dev` | Client + server together, hot reload |
| `bun run test` | Unit + logic tests |
| `bun run test:e2e` | Playwright, 2–4 real browser clients |
| `bun run sim` | Headless balance simulation |
| `bun run build` | Production client + server bundle |

### 20.4 Deployment (D81)

- **Target: the existing Coolify server.** Single Docker container: Bun serves the built client and the WebSocket on one port.
- Build pack: Dockerfile; port `3000`; health check `/health`; HTTPS via Coolify/Traefik.
- **Replicas: 1.** Rooms live in memory, so no horizontal scaling and no shared state.
- **SQLite (D102)** on a Coolify persistent volume for run history and records; no Redis, no accounts.
- **Registry (D105):** `main` publishes `ghcr.io/mansyar/emberfall:sha-<short>` and `:latest`; Coolify pulls the image. PRs build the image but never push it.
- **Deploy (D101, D105):** the `main` deploy job calls the Coolify webhook only after every required job passes; it skips cleanly when `COOLIFY_WEBHOOK`/`COOLIFY_TOKEN` are absent. **Deploy between sessions (D104)** because a restart drops active runs.
- Client connects to `wss://<same-host>/ws`, so no CORS and no separate API host.
- Keep-alive ping every 5 s so Traefik/Cloudflare don't idle-close the socket.
- **Desktop delivery (D100):** web + PWA install (manifest + icons); no Tauri in v1.

### 20.5 Persistence (D102, D103)

SQLite (`bun:sqlite`) on a Coolify persistent volume. **Run history and per-player totals only; gameplay is still pure run-based (D06).**

```sql
players(token TEXT PRIMARY KEY, name TEXT, created_at INTEGER)
runs(id TEXT PRIMARY KEY, seed TEXT, started_at INTEGER, ended_at INTEGER,
     nights INTEGER, victory INTEGER, difficulty TEXT, arena TEXT, fire_hp_left INTEGER)
run_players(run_id TEXT, token TEXT, name TEXT, kills INTEGER, revives INTEGER,
            damage INTEGER, downs INTEGER, PRIMARY KEY (run_id, token))
```

- **Identity:** a UUID in `localStorage` plus a display name (D103). No accounts, no passwords, no PII beyond the chosen name.
- Written once at run end, not per tick.
- Records: best night, most revives, fastest victory, total runs.
- Migrations via `PRAGMA user_version`.
- Backup: copy the `.sqlite` file; losing it costs records, not gameplay.
- "Clear my stats" deletes a player's rows.

---

## 21. Content Pipeline & Extensibility

**Locked principles.**

1. **Everything gameplay-facing is data.** Adding an enemy, weapon, upgrade, wave, or arena must not require engine edits.
2. **One registry per content type.** `content/enemies.ts` exports a typed record; systems iterate it.
3. **Declarative modifiers, not functions.** Upgrades use `{ stat, op, value }` lists so content is serializable, validatable, and simulatable.
4. **Assets are indirect.** Sprites/sounds are looked up by key in `asset-manifest.json`.
5. **Validation at boot.** zod schemas catch malformed content before a run starts.
6. **Docs for agents.** `docs/CONTENT.md` explains "add an enemy in 5 steps"; `AGENTS.md` maps the architecture.

### 21.1 Add-an-enemy checklist

1. Add an entry to `content/enemies.ts`.
2. Add a `sprite` key to `asset-manifest.json`.
3. Add the sprite to `public/assets/`.
4. (Optional) Add it to a wave in `content/waves.ts`.
5. Run `bun run test` — schema and smoke tests catch mistakes.

No engine edits. This is the extensibility contract.

---

## 22. Accessibility

**Locked defaults.**

- Remappable keys in v1 (D28).
- Screen-shake slider, default on; can be set to 0 (D27).
- Damage numbers off by default; toggle (D27).
- Colorblind-safe telegraphs: shape + motion, not color alone.
- UI scale 1×/1.5×/2× (D77).
- High-contrast enemy outlines toggle.
- No audio-only cues for critical events.
- Ping/latency indicator in HUD.
- AFK badge is visible to the whole team.

---

## 23. Testing & QA

### 23.1 Automated

| Layer | Tool | Covers |
|---|---|---|
| Content schema | Vitest | Every enemy/weapon/upgrade validates |
| Simulation | Vitest | Damage, waves, upgrade stacking, revive, embers |
| Determinism | Vitest | Same seed → same spawns and card offers |
| Multiplayer | Playwright | 2 and 4 clients join one room, see each other move |
| Reconnect | Playwright | Drop and rejoin within window (M3) |
| Balance | Headless sim | Win rate by player count, preset, and night |

### 23.2 Manual

- Weekly sibling playtest notes → tuning pass.
- **Readability test:** screenshot at four players; can a new player name every threat?

### 23.3 Definition of done (per milestone)

Tests green, `bun run dev` clean, no console errors, deployed build works from a second machine.

---

## 24. Roadmap & Milestones

| Phase | Scope | Exit criteria |
|---|---|---|
| **M0** | Skeleton, rooms, 2 cubes syncing, deploy | Two browsers join a code and see each other move; URL works cross-city |
| **M1** | Arena, movement, shooting, one enemy, campfire HP, embers, down/revive | Two players clear night 1 |
| **M2** | Waves, 5 enemies, 6 weapons, 22 upgrades, Warden, audio, juice | Four players clear night 5 |
| **M3** | Gaunt, reconnect, settings, presets, balance, private deploy | Siblings play a full evening unaided |
| **M4** | Endless, meta-progression, more content, Tauri exe | Optional stretch |

The M2 human four-player night-5 clear is a future exit criterion, not a result of this
track; RM-7 owns that playtest.

---

## 25. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Netcode feels laggy | Medium | High | Prove with cubes in M0; client-owned avatars; 100 ms interpolation |
| 4-player screen too chaotic | Medium | High | Fixed camera, silhouettes, cap 40, telegraphs |
| Content volume balloons | High | Medium | Data-driven; lock roster at 5+2 / 6 / 22 |
| Scope creep into meta-progression | High | Medium | Explicitly deferred (D06) |
| Siblings can't join easily | Low | High | URL + 4-letter code; no accounts |
| Hosting cost or reliability | Low | Medium | Fly/Render; single container; decide at M3 |
| Agent edits break multiplayer | Medium | High | Playwright 2-client test is a required gate |
| Balance across 1–4 players | High | Medium | Scaling formulas + headless sim |
| Fire economy makes nights feel like chores | Medium | Medium | Ember cap 3, auto-deposit, tunable drop rate |
| Support cards still feel like a tax | Medium | Medium | Selfish-with-spillover (D11); playtest |

---

## 26. Open Questions

1. **Exact tuning:** ember pity thresholds, pulse points, boss HP, and card weights — validate in the headless sim and M1 playtests.
2. **Card pool depth:** the ~22-card pool is the v1 scope; more cards and synergies are post-launch.
3. **Gamepad:** post-v1, but input abstraction should be built now.
4. **Text chat in lobby:** none; Discord handles voice.

---

## Appendix A — Data Schemas (draft)

```ts
type EnemyDef = {
  id: string;
  name: string;
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  sprite: string;
  behavior: "chase" | "ranged" | "charge" | "explode" | "boss";
  target: "player" | "fire" | "nearest";
  fireDamage: number;          // 0 = ignores the fire
  tags?: string[];
  firstNight: number;
};

type WeaponDef = {
  id: string;
  name: string;
  damage: number;
  fireRate: number;            // shots per second
  magazine: number;
  reload: number;              // seconds
  projectile: { speed: number; radius: number; pierce: number; spread?: number };
  tags?: string[];
};

// Declarative so content stays serializable and simulatable.
type Modifier =
  | { stat: "damage" | "fireRate" | "maxHp" | "moveSpeed"; op: "add" | "mul"; value: number }
  | { stat: "lightRadius" | "reviveSpeed" | "regen"; op: "add"; value: number }
  | { kind: "weapon"; weaponId: string }
  | { kind: "projectile"; pierce?: number; count?: number }
  | { kind: "status"; status: "burn" | "slow"; chance: number };

type UpgradeDef = {
  id: string;
  name: string;
  tag: "fire" | "pierce" | "support" | "greed" | "none";
  description: string;
  maxStacks: number;
  modifiers: Modifier[];
};

type ArenaDef = {
  id: string;
  name: string;
  size: { w: 1280; h: 720 };
  walls: Rect[];
  puddles?: Circle[];
  spawnPoints: Vec2[];
};
```

---

## Appendix B — Asset List (target)

| Pack | Use | License |
|---|---|---|
| Kenney — Tiny Dungeon | Tiles, props, heroes, Warden body/shield | CC0 |
| Tiny Creatures (clintbellanger) | Monsters, Gaunt, Warden fallback | CC0 |
| Kenney — Particle Pack | Embers, impacts, death | CC0 |
| Kenney — Pixel UI Pack | HUD, cards, menus | CC0 |
| Kenney — Interface Sounds | UI + combat SFX | CC0 |
| CC0 ambient track | Night loop | CC0 |
| CC0 fire loop | Campfire ambience | CC0 |

All fetched by `scripts/fetch-assets.ts`, checksummed, and listed in `assets/LICENSES.md`.

---

## Appendix C — Glossary

| Term | Meaning |
|---|---|
| **Run** | One play session from first night to fire death, wipe, or victory |
| **Night** | One wave phase |
| **Dawn** | The upgrade phase between nights |
| **Light** | The campfire's safe radius |
| **Wisp** | A downed player's crawl/spectate state |
| **Ember** | Pickup that heals the campfire |
| **Stoke** | Channel at the fire that charges the dawn flare |
| **Flare** | The dawn pulse that clears leftover enemies |
| **Tag** | Upgrade synergy category (`fire`, `pierce`, `support`, `greed`) |
| **Pressure** | Spawn rate vs team clear rate; the real difficulty knob (D36) |
| **Last Ember** | Comeback buff while 2+ players are down |
| **Snapshot** | Server state packet sent to clients |
| **Dawn of the Tenth** | Victory at the end of night 10 |
