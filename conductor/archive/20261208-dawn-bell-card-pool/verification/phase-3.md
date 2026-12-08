# Phase 3 Verification — Server Simulation — Pulse, Slow, Crits, Kind Hands, Ember Pact & Second Dawn

- **Track:** 20261208-dawn-bell-card-pool — Dawn Bell and the full ~22-card pool
- **Phase:** 3 — Server Simulation — Pulse, Slow, Crits, Kind Hands, Ember Pact & Second Dawn
- **Date:** 2026-12-08
- **Branch:** `feat/20261208-dawn-bell-card-pool`
- **Base commit:** `40393fad4dc928928fe69708b7f12ad6cac45985`
- **Head commit:** `fb558ec9c79a646dbccf56e4844923e1bb5e6f5f`
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|-------|---------|------|---------|
| repo | `bun check -b` (first reconnaissance) | 1 | `TS18048` in `server/src/sim/world.ts`: `state.shieldUntilMs` possibly undefined. |
| repo | `bun check -b` (after `?? 0` guard) | 0 | No type errors in 212 files. |
| server/unit | `bun test tests/unit/phase-3-cards.test.ts tests/unit/dev-inspect.test.ts` (first run) | 1 | 17 pass / 4 fail: boss attack fields, flow-field movement comparison, revive `bleedoutMs`, and dawn offer phase/picks preconditions. |
| server/unit | `bun test tests/unit/phase-3-cards.test.ts tests/unit/dev-inspect.test.ts` (second run) | 1 | 20 pass / 1 fail: flow-field movement comparison still non-monotonic; replaced with a direct ranged-away comparison. |
| server/unit | `bun test tests/unit/phase-3-cards.test.ts tests/unit/dev-inspect.test.ts` | 0 | 21 pass / 0 fail, 214 assertions. |
| server/integration | `bun test tests/integration/phase-3-cards.test.ts` | 0 | 4 pass / 0 fail: pulse ring to wielder + observer, slowed snapshot, revive shields, four-card offer, dev stats. |
| repo | `bun fmt server/src/sim/nights.ts tests/integration/phase-3-cards.test.ts tests/unit/phase-3-cards.test.ts` | 0 | Formatted 3 files. |
| repo | `bun run verify` (first attempt) | 1 | `bun fmt --check` reported 3 unformatted files. |
| repo | `bun run verify` (second attempt) | 1 | Typecheck/lint/format passed; 5 failures in `tests/unit/world.test.ts` from new shield fields in `freshPlayer()` and the `revivePlayer` success payload. |
| server/unit | `bun test tests/unit/world.test.ts` (after fixture update) | 0 | 92 pass / 0 fail, 304 assertions. |
| repo | `bun run verify` | 0 | Typecheck (212 files), oxlint clean, format check (238 files), 88 test files / 1,421 tests passed, client Vite build and server Bun build succeeded. |
| repo | `bun run test:coverage` | 0 | 88 files / 1,421 tests passed; statements 93.39%, branches 86.26%, functions 96.63%, lines 93.35%; all ≥80% thresholds met. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| FR-5 | Dawn Bell pulse: exact `1000 / effectiveFireRatePerSecond` cooldown, area damage, 40% enemy / 20% boss slow for 3 s refreshing, `bellPulse` to whole room | `server/src/sim/combat.ts` (`resolveBellPulse`, `applySlow`, rate guard), `server/src/sim/enemies.ts`, `server/src/sim/boss.ts`, `server/src/sim/world.ts` (`pulseLastTickAtMs`), `server/src/server.ts` (`broadcastBellPulse`) | verified |
| FR-6 | Client-rolled Ember Sight crits pass validation; Burn DoT stays non-critting | `server/src/sim/combat.ts` (`acceptHit` ceiling includes `stats.critMultiplier`; Burn stays server-applied flat damage) | verified |
| FR-7 / AC-6 | Kind Hands additive revive speed and 5 s 25% max-HP overshield for reviver + revived | `server/src/sim/revive.ts` (`reviveSpeedMultiplier`, shield grant), `server/src/sim/world.ts` (shield mirror/expiry), `server/src/server.ts` (revive message shield fields); client absorption/decay is Phase 4 per plan | verified (server) |
| FR-9 | Ember Pact clamps max HP ≥10 and current HP on pick | `server/src/sim/nights.ts` (`applyPickedCard` clamps `state.hp`), `shared/src/loadout.ts` (`Math.max(10, ...)` from prior phase) | verified |
| FR-10 / AC-8 | Second Dawn yields 4 cards with max-stack/owned-weapon exclusions, tag guarantee and exhaustion fallback | `server/src/sim/loadout.ts` (`buildOffer(..., size)`), `server/src/sim/nights.ts` (`beginDawnOffer`), `tests/unit/phase-3-cards.test.ts`, `tests/integration/phase-3-cards.test.ts` | verified |
| FR-12 | Dev Console `card <id>` / `loadout` work for all 22 cards and expose recomputed stats | `server/src/dev.ts` (`card`, `loadout` with `stats`), `tests/unit/phase-3-cards.test.ts` (all 22 card ids), `tests/unit/dev-inspect.test.ts`, `tests/integration/phase-3-cards.test.ts` | verified |
| AC-4 | Pulse damage/slow/cooldown/broadcast and self + ally healing payload verified | `tests/unit/phase-3-cards.test.ts` (radius/damage/payload, slow refresh, exact cooldown with Quick Hands and light bonus, restart clearing, boss slow without windup changes), `tests/integration/phase-3-cards.test.ts` (`bellPulse` to wielder and observer) | verified |
| AC-5 | Crits multiply direct/chain/pulse hits and pass validation; Burn never crits | `tests/unit/phase-3-cards.test.ts` (crit ceiling accept/reject, flat Burn), `tests/unit/loadout-offers.test.ts` (Night Eyes ceiling) | verified |
| NFR-3 | New `shared/` and `server/` code meets ≥80% coverage gate | `bun run test:coverage`: server/sim combat 94.44%, enemies 93.88%, boss 91.78%, revive 94.28%, loadout 96.20%, nights 90.26%, world 96.61%; shared/src 98.49%; global 93.39/86.26/96.63/93.35% | verified |

## Evidence paths

- `server/src/sim/combat.ts` — `applySlow`, `circleContains`, `resolveBellPulse`, crit-aware `acceptHit`.
- `server/src/sim/world-types.ts` — optional player shield, enemy/boss slow timers, `PulseTickResult`, `pulseLastTickAtMs`, `ReviveOutcome` shield fields, `StateReport.shield`.
- `server/src/sim/world-helpers.ts` — initializes player `shield`/`shieldUntilMs`.
- `server/src/sim/world.ts` — pulse map lifecycle, shield report mirror and expiry, barrel exports, downing clears shield.
- `server/src/sim/enemies.ts` — slow-scaled movement and per-tick slow expiry.
- `server/src/sim/boss.ts` — slow-scaled march, expiry at top of `advanceBoss` with attack timing untouched.
- `server/src/sim/revive.ts` — additive `reviveSpeedMultiplier` and Kind Hands overshield grant.
- `server/src/sim/loadout.ts` — variable-size `buildOffer` with unchanged exclusions/synergy/fallback.
- `server/src/sim/nights.ts` — `OFFER_SIZE + extraDawnChoices` offer and Ember Pact HP clamp.
- `server/src/dev.ts` — `card` support and `loadout` stats surfacing.
- `server/src/server.ts` — real snapshot `slowed`/`shield`, `bellPulse` broadcast to all room sockets including wielder, revive shield wire values (deviation).
- `tests/unit/phase-3-cards.test.ts` — 21 tests covering P3.T1–P3.T4 simulation behavior.
- `tests/integration/phase-3-cards.test.ts` — 4 wire tests covering pulse broadcast, slowed snapshots, revive shields, four-card offers, dev stats.
- `tests/unit/world.test.ts`, `tests/unit/dev-inspect.test.ts` — fixtures/expectations updated for new shield fields and dev stats.

## Deviations

| File | Reason |
|------|--------|
| `server/src/server.ts` | Not listed in the phase `Touches`, but it is the sole producer of snapshots, `shot`/`revive` handlers and room broadcasts. Minimal changes: authoritative `slowed`/`shield` snapshot values, `bellPulse` fan-out to every room socket (including the wielder), and real revive shield payloads. Commits `a50abfd` (pulse/slow/shield wire wiring) and part of the same commit for revive wire values. |

## Notes

- Task commits (conventional, no amends): `a50abfd` — `feat(sim): add Dawn Bell pulse, slow timers, and crit validation`; `f6f8766` — `feat(revive): add additive Kind Hands speed and overshields`; `1175a44` — `feat(cards): widen Second Dawn offers and clamp Ember Pact`; `fb558ec` — `test(cards): cover phase 3 pulse, crit, revive, and offers`. P3.T1 and P3.T2 share `a50abfd` because both changed `combat.ts`.
- This evidence file is intentionally left uncommitted for the primary Conductor state commit, as allowed by the brief.
- Slow is movement-only: `advanceBoss` drains its timer before any attack branch but never touches `attackStartedAtMs`, `attackImpactMs`, `attackUntilMs`, or telegraph state.
- Pulse damage uses server-authoritative scaling (inside-light vs outside-light and Last Ember); weak-point doubling stays in `applyResolvedDamage`. No client-side pulse resolution was added.
- The pulse ring is broadcast instead of a `shotEvent`; it reaches the wielder so self-heal VFX and ally healing stay consistent. Server HP is not directly mutated by the pulse (client owns HP), while the heal payload is authoritative.
- Ember Pact HP clamp is placed in `applyPickedCard`, the single mutation path for both dawn picks and dev `card` grants.
- `bun run verify` was run exactly three times; the first two failures were formatting and stale fixture expectations, both fixed, and the third passed. No verification command was backgrounded.
- No plan, spec, metadata, track registry, review, PR, or product documentation files were modified. No subagents, user questions, web access, git push/merge/rebase/reset/clean/switch/checkout/tag/stash were used.

## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0`
- **Summary:** Independently verified typecheck (212 files), oxlint (0 warnings, 0 errors), format check (238 files), Vitest (88 test files, 1,421 tests passed), client Vite build, and server Bun build.
- **Deviations reviewed:** Accepted minimal wire/snapshot/broadcast wiring in `server/src/server.ts`.
- **Result:** verified (checkpoint `cefa594`)
