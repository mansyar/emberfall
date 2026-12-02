# Phase 3 Verification — Embers, Dawn, and Upgrade Loadouts

| Field | Value |
|---|---|
| Track | `20261202-m1b-night-loop` |
| Phase | 3 — Embers, Dawn, and Upgrade Loadouts |
| Date | 2026-12-03 |
| Branch | `feat/20261202-m1b-night-loop` |
| Base | `3572822` |
| Head | `3572822..HEAD` (agent commits plus the primary revive fix; checkpoint recorded in plan) |
| Result | **verified** — `bun run verify` and `bun run test:integration` both exit 0 |

## Goal

Kills feed pity-based ember drops that players carry and deposit at the fire; downed
players lose the carry. Dawn clears the field, heals and revives, and opens a private
three-card offer per player. The server owns offers, picks, stack limits, catch-up
picks, and the resulting loadout stats; the wire only exposes a player's tag.

## Commits

| Task | Commit | Summary |
|---|---|---|
| P3.T1–P3.T4 | `299af89` | `feat(server): drop embers and serve private dawn loadouts` |
| P3.T5 | `0d9aa39` | `test(server): cover embers, dawn offers, stacking, and catch-up` |

T1–T4 share one commit because ember drops, dawn bookkeeping, offers, and stat
caps interleave inside `server/src/sim/world.ts`; any split would leave the world
temporarily inconsistent (for example a pick path with no offer). T5 is the unit and
integration suite, authored first and kept as its own commit.

Diff against `3572822`: 15 files, +1557 / −39, limited to
`shared/src/protocol.ts` (wire HP cap), `server/src/sim/**`, `server/src/server.ts`,
the named unit/integration suites, two client files for the base-HP split (see
Deviations), and this file. No content, codec layout, protocol version, dependency,
lockfile, plan, metadata, spec, or docs change.

## Commands

| Command | Exit | Notes |
|---|---|---|
| `bun run verify` | **0** | 87 files typechecked, oxlint clean, 104 files formatted, 34 test files / 458 tests, Vite client + server bundle built |
| `bun run test:integration` | **0** | 8 files, 64 tests, 6.19 s |
| `bun run test:coverage` | 0 | statements 95.71 %, branches 89.74 %, functions 98.43 %, lines 95.61 %; new code: `embers.ts` 100 / 91.66 / 100 / 100, `loadout.ts` 96.15 / 90.47 / 100 / 95.89, `world.ts` 91.24 / 83 / 98.41 / 91.03 (gate 80 %) |

## Implementation notes

- **Embers (`server/src/sim/embers.ts`)** — pure functions. `emberWeightForKill` is
  1 for most kills and 0.5 for a Swarmling; pity counts kills since the last drop
  and the threshold is `EMBER.pityKills`, lowered to `EMBER.pityKillsLowFire` while
  fire HP is below `EMBER.lowFirePercent` of max. `awardKillEmbers` returns the
  integer number of drops. `pickupEmbers` takes the nearest dropped embers within
  `pickupRadiusPx` up to `carryCap`. `depositEmbers` heals `healPerEmber` per carried
  ember while within `depositRadiusPx` of the fire, clamped to fire max.
- **Loadouts (`server/src/sim/loadout.ts`)** — `BASE_PLAYER_MAX_HP = 100`,
  `BASE_PLAYER_MOVE_SPEED = 150`, `OFFER_SIZE = 3`. `buildOffer` filters to cards
  below max stacks, guarantees at least one card whose tag the player already owns,
  then fills the remainder deterministically; duplicates are allowed when fewer than
  three cards are valid. `pickFromOffer` validates presence, max stacks, and the pick
  budget. `autoPickCard` prefers the offered card whose tag the player has stacked
  most, then the highest stack count, then offer order. `statsFor` delegates to
  `computeStats`; `loadoutCards` returns every owned card with its stack count.
- **World wiring (`server/src/sim/world.ts`)** — `PlayerCombatState` gained
  `embers`, `emberPity`, `loadout`, `tag`, `offer`, `picksRemaining`, `bankedPicks`,
  `ready`; `WorldState` gained `droppedEmbers`, `nextEmberId`, `offersIssued`.
  `acceptHit` caps damage at the shooter's loadout damage multiplied by the Night
  Eyes outside-light multiplier (with a `1e-6` tolerance) and awards a drop on kill
  at the enemy's death position with its kind. `applyReport` drops the carry only on
  the not-downed → downed transition, never picks up while downed, and immediately
  auto-deposits after a pickup. `endNight` owes `1 + bankedPicks`, clears the offer,
  resets `ready`, and clears `offersIssued`; `beginDawnOffer`, `pickCard`,
  `setPlayerReady`, `autoPickPending`, `allPlayersReady`, and `grantCatchUp
  (min(3, floor(night/2)))` implement the dawn protocol. Dawn expiry auto-picks every
  pending offer before `startNextNight`.
- **Server (`server/src/server.ts`)** — offers and loadouts are sent per socket (never
  broadcast). `pick` and `ready` reject another player's id and bad picks with
  `invalid_message`. Each tick resolves pending auto-picks just before dawn closes,
  then after `stepWorld` issues one offer per connected player once per dawn
  (`offersIssued`). Joins during dawn receive their offer immediately; night joins
  bank catch-up picks. Snapshots now carry real per-player embers/tag and the ground
  ember list.
- **Protocol (`shared/src/protocol.ts`)** — `MAX_HP = 200` (100 base + three 20 HP
  stacks with headroom). `BASE_MAX_HP = 100` was added alongside it so the client's
  own full-health baseline does not follow the wire cap. No version, tag, or codec
  layout change.

## Acceptance criteria notes

- **AC-2 (private cards):** `tests/integration/dawn-cards.test.ts` proves each socket
  in a two-player room receives its own three-card offer with `catchUp: 0` and no
  `playerId`, that a pick answers only the picker with a private loadout, that the
  other client never receives that loadout and only sees the resulting tag in a
  snapshot, and that both clients enter night 2 only after both are ready.
- **AC-5 (embers):** `tests/unit/embers.test.ts` pins the drop weight, the five-kill
  pity, the low-fire threshold at exactly 50 %, fractional Swarmling pity, multi-drop,
  nearest-first pickup, carry cap, deposit heal/clamp, and full-fire no-op, plus the
  world rules for downed drop, no double drop, pickup+auto-deposit, and no pickup
  while downed.
- **AC-6 (offers/stacking):** `tests/unit/loadout-offers.test.ts` covers three
  distinct cards with all tags unowned, maxed exclusion, all-maxed empty offer, the
  owned-tag guarantee across seeds, duplicate fill with synthetic cards, determinism,
  pick success/existing stack/not-offered/unknown/maxed rejection, smart auto-pick
  tag preference and tie order, `statsFor` damage and max HP, and the Night Eyes
  damage ceiling.
- **AC-10 (catch-up):** unit tests prove `floor(night/2)` capped at three, banking
  during the night, immediate issue during dawn, zero before the run starts, and that
  dawn expiry auto-picks every pending offer. The integration suite joins a third
  player during night 2 and receives an offer with `catchUp >= 1`.
- **Dawn window:** `tests/unit/night.test.ts` keeps the phase-2 clock tests and adds
  owed picks on `endNight`, three-card issue only during dawn, valid/duplicate pick
  rejection, ready auto-pick, and timeout auto-pick before night 2.

## Deviations

- **Client base HP (outside the brief's allowed touches).** Raising `MAX_HP` to 200
  would have made the client treat 200 as full health (it imported `MAX_HP` for
  `FULL_HEALTH`, the HUD denominator, and the roster baseline), so a fresh player
  would have shown 100/200 and adopted server HP as a permanent half bar. The
  smallest correct fix was a shared `BASE_MAX_HP = 100` in `shared/src/protocol.ts`
  (the one shared file the brief allows) and three one-line imports/usages in
  `client/src/game/health.ts` and `client/src/main.ts`. Without it the phase would
  ship a visible product regression; the alternative of updating tests to expect a
  200 HP base would contradict the card math.
- `server/src/sim/loadout.ts` types its card pool as `readonly CardDefinition[]`
  (from `@emberfall/shared`) rather than the content `Card` type, so synthetic
  fixture cards and content cards both typecheck without casts; content `Card` is a
  structural superset.
- `tests/integration/combat-state.test.ts` now expects the spawned player at
  `BASE_MAX_HP` (100) rather than `MAX_HP`, matching the new wire-cap/base split.
- T1–T4 are one commit for the interleaving reason above.

## Primary verification

| Check | Result |
|---|---|
| `bun run verify` | exit 0 — 87 files typechecked, oxlint clean, 104 formatted, 34 files / 458 tests, client 422.17 kB + server 139.00 kB |
| `bun run test:integration` | exit 0 — 8 files / 64 tests in 6.19 s |
| Coverage | exit 0 — 95.71 % statements / 95.61 % lines; new sim files above the 80 % gate |
| Commit audit | `299af89`, `0d9aa39` — no merges, no history rewrite |
| Determinism | the sim source scan still finds no `Math.random`; offers use `world.random` |

The primary review found one semantic gap: dawn revived every downed player at 50 %
of the base 100 HP, ignoring Thicker Cloak. `endNight` now revives at 50 % of the
player's loadout max HP, and `tests/unit/night.test.ts` proves a one-stack Thicker
Cloak player revives at 60/120. The evidence wording was also corrected: the low-fire
threshold applies strictly below 50 %, and `loadoutCards` preserves insertion order
rather than sorting.
