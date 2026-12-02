# Emberfall — Product Definition

## Summary

Emberfall is a one-screen, fire-centered co-op survival roguelite for one to four
siblings playing online from different cities. Each run is ten nights: hold a
campfire against waves of shadow creatures, spend embers to stoke the fire and
build a dawn flare, and choose upgrades at each dawn. Fallen players become wisps
and can be revived; if everyone falls, the run ends. The tone is cozy-dark and
hopeful, and a full run is 25–30 minutes.

## Design Source

The full game design — mechanics, balance, content, netcode, art, audio, and
milestones — lives in [`docs/GDD.md`](../docs/GDD.md). This document is the
product-level summary; the GDD is the source of truth for implementation detail.

## Vision

- **Social-first.** Built for remote siblings, not strangers or public matchmaking.
- **One screen.** Everything important is visible at once, at four players.
- **The fire is the game.** It is the shared resource, the light, the objective,
  and the emotional center.
- **Short runs, high pull.** Ten nights, meaningful dawn choices, "one more run."
- **Extensible by design.** Cards, enemies, and arenas are data, so content grows
  without engine work.

## Target Users

- **Primary:** 1–4 siblings, mixed ages and skill, playing online in separate
  cities. At least one experienced player; others may be casual or new to
  twin-stick games.
- **Secondary:** small groups of friends who want a private co-op room.
- **Not:** competitive PvP players, public matchmaking, mobile players.

## Core Use Cases

1. A solo run that is the same game, scaled for one.
2. A two-player run with revive-focused play.
3. A four-player run with role divergence and chaos.
4. Dropping in late or reconnecting mid-run.
5. Losing at night 9 and immediately running it back.
6. Comparing run history after a session.

## Goals & Success Metrics

- **Ship gate:** a stable 4-player build that can be shared and played without
  run-ending desyncs.
- **Performance:** 60 fps client on mid-range desktops; 20 Hz server stable with
  four players and the full enemy cap.
- **Fun gate:** on Blaze, roughly 50% of competent 4-player runs reach night 10.
- **Social gate:** at least one full family session finishes a run together.

## Core Flows

1. Landing → create room → share code → lobby → start.
2. Night: fight, collect embers, stoke the fire, revive the fallen.
3. Dawn: pick one of three cards, fire heals, next night begins.
4. Boss nights at 5 and 7 change the rhythm.
5. Night 10 victory → continue into endless or end and see the summary.
6. Summary → Run It Back with the same team and difficulty, new seed.

## Scope & Non-Goals

**In v1**

- 1–4 online players, private room codes.
- 10-night runs plus endless, three difficulty presets.
- 6 weapons, ~22 upgrade cards, 5 enemies, 2 bosses, 3 arenas.
- Host migration, reconnect, ping wheel, solo pause.
- PWA install and persisted run history.

**Out of v1**

- Public matchmaking, accounts, PvP, mobile, gamepad, voice chat,
  meta-progression, level editor, localization, text chat.

## Constraints

- One developer plus a coding agent; no hard deadline.
- Existing Coolify server; one container, no database server.
- Kenney/CC0 assets only.
- Desktop web/PWA first; native wrapper is post-v1.

## Integrations

- **Coolify** for hosting and TLS.
- **GitHub Actions** for typecheck/tests and deploy gating.
- **GitHub** for source and PRs.
- **SQLite** on a persistent volume for run records.
- **Discord** for voice (external, not built).

## Risks

- Netcode complexity and desyncs.
- Scope creep across six weapons, 22 cards, and two bosses.
- Balance without a large playtest pool.
- Art cohesion across two CC0 packs.
- Solo-developer time and motivation.

Mitigations: the client-authoritative player / server-authoritative world model,
an M0 two-player spike before content, a headless balance sim, a locked palette,
and milestone gates.

## Open Questions & Assumptions

- **Assumption:** the siblings use Discord for voice, so the game ships no voice
  chat.
- **Assumption:** players have mid-range desktops and stable broadband.
- **Assumption:** private room codes are enough; no public discovery.
- **Open:** exact tuning (ember pity, pulse points, boss HP, card weights).
- **Open:** whether the card pool grows beyond ~22 in v1.
- **Open:** whether lobby text chat is needed at all.
