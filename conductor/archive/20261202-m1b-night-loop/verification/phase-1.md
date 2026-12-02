# Phase 1 Verification — Protocol v3, Night Content, and Modifier Math

| Field | Value |
|---|---|
| Track | `20261202-m1b-night-loop` |
| Phase | 1 — Protocol v3, Night Content, and Modifier Math |
| Date | 2026-12-02 |
| Branch | `feat/20261202-m1b-night-loop` |
| Base | `88ab65f` |
| Head | `fb9302a` |
| Result | **verified** — `bun run verify` exits 0; E2E environmental failure noted below |

## Goal

The v3 wire, the expanded content bundle, and the pure shared modifier/light/seeding
math exist and validate. No gameplay behavior change: the server still runs the M1a
night-one fight; `server/src/server.ts` and `client/src/net/connection.ts` changed
only enough to satisfy the new required fields.

## Commits

| Task | Commit | Summary |
|---|---|---|
| P1.T2 | `98ca785` | `feat(content): add night table, trash roster, cards, and ember/light tuning` |
| P1.T1 | `4b822b8` | `feat(protocol): bump to v3 with night, ember, projectile, and loadout state` (includes the P1.T5 compile-only server/client adaptation, so the tree stays green at this commit) |
| P1.T3 | `0d82a8d` | `feat(shared): resolve loadout modifiers, light geometry, and seeded derivation` |
| P1.T4 | `fb9302a` | `test(unit): cover loadout stacking, light boundaries, and seeded helpers` |

Files changed against `88ab65f`: 21 files, +1967 / −56 (see `git diff --stat 88ab65f`).

## Commands

| Command | Exit | Notes |
|---|---|---|
| `bun check -b` | 0 | no type errors in 76 files |
| `bun lint` (`oxlint`) | 0 | clean |
| `bun fmt --check` | 0 | all 93 files formatted |
| `bun run test` (`vitest run`) | 0 | 27 files, 373 tests passed |
| `bun run build` | 0 | Vite client + `bun build` server |
| `bun run verify` | **0** | typecheck → lint → format → unit → build |
| `bun run test:coverage` | 0 | statements 97.90 %, branches 93.82 %, functions 98.57 %, lines 97.86 % (gate 80 %) |
| `bun run test:e2e` | 1 | environmental: the process already serving `127.0.0.1:3000` predates the v3 wire, so `createRoom` never reaches the playfield. `playwright.config.ts` has no `webServer`, so the spec needs a server started from this branch. Not part of the phase brief's verification command. |

## Acceptance criteria notes

- **AC-11 (protocol version rejection):** `tests/unit/protocol.test.ts` mutates a v3
  frame's version byte to 2 and asserts `decodeMessage` returns
  `{ ok: false, error.code: 'version_mismatch' }`; the same suite round-trips every
  v3 message so the running server keeps serving v3 peers. Snapshot caps are proven
  at `MAX_ENEMIES` 40, `MAX_EMBERS` 24, and `MAX_PROJECTILES` 24, and one-over-cap
  frames fail closed.
- **AC-13 (seeding helpers):** `tests/unit/seeding.test.ts` proves `deriveSeed` is
  stable per `(seed, parts)`, separates room-seed parts (`offers` vs `spawns`),
  keeps part order significant, stays uint32, and drives identical `createRng`
  sequences. `pickIndex` returns −1 for empty input and maps `[0,1)` onto
  `[0, length)`. `shuffle` is a deterministic, non-mutating permutation.
- **FR-1/FR-14 (wire):** snapshot carries `night`, `phase`, `remainingMs`,
  `lightRadius`, dropped `embers`, enemy `projectiles`, per-player `embers`/`tag`.
  `pick`/`ready` client messages and private `offer`/`loadout` server messages are
  added with ranges: night 1..10, phase 0..3, tag 0..4, carried 0..3, card stacks
  0..255, `catchUp` 0..3, non-empty card ids, positive finite light radius on
  encode, non-negative on decode.
- **FR-3/FR-7 (content):** the shipped bundle validates; ten nights with locked
  durations and pulse points; five enemies with unique kinds, `cost`, `firstNight`,
  `fireDamage`, and behavior-conditional fields (ranged requires attack/projectile
  fields, charger requires `detonateRadiusPx` and positive `fireDamage`); eight
  cards covering all four tags with unique ids and strict modifier objects.
- **FR-7/FR-9 (math):** `computeStats` sums additive stats within a stat, applies
  `base * (1 + sumPct)` once per stat, clamps dash cooldown to 300..1400 ms, honours
  card `maxStacks`, and ignores unknown cards. `lightRadiusForNight` floors at 40 px;
  `isInsideLight` includes the boundary.
- **No behavior change:** `server/src/server.ts` populates `night: 1`,
  `phase: NIGHT_PHASE.night`, `remainingMs: 0`, `lightRadius: LIGHT.baseRadiusPx`,
  empty `embers`/`projectiles`, and per-player `embers: 0`, `tag: 0` only.
  `client/src/net/connection.ts` adds no-op `offer`/`loadout` cases; no other client
  change.

## Deviations

- Commit order is content (`98ca785`) before protocol (`4b822b8`), because
  `server/src/server.ts` imports `LIGHT` from `@emberfall/content`; ordering it this
  way keeps every commit buildable.
- The P1.T5 compile-only adaptation lands in the P1.T1 commit for the same reason.
  P1.T5's remaining deliverable (this evidence file) is the closing commit.
- During implementation one new loadout assertion was corrected (three stacked
  regen points, not four) before committing; the implementation was not changed.
- No files outside the brief's allowed paths were touched. No dependency, lockfile,
  plan, metadata, spec, or docs change.

## Primary verification

Verified independently at code head `0853ac5`, base `88ab65f`.

| Check | Command | Result |
| --- | --- | --- |
| Static + unit + build | `bun run verify` | exit 0 — 76 files typechecked, oxlint clean, 93 files formatted, 27 test files / 373 tests, client 881 modules, server 127.27 kB |
| Integration (M0/M1a regression) | `bun run test:integration` | exit 0 — 6 files / 61 tests |

Diff audit: `88ab65f..HEAD` = 22 files, +2059/−56, limited to `shared/src/**`,
`content/src/**`, `tests/unit/**`, the evidence file, and the two compile-only
adaptations. `server/src/server.ts` only populates neutral v3 snapshot fields and
`client/src/net/connection.ts` only adds no-op `pick`/`ready`/`offer`/`loadout`
dispatch cases; no gameplay behavior changed.

Code read: `shared/src/loadout.ts` adds modifiers per stack, applies each summed
percentage once, clamps dash cooldown to 300..1400 ms, and ignores unknown cards.
`shared/src/light.ts` floors the radius at 40 px and includes the boundary.
`shared/src/seeding.ts` derives stable seeds and deterministic shuffles.

AC notes: AC-11 is proven by the v2-frame rejection test while v3 round-trips pass.
AC-13 seeding helpers are unit-proven; the two-room offer-sequence proof is Phase 5.

Manual server/E2E was not run for this phase: no gameplay behavior changed and the
phase verification is `bun run verify`; the container E2E is Phase 5's gate.
