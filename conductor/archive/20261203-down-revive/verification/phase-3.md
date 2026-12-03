# Phase 3 — Client Wisp and Revive Channel: verification

Track: `20261203-down-revive`
Phase base: `c1a7771a05aa9c57c0a5a32d4790187aad312d37`
Branch: `feat/20261203-down-revive`
Date: 2026-12-03

## Commands

| Command | Exit | Result |
|---|---|---|
| `bun run verify` (`bun check -b`, `bun lint`, `bun fmt --check`, `bun run test`, `bun run build`) | 0 | Typecheck clean (143 files); lint clean; 165 files formatted; 841 unit/integration tests in 64 files passed; client and server builds succeeded |
| `bun run test tests/unit/client-revive.test.ts tests/unit/client-control.test.ts tests/unit/client-health.test.ts tests/unit/client-movement.test.ts` | 0 | 49 tests in 4 files passed (focused run during the phase) |

Integration and E2E were not run: the phase brief scopes E2E to Phase 5 and this phase
does not change the wire or the server. Coverage was not run: the phase only consumes
`shared`/`server`, and the gate covers new code there.

## Acceptance criteria

| AC | Covers | Evidence | Status |
|---|---|---|---|
| AC-1 | FR-1 | `client-control.test.ts` → "lets a wisp move while actions stay blocked" (`canPlayerAct` false, `canPlayerMove` true), "freezes a spectator at zero bleedout", "slows a wisp to 40% of the base speed" (150 → 60); `client-movement.test.ts` → "steps a wisp at 60 px/s, 40% of the standing speed"; `game.ts` keeps the fire/reload/dash gates on `blocked` and moves only on `frozen` with `moveSpeedFor` | pass |
| AC-3 | FR-3 | `client-revive.test.ts` → "uses 1,500 / 1,250 / 1,000 ms for 2 / 3 / 4+ players", "emits exactly one intent at the duration and locks until release", "decays at 0.75 of the progress per second after release", "locks and decays when damage lands mid-channel", "clears the damage lock when E is released", "resets progress and re-reads the duration when the target changes", "decays without switching when the target leaves range"; `game.ts` sends `sendRevive` only when `stepRevive` returns a non-null `targetId` | pass |
| AC-5 | FR-5 | `client-revive.test.ts` → "channels 1.5x faster during Last Ember", "grants +25% damage and 1.5x revive speed while 2+ are down", "grants nothing while fewer than two are down", "counts the local player through selfDowned"; `game.ts` computes `downedCount`/`lastEmber` and applies `lastEmberDamageMultiplier` to new projectiles and `debugAttackEnemy` | pass |
| AC-6 | FR-6 | `client-control.test.ts` → "derives spectating only from a downed player at zero bleedout", "freezes a spectator at zero bleedout"; `client-health.test.ts` → "adopts the server HP and clears downed on a dawn revive, clamped to max HP", "force-revives at the granted HP, clearing downed and never returning zero"; `game.ts` adopts snapshot `bleedoutMs`, derives `frozen` from `canPlayerMove`, and leaves the dawn revive to `adoptServerHealth` | pass |

## What changed

- `control.ts`: kept `canPlayerAct` unchanged; added `isSpectating`, `canPlayerMove`, and
  `moveSpeedFor` (40% while downed).
- `health.ts`: added `reviveAt(state, hp, maxHp)` — the single force-up used by the
  `revived` message in Phase 4 — and updated the module comment: snapshots never
  resurrect; a revive event or dawn does.
- `revive.ts` (new): pure channel math — nearest target in 24 px, party-size duration,
  0.75/s release and damage decay, one intent per completion, `countDowned`, and the Last
  Ember multipliers.
- `input.ts`: `E` is tracked as held (`readInteract`) and `Q` as a one-shot
  (`consumePing`); blur clears both; the text-entry guard is unchanged.
- `game.ts`: added `bleedoutMs`, `damagedThisFrame`, and `revive` state; snapshots adopt
  the server bleedout (optimistic 20,000 ms until the down is confirmed); contact damage
  flags the frame; `debugDown` arms the bleedout; `applyRevive` resets HP/ammo/channel;
  `simulate` splits movement (`frozen`) from actions (`blocked`) and runs the channel and
  ping; `tryFire` and `debugAttackEnemy` apply the Last Ember damage multiplier.
- `debug.ts`: mirrored the new debug state/player fields.

## Deviations

None. Every change is inside the brief's Touches.

Two intentional interpretations are recorded in Notes: the channel gate includes `held`,
and `debugPlayers` exposes `bleedoutMs` on remote entries as well as the self entry.

## Commits

- `28f8f17` feat(client): add wisp and spectate control gates
- `da28bae` feat(client): add the revive force-up to health
- `f382247` feat(client): add revive channel, last ember, and E/Q input
- `035320f` feat(client): drive wisps, spectate, and revive from the game loop

## Notes

- `channeling` is `held && revive.targetId !== null`. `stepRevive` keeps `targetId` while
  progress decays after a release (so re-pressing the same target resumes instead of
  resetting), so gating fire/dash on `targetId` alone would block a standing player
  forever after one short press. Including `held` preserves the brief's intent: the
  channel blocks actions only while the key is down.
- `debugPlayers()` stamps `bleedoutMs` on every entry: the self entry uses the local
  adopted value, remote entries use the snapshot. The self entry still reflects the
  optimistic timer so E2E can assert a fresh down is not 0.
- The revive channel is gated to standing players (`held && !downed` and a null target
  while downed), so a wisp cannot start a channel the server would reject.
- `debugAttackEnemy` and `tryFire` both multiply by `lastEmberDamageMultiplier`; the
  multiplier is fixed at fire time so leaving Last Ember cannot buff an in-flight shot.
- This evidence file is intentionally left uncommitted for the primary state commit.

## Primary verification

| Check | Command | Result |
|---|---|---|
| Working tree | `git status --porcelain` | Only `.conductor/` and this evidence file; allowed. |
| Files changed | `git diff --name-only c1a7771..HEAD` | 10 files, all inside Touches; no unreported files. |
| Commits | `git log --oneline c1a7771..HEAD` | Exactly the 4 reported commits. |
| Gate | `bun run verify` | Exit 0: 143 typecheck files, lint, 165 formatted, 841 tests in 64 files, client and server builds. |
| AC-1 | `client-control.test.ts`, `client-movement.test.ts` | Wisp moves at 60 px/s and cannot act; spectator frozen. |
| AC-3 | `client-revive.test.ts` | 1,500/1,250/1,000 ms; one intent; 0.75/s decay; damage lock; release clears; target switch resets. |
| AC-5 | `client-revive.test.ts` | 1.25× damage, 1.5× speed, `countDowned` via `selfDowned`. |
| AC-6 | `client-health.test.ts`, `client-control.test.ts` | Spectate at 0; `reviveAt` clears downed at the granted HP; dawn path unchanged. |

Accepted interpretation: the action gate is `held && targetId !== null`, so a released
`E` cannot keep fire/dash blocked while the bar decays; `stepRevive` retains the target
id for resume. This is the brief's intent and is within Touches.
