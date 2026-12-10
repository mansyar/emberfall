# Phase 1 Verification — Gaunt Content Definition

- **Track:** `20261209-the-gaunt-second-boss` — The Gaunt: second boss and its night-7 fight
- **Phase:** 1 — Gaunt Content Definition
- **Date:** 2026-12-09
- **Branch:** `t3/c75a1ee4`
- **Base commit:** `63097a83cdb4aaeee25e96a9f741d7b35e4ccea6`
- **Head commit:** `f14fa36` (implementation + tests; this evidence file is committed after it)
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Setup | `bun install --frozen-lockfile` | 0 | Restored workspace dependencies (vitest was absent in the fresh worktree); lockfile unchanged. |
| Content / unit | `bun run test` | 0 | 109 test files, 1513 tests passed (brief verification command, run synchronously). |
| Typecheck | `bun check -b` (via `bun run verify`) | 0 | No type errors in 247 files. |
| Lint | `bun lint` (via `bun run verify`) | 0 | oxlint clean. |
| Format | `bun fmt --check` (via `bun run verify`) | 0 | All 273 files formatted. |
| Build | `bun run build` (via `bun run verify`) | 0 | Vite client bundle and Bun server bundle built. |
| Full gate | `bun run verify` | 0 | `bun check -b && bun lint && bun fmt --check && bun run test && bun run build` all green. |

`bun run test` was first attempted before dependency installation and failed with `bun: command not found: vitest`; installing the existing lockfile dependencies (no lockfile changes) made the exact brief command pass. An intermediate `bun run verify` run exposed nine TS2454 errors in `server/src/sim/boss.ts` caused by the newly expanded `BossAttack` union; the minimal non-exhaustive-switch guard documented below resolved them. The final `bun run verify` exit code was 0.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-1 | A strictly-validated Gaunt boss definition exists in content | `content/src/bosses.ts` exports `GAUNT` (`id: 'gaunt'`, `kind: 7`, distinct from Warden `kind: 6` and enemy kinds 1–5); `content/src/index.ts` registers it in the validated `CONTENT.bosses`; `boss.test.ts` asserts identity, bundle lookups and night-7 spawn | done |
| FR-9 | Two-phase contract carried as data | `content/src/bosses.ts`: `phase2AtPct: 0.6`, `phase2SpeedPct: 0.3` (Warden parity), `enrage: { atMs: 120000, cooldownPct: 0.25 }`; attacks `reaping_sweep` (wide cone 140°, phases 1–2), `grave_slam` (single circle, phases 1–2), `triple_grave` (`circles: 3`, `phase: 2`, `intervalMs: 350`); tests assert all values | done |
| P1.T1.1 | Pick sprite/manifest entry and unique boss id/kind | `kind: 7` verified free against enemy kinds 1–5 and Warden 6; distinct pinned silhouette selected: `enemy.brute` → `tiny-creatures/Tiles/tile_0126.png` (interim; see deviations/notes) | done |
| P1.T1.2 | Encode HP scaling, threshold, speeds, attacks/cooldowns as tuning constants | `hpBase: 1800`, `hpPerExtraPlayerPct: 0.5` (`bossHpForPlayers` → 1800/2700/3600/4500), `speed: 42`, per-attack `cooldownMs` 3500/6000/9000; no runtime logic added | done |
| FR-2 / P1.T2.1 | Night 7 references the Gaunt | `content/src/nights.ts` night 7 gets `bossId: 'gaunt'`; `boss.test.ts` spawns the Gaunt via `jumpToNight(world, 7)` and asserts kind 7 / HP 1800 / warning state | done |
| P1.T2.2 | Validation rejects duplicate boss ids/kinds and invalid night references | `boss.test.ts` `boss content validation` suite: duplicate ids → `/boss ids/`, duplicate kinds → `/boss kinds/`, unknown night boss → `/night boss/`, incomplete/duplicate attack set → `/attacks/`; all 1513 tests pass | done |
| Strict content validation | Schema stays strict while admitting the new boss | `bossSchema` remains one `z.strictObject`; discriminated attack union expanded to seven shapes; `.length(4)` replaced with `.min(1)` plus an allowed-attack-set refine (Warden set or Gaunt set, exact membership and length) so no boss may mix or omit attacks | done |
| Verification gate | Brief verification command | `bun run test` exit 0; `bun run verify` exit 0 | done |

## Evidence paths

- `content/src/bosses.ts` — GAUNT definition and tuning constants
- `content/src/schemas.ts` — allowed attack sets, three new attack schemas, validation refine
- `content/src/nights.ts` — night-7 boss marker
- `content/src/index.ts` — GAUNT registered/exported in the validated bundle
- `server/src/sim/boss.ts` — non-exhaustive-switch guard for expanded attack union
- `tests/unit/boss.test.ts` — Gaunt definition, spawn, bundle and validation tests
- `tests/unit/content-bosses.test.ts` — updated night/bundle assertions
- Commits: `3a15656` (implementation), `f14fa36` (tests)

## Deviations

| File | Reason |
|---|---|
| `content/src/index.ts` | Required to register `GAUNT` in the validated `CONTENT.bosses` and expose `bossById`/`bossByKind`; without it night 7's `bossId: 'gaunt'` fails `validateContent` at module load. |
| `tests/unit/content-bosses.test.ts` | Existing assertions locked `BOSSES` to `[WARDEN]` and boss nights to night 5 only; minimally updated for the two-boss bundle and night-7 marker. |
| `server/src/sim/boss.ts` | Added `default: return false;` to `switch (attack.id)` in `startBossAttack`. Expanding the `BossAttack` union otherwise leaves five variables unassigned (TS2454). New attack ids are content-only in Phase 1, so an unrecognized wire kind must be a no-op. |
| `scripts/fetch-assets.ts` | No dedicated `actor.gaunt` manifest entry is pinned. Per the brief, not edited here; Phase 3 must pin a dedicated gaunt entry if a unique asset is required. |

## Notes

- Sprite choice: the already-pinned `enemy.brute` silhouette (`tiny-creatures/Tiles/tile_0126.png`) is a distinct heavy figure from the Warden's `actor.warden` (`Tiles/tile_0097.png`) and is available in the current asset pipeline. Phase 1 is data-only, so no `client/` or manifest edit was made; `client/src/game/boss.ts`'s kind→sprite map and a dedicated manifest entry are Phase 3 work.
- The three Gaunt attack ids are content strings only. `shared/src/protocol.ts` (`BOSS_ATTACK_KIND`, codec max 4) was deliberately left untouched — protocol/simulation carriage belongs to Phase 3. The server guard ensures the new ids cannot start an attack through the old wire-kind path.
- No new runtime dependencies, no lockfile modifications, no product/design decisions beyond the spec's binding assumptions; all tuning numbers are data mirroring Warden magnitude.

## Primary verification

- `bun run test` — exit 0 (109 files, 1513 tests).
- `bun run verify` (typecheck, lint, format check, tests, build) — exit 0.
- Guard: working tree clean; no state/secret violations; 3 outside-Touches files all reported deviations (smallest necessary, accepted); squash executed to checkpoint `92b593b`.
