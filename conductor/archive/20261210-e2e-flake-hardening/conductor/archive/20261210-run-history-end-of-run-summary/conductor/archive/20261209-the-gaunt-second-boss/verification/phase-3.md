# Phase 3 Verification — Protocol and Client Presentation

- **Track:** `20261209-the-gaunt-second-boss` — The Gaunt: second boss and its night-7 fight
- **Phase:** 3 — Protocol and Client Presentation
- **Date:** 2026-12-09
- **Branch:** `t3/c75a1ee4`
- **Base commit:** `9691f55`
- **Head commit:** `84a5475` (implementation; this evidence file is committed after it)
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Brief verification (exact) | `bun check -b && bun lint && bun fmt --check && bun run build` | 0 | No type errors in 247 files; oxlint clean; 273 files formatted; Vite client + Bun server builds succeeded. |
| Supporting | `bun run test` | 0 | 109 test files, 1524 tests passed; no existing test needed an update. |
| Supporting | `bun run fetch-assets` | 0 | 58 art assets verified (1,398,084 bytes) after adding the Gaunt entry; 26 audio assets verified. |
| Supporting | `bun run fetch-assets -- --write` | 0 | Regenerated `client/public/art/manifest.json` and copied `client/public/art/actors/gaunt.png`. |
| Supporting | `bun run fetch-assets:check` | 0 | 58 art assets verified (1,398,084 bytes); 26 audio assets verified within budget. |

No check was retried. E2E was not part of this brief's fixed verification set (no `webServer` is configured in `playwright.config.ts`, so `bun run test:e2e` needs a separately started server); the primary may run it with the full-track gate.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-3 | Gaunt boss block (kind 7) and its attack events flow through the existing wire protocol without a bump | `shared/src/protocol.ts` untouched: `SnapshotBoss` already carries `id`, `kind`, `x/y`, `hp/maxHp`, `phase`, `state`, `shieldUp`, `weakPointMs`, `enrageMs`, `warningMs`, `attackKind`, `attackImpactMs`, statuses; `BossAttackMessage` already carries geometry (`radius`, `arcDeg`, `angle`, damage fields). The client's `synthesizeBossAttack` now mirrors the server's `WIRE_KIND_FOR_ATTACK` table for all seven attack ids, and shape/damage resolution reads the event payload instead of Warden-only kinds. | done |
| AC-12 | Gaunt, telegraphs, and phase state render at Warden parity; HUD shows phase | `bossSpriteForKind(GAUNT.kind)` → `actor.gaunt`; `BossVisual` uses `bossByKind(kind).radius`, tints the body cold with an amber weak point, and only builds a shield visual for bosses that actually have a `wall` attack. `bossAttackView` draws the existing danger-red/white-edge cone, arc, circle and ring tells from payload geometry (500 ms weak-point pulse, 340 ms hit-flash gate → ≤3 Hz); `bossAttackHitsPlayer` resolves the Gaunt's damaging full-circle `summon`-kind event as a circle. `bossHudModel` still drives `Hud.setBoss()` and emits `Phase N` for every boss, adding `Shield up/down` only for shield-bearing bosses. | done |
| FR-3 | Data-driven protocol carriage | No new field was required, so `PROTOCOL_VERSION` stays 10; snapshot/codec limits unchanged. | done |
| FR-12 | Client rendering and HUD | Pinned art entry, data-driven sprite/scale/shield, payload-driven telegraphs and damage geometry, HUD phase via the existing Warden path. | done |
| AC-1, AC-2, AC-4–AC-11, AC-13, AC-14 | Content identity, sim, rewards, determinism and integration | Owned by Phases 1, 2 and 4; no simulation, content or test file was changed in this phase. | out of scope |

## Evidence paths

- `client/src/game/boss.ts` — Gaunt sprite mapping, `bossHasShield`, HUD phase meta, payload-driven `shapeFor`/hit testing, mirrored attack-id→wire-kind table and mid-join synthesis for all three Gaunt attacks
- `client/src/render/boss.ts` — boss radius from content, shield visual only for shield-bearing bosses, white entry marker/weak point/telegraphs at Warden parity
- `scripts/fetch-assets.ts` — new `actor.gaunt` entry sourced from the already-pinned Tiny Creatures pack
- `client/public/art/manifest.json`, `client/public/art/actors/gaunt.png` — script-generated manifest entry and copied 16×16 tile
- `client/public/art/LICENSES.md` — credit for the new tile
- Commits: `84a5475` (code + generated art), this file (docs, committed separately)

## Deviations

- `client/src/game/boss-controller.ts` (outside `Touches`) — its impact SFX cue was hard-coded to `bash`/`slam`; it now calls the new `bossAttackHasImpact(attack)` helper so the Gaunt's cone/circle attacks fire the same cue. Two-line change, no new dependency or protocol field.
- `client/public/art/manifest.json`, `client/public/art/actors/gaunt.png`, `client/public/art/LICENSES.md` (outside `Touches`) — explicitly expected generated outputs for the new `actor.gaunt` asset, per the brief.
- `client/public/audio/LICENSES.md` was incidentally reformatted by `fetch-assets -- --write`; it was restored byte-for-byte to its committed form and is not part of the change.

## Notes

- **Protocol bump decision:** none. All Gaunt snapshot state and attack geometry fit the existing v7 block (`PROTOCOL_VERSION = 10`); Phase 2 already maps content ids onto existing wire kinds, and the client now consumes that mapping generically.
- **Sprite:** Tiny Creatures `tiny-creatures/Tiles/tile_0167.png` (dark red-eyed gargoyle), pinned at `actor.gaunt` / `actors/gaunt.png`. It is distinct from the Warden knight (`Tiles/tile_0097.png`) and from every existing enemy tile; no phase-1 fallback was needed.
- **Fetch outcome:** network fetch succeeded; `--write` and `--check` both verified 58 art assets, and the manifest hash of the copied tile is recorded in `client/public/art/manifest.json`.
- No existing test broke, so no test file was edited (Phase 4 owns test work).

## Primary verification

- **Command:** `bun check -b && bun lint && bun fmt --check && bun run build` (plus `bun run fetch-assets:check`)
- **Exit code:** 0
- **Result:** verified — typecheck (247 files), lint, format (273 files), client+server build, and 58-asset art manifest check all green. Deterministic guard `ok: true`, tree clean, no state/secret violations, `can_squash: true`; outside-Touches files are the pre-authorized generated art outputs and the reported two-line `boss-controller.ts` SFX deviation. Phase squashed to checkpoint `bd6d8be`.
