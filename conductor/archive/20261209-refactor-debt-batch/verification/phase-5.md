# Phase 5 Verification — dev.ts command table (RM-27)

- Track: 20261209-refactor-debt-batch — Refactor debt batch: RM-25–RM-29
- Phase: 5 — dev.ts command table (RM-27)
- Date: 2026-12-09
- Branch: `refactor/20261209-refactor-debt-batch`
- Base commit: `3306710b65444751829df0151580d8d25f1bb368` (phase 4 checkpoint)
- Head commit (at verification): `0bf87a9` — includes `ff9aa37` (command table) and `0bf87a9` (unused-parameter prefixes); this evidence file is committed separately on top.
- Result: **verified**

## Summary

`executeDevCommand` no longer dispatches through a `switch (verb)`. Dispatch is
now a lookup in `DEV_COMMANDS`, a verb-keyed `Readonly<Record<string, DevCommand>>`
that merges the pre-existing verb-metadata table (`verb`/`usage`/`summary`, in the
original help order) with a `run` handler per verb. `helpResult()` derives both its
text output and its structured `commands` data from the same table
(`Object.values` / `Object.entries`), so help text, verb order, and exit/output
shape are unchanged. The unknown-verb result is byte-identical:
`{ ok: false, error: 'unknown_command', message: 'Unknown dev command "<verb>". Run "help" for the list.' }`.
Every former `case` body became a `<verb>Command(context, tokens)` function with
its body moved verbatim (dedented; the repo formatter `bun fmt` additionally
collapsed a few multi-line returns — behavior-identical). Internal switches inside
`setPlayerField`/`setEnemyField` and the `boss` handler's subcommand switch are
handler bodies, not verb dispatch, and were kept as-is.

Only `server/src/dev.ts` changed (`git diff <base>..HEAD --stat`: 1 file).
**Zero test-expectation changes** — no file under `tests/` was modified.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| transform | `bun .conductor/evidence/phase5-transform.mjs` | 0 | Generated the keyed table + 31 handler functions from the original metadata/switch; asserted 33 metadata verbs = 33 switch cases with equal verb sets before writing |
| format | `bun fmt server/src/dev.ts` | 0 | Formatted with the repo recipe (`bun fmt --no-script`) |
| typecheck | `bun check -b` | 0 | No type errors in 247 files |
| targeted tests | `bunx vitest run` (13 dev files: `tests/unit/dev-{inspect,parser,progression,edits-player,edits-loadout,edits-set,edits-spawn,edits-world}.test.ts`, `tests/integration/dev-console-{inspection,progression,gate,edits,boss}.test.ts`) | 0 | 13 files, 140 tests passed |
| body check | `bun .conductor/evidence/phase5-bodycheck.mjs` | 0 | Whitespace-normalized comparison of original case bodies vs new functions: all 28 regex-compared bodies identical; `state`/`cards`/`log` verified by inspection (formatter collapsed their returns) |
| full verify (1st) | `bun run verify` | 0 | check/lint/fmt/tests/build all passed (1,504 tests) but oxlint reported 7 new unused-parameter warnings in extracted handlers |
| fix | rename unused parameters to `_tokens`/`_context` in `stateCommand`, `playersCommand`, `enemiesCommand`, `cardsCommand`, `loadoutCommand`, `logCommand` | — | Removed the new warnings; signatures stay compatible with `DevCommandHandler` |
| full verify (2nd) | `bun run verify` | 0 | `bun check -b` clean (247 files), `oxlint` clean (no warnings), `bun fmt --check` clean (273 files), vitest 109 files / 1,504 tests passed, client + server build succeeded |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-5 | Verb dispatch is table-driven, reusing the existing verb-metadata table | `DEV_COMMANDS` is now `Readonly<Record<string, DevCommand>>` (`usage`/`summary`/`run`) in `server/src/dev.ts`; `executeDevCommand` does `DEV_COMMANDS[verb]?.run`; no `switch (verb)` remains. Commits `ff9aa37`, `0bf87a9` | Pass |
| AC-5 | Every prior verb, help output, and unknown-verb behavior reproduce exactly; zero test-expectation changes | Targeted dev suites: 140/140 passed with no test edits (incl. exact help verb order and `weapon` usage `'weapon <id>'` pins in `tests/unit/dev-inspect.test.ts` / `tests/unit/dev-edits-loadout.test.ts`). Full suite: 1,504/1,504 passed. `git diff <base>..HEAD --stat` shows only `server/src/dev.ts` | Pass |
| AC-5 (help) | `help` output and `data.commands` byte-identical | `helpResult()` maps the same table in the same insertion order; `dev-inspect` tests pin the verb order and non-empty usage/summary for all 33 verbs | Pass |
| AC-5 (unknown verb) | Unknown/empty verbs return `unknown_command` with the original message and never mutate | Dispatcher returns the original result object shape/text for any missing verb; covered by `dev-inspect` (`bogus`, `''`, `fly away`) and `dev-console-inspection` tests, all green | Pass |

## Verb inventory (verb → handler → table entry)

Table: `DEV_COMMANDS` in `server/src/dev.ts`, keyed by verb in this order; each
entry is `{ usage, summary, run: <handler> }`. `usage`/`summary` strings were
emitted programmatically from the original metadata table (not retyped).

| Verb | Handler | Table entry |
| --- | --- | --- |
| help | `helpResult` (pre-existing) | `DEV_COMMANDS.help.run` |
| state | `stateCommand` | `DEV_COMMANDS.state.run` |
| players | `playersCommand` | `DEV_COMMANDS.players.run` |
| enemies | `enemiesCommand` | `DEV_COMMANDS.enemies.run` |
| cards | `cardsCommand` | `DEV_COMMANDS.cards.run` |
| loadout | `loadoutCommand` | `DEV_COMMANDS.loadout.run` |
| log | `logCommand` | `DEV_COMMANDS.log.run` |
| night | `nightCommand` | `DEV_COMMANDS.night.run` |
| skip | `skipCommand` | `DEV_COMMANDS.skip.run` |
| phase | `phaseCommand` | `DEV_COMMANDS.phase.run` |
| clock | `clockCommand` | `DEV_COMMANDS.clock.run` |
| pause | `pauseCommand` | `DEV_COMMANDS.pause.run` |
| timescale | `timescaleCommand` | `DEV_COMMANDS.timescale.run` |
| spawn | `spawnCommand` | `DEV_COMMANDS.spawn.run` |
| spawnAt | `spawnAtCommand` | `DEV_COMMANDS.spawnAt.run` |
| clear | `clearCommand` | `DEV_COMMANDS.clear.run` |
| boss | `bossCommand` | `DEV_COMMANDS.boss.run` |
| set | `setField` (pre-existing) | `DEV_COMMANDS.set.run` |
| heal | `healCommand` | `DEV_COMMANDS.heal.run` |
| down | `downCommand` | `DEV_COMMANDS.down.run` |
| revive | `reviveCommand` | `DEV_COMMANDS.revive.run` |
| bleedout | `bleedoutCommand` | `DEV_COMMANDS.bleedout.run` |
| hp | `hpCommand` | `DEV_COMMANDS.hp.run` |
| teleport | `teleportCommand` | `DEV_COMMANDS.teleport.run` |
| invuln | `invulnCommand` | `DEV_COMMANDS.invuln.run` |
| card | `cardCommand` | `DEV_COMMANDS.card.run` |
| weapon | `weaponCommand` | `DEV_COMMANDS.weapon.run` |
| clearCards | `clearCardsCommand` | `DEV_COMMANDS.clearCards.run` |
| embers | `embersCommand` | `DEV_COMMANDS.embers.run` |
| collision | `collisionCommand` | `DEV_COMMANDS.collision.run` |
| seed | `seedCommand` | `DEV_COMMANDS.seed.run` |
| restart | `restartCommand` | `DEV_COMMANDS.restart.run` |
| charge | `chargeCommand` | `DEV_COMMANDS.charge.run` |

## Evidence paths

- This report: `conductor/tracks/20261209-refactor-debt-batch/verification/phase-5.md`
- Changed code: `server/src/dev.ts` (commits `ff9aa37`, `0bf87a9`)
- Scratch transform/body-check scripts (gitignored): `.conductor/evidence/phase5-transform.mjs`, `.conductor/evidence/phase5-bodycheck.mjs`
- Pinned-output tests (unmodified, all green): `tests/unit/dev-inspect.test.ts`, `tests/unit/dev-parser.test.ts`, `tests/unit/dev-progression.test.ts`, `tests/unit/dev-edits-player.test.ts`, `tests/unit/dev-edits-loadout.test.ts`, `tests/unit/dev-edits-set.test.ts`, `tests/unit/dev-edits-spawn.test.ts`, `tests/unit/dev-edits-world.test.ts`, `tests/integration/dev-console-inspection.test.ts`, `tests/integration/dev-console-progression.test.ts`, `tests/integration/dev-console-gate.test.ts`, `tests/integration/dev-console-edits.test.ts`, `tests/integration/dev-console-boss.test.ts`

## Deviations

None. All changes are inside the touched file `server/src/dev.ts`, plus this
evidence file. Zero test-expectation changes (no test file modified).

## Notes

- The old `DevCommandInfo` array type was replaced by `DevCommand`
  (`usage`, `summary`, `run`) and a `DevCommandHandler` type. Pre-change grep
  confirmed `DEV_COMMANDS`/`helpResult`/`DevCommandInfo` had no consumers outside
  `server/src/dev.ts`; `server/src/handlers.ts` imports only `devVerb`,
  `executeDevCommand`, and `parseDevFrame`, whose signatures/results are unchanged.
- The original switch listed `charge` before `restart`; the metadata/help order
  (`restart`, then `charge`) is preserved in the table so `help` output order is
  byte-identical.
- Handlers that ignore `tokens` (or both parameters, for `cards`) keep the
  `DevCommandHandler` signature with `_`-prefixed parameter names to stay
  lint-clean without changing the table contract.
- `bun run verify` was run twice; the second run (final code state) is fully
  clean: typecheck, lint (no warnings), format check, 1,504 tests, and build.
