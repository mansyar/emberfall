# Phase 5 — E2E, Docs, and Coverage

| Field | Value |
| --- | --- |
| Track | `20261203-dev-console` |
| Phase | 5 |
| Date | 2026-12-03 |
| Branch | `chore/20261203-dev-console` |
| Base | `20bf8ecce221591bac7147ec33a56f6a0949ad7c` |
| Head | `351f98b` |
| Result | verified |

## Goal

Prove the console across two real browsers in the built container, prove
production still rejects the dev channel, make the console trivially launchable
with `bun run dev:console`, document it, and gate `server/src/dev.ts` at 80%
coverage.

## Commits

| Commit | Subject |
| --- | --- |
| `6dba634` | `test(dev-console): harden the production gate regression` |
| `0240bd6` | `test(e2e): prove the dev console across two clients` |
| `a57aeb4` | `feat(scripts): add bun run dev:console launcher` |
| `437c2f1` | `style(tests): format the dev console fixtures and gate test` |
| `a0a23eb` | `chore(coverage): gate server/src/dev.ts at 80 percent` |
| `a38b3a9` | `docs(dev-console): document the launcher, commands, and safety gate` |
| `351f98b` | `fix(dev-console): allow scaled enemy hp and stabilize the e2e` |

These seven SHAs are the original phase commits. They were squashed afterward;
the phase state they describe is preserved at checkpoint `ac660be`, so use that
checkpoint when a citation needs a commit reachable from the current branch.

## Files

New:

- `tests/e2e/dev-console.spec.ts` — two-client AC-10 proof: `pause on`,
  `night 4`, `spawn brute 1`, both HUDs, Bram's `dev('state')`, `skip`, dawn on
  both tabs, and zero page/console errors. Closes both contexts explicitly so
  the next spec does not inherit two leaked WebGL pages.
- `tests/e2e/dev-fixtures.ts` — `?dev=1` room helpers, idempotent overlay open,
  command run that waits for the server result, and close.

Modified:

- `tests/e2e/run-smoke.ts` — runs the whole `tests/e2e` directory and starts the
  container with `-e DEV_TOOLS=1`; external `E2E_BASE_URL`, health wait, and
  container cleanup are unchanged.
- `tests/e2e/fixtures.ts` — `createRoom`/`joinRoom` accept `navigate: false`, so
  both browsers can load the lobby before a room exists.
- `tests/e2e/smoke.spec.ts` — preloads both pages before creating the room and
  uses the no-navigate join, closing the window where night one runs unattended
  while a second cold browser starts.
- `tests/integration/dev-console.test.ts` — explicit gate-off regression with a
  joined player, a valid dev frame, the `protocol_error` message, no text reply,
  night one still reported, and ordinary binary state afterward.
- `scripts/dev.ts` — `--dev-console` gives the server child `DEV_TOOLS=1`, starts
  Vite with `--open /?dev=1`, and prints the console URL.
- `package.json` — adds `"dev:console": "bun run scripts/dev.ts --dev-console"`.
- `README.md` — `dev:console` script row, `## Dev Console` section, and the
  container E2E note.
- `conductor/workflow.md` — launcher-first Dev Console instructions, key
  bindings, and the task-lifecycle pointer.
- `vitest.config.ts` — `server/src/dev.ts` joins the coverage include list.
- `shared/src/codec.ts`, `tests/unit/protocol.test.ts` — enemy HP uses its own
  wire cap; see the deviation below.

No change to `PROTOCOL_VERSION`, the binary layout, or normal game behavior.

## Command outcomes

| Command | Exit | Summary |
| --- | --- | --- |
| `bun run verify` | 0 | 119 files typechecked, oxlint clean, 138 files formatted, 52 test files / 635 tests, client 893 modules (445.98 kB), server 161.91 kB |
| `bun run test:integration` | 0 | 10 files / 84 tests (+1 gate regression) |
| `bun run test:coverage` | 0 | overall 95.18% stmts / 89.42% branch / 97.51% funcs / 95.08% lines; `server/src/dev.ts` 94.23 / 88.64 / 92.30 / 94.18 |
| `bun run test:e2e --list` | 0 | 2 specs discovered: `dev-console.spec.ts` and `smoke.spec.ts` |
| `docker build -t emberfall:test .` | 0 | image `sha256:e7c40442c451fa7abf63eed322d48912308c0af0badc42a6372f5e9740f7eaf5` |
| `bun run smoke:container` | 0 | `/health` 200 and the client served on host port 32769 |
| `bun run test:e2e:smoke` | 0 | two consecutive runs: dev 25.1 s / smoke 26.8 s (54.4 s total) and dev 24.2 s / smoke 21.3 s (50.6 s total) |

`server/src/dev.ts` clears the 80% gate on every metric, so no new unit tests
were needed for it and the thresholds were not lowered.

## Requirement evidence

| ID | Evidence | Status |
| --- | --- | --- |
| FR-13 | The E2E drives only documented verbs. The strengthened integration case proves that without `DEV_TOOLS` a well-formed `{"type":"dev","command":"night 4"}` frame gets `protocol_error` / "Frames must be binary.", produces no dev result, and leaves the room at night 1 with normal binary reporting intact. | pass |
| NFR-3 | `bun run verify` builds the unchanged client/server bundles; the phase diff touches tests, scripts, package metadata, README, workflow, coverage config, and the enemy-HP wire bound only. No `PROTOCOL_VERSION` change. | pass |
| NFR-6 | `vitest.config.ts` includes `server/src/dev.ts`; `bun run test:coverage` passes with 94.18% lines / 88.64% branches. Thresholds stayed at 80. | pass |
| NFR-8 | README has `## Dev Console` with the launcher, PowerShell fallback, key bindings, programmatic API, safety rules, and the E2E container note; the scripts table lists `dev:console`. `conductor/workflow.md` leads with `bun run dev:console`. | pass |
| AC-10 | `tests/e2e/dev-console.spec.ts` creates a `?dev=1` room with Aria, joins Bram, forces `pause on`, `night 4`, and `spawn brute 1` through the real overlay, asserts `Night 4` and `Enemies 1` in both HUDs, asserts Bram's `window.__emberfallDebug.dev('state')` returns night 4 with exactly one enemy, then `skip` and dawn visible on both. Passes against the built container. | pass |
| AC-11 | `bun run verify` and `bun run test:integration` pass separately; the production-gate regression is in place; both E2E specs pass in the container through `bun run test:e2e:smoke`. | pass |

## E2E spec and launch command

- Specs: `tests/e2e/dev-console.spec.ts` (60 s timeout) and
  `tests/e2e/smoke.spec.ts` (60 s timeout).
- Container command: build `emberfall:test`, then `bun run test:e2e:smoke`. The
  wrapper runs all of `tests/e2e` and starts the container with `DEV_TOOLS=1`.
- External path: `E2E_BASE_URL=http://localhost:3000 bun run test:e2e:smoke` still
  works; that server must be started with `DEV_TOOLS=1` for the dev spec.
- Local launcher: `bun run dev:console` → both dev servers, `DEV_TOOLS=1`, and
  Vite opens `http://localhost:5173/?dev=1`.

## Deviations

1. **Scaled enemy HP could not cross the wire.** The dev `spawn` command exposed
   a latent M1b bug: a Brute at night 4 with two players has
   `90 × 1.555 × 1.5 ≈ 209.92` HP, above the player `MAX_HP = 200` the codec
   used for every HP field. `assertHp` rejected the snapshot and `hitResult`
   encode, every broadcast failed, and clients froze on the last pre-spawn
   snapshot (`Enemies 0`). Fixed by adding `MAX_ENEMY_MAX_HP = 10_000` and
   dedicated `assertEnemyHp`/`readEnemyHp` for snapshot enemy HP and
   `hitResult.enemyHp`; player and fire HP keep `MAX_HP`. This is a pre-existing
   M1b defect the dev console surfaced, not a dev-console regression.
2. **E2E startup race.** The smoke spec created Aria's room before Bram's page
   loaded; on a cold container the unattended fire could end night one before
   Bram joined, which read as `Enemies 0`. Both specs now load both pages first,
   skip the second navigation, and `smoke.spec.ts` uses a 60 s timeout. The dev
   spec also closes its two manually created contexts; leaking them starved the
   next spec's software renderer and made the failure intermittent.

## Known limits

- Resolved in Phase R1: `timescale` now scales attack cooldowns, contact
  cooldowns, cinder fuses, projectile expiry, and flow-field rebuilds because
  those deadlines run on `WorldState.simTimeMs`. See `verification/phase-R1.md`.
- `boss` intentionally returns `unsupported` ("Bosses arrive in M2.").

## Primary verification

Run by the primary on 2026-12-03 after the enemy-HP and E2E fixes.

| Check | Result |
| --- | --- |
| `bun run verify` | exit 0 — 119 files typechecked, oxlint clean, 138 formatted, 52 files / 635 tests, client 893 modules, server 161.91 kB |
| `bun run test:integration` | exit 0 — 10 files / 84 tests |
| `bun run test:coverage` | exit 0 — 95.18 / 89.42 / 97.51 / 95.08; `server/src/dev.ts` 94.18% lines |
| `docker build -t emberfall:test .` | exit 0 — `sha256:e7c40442c451fa7abf63eed322d48912308c0af0badc42a6372f5e9740f7eaf5` |
| `bun run smoke:container` | exit 0 — `/health` 200, client served on port 32769 |
| `bun run test:e2e:smoke` | exit 0 twice — 54.4 s and 50.6 s total; both specs pass |
| `E2E_BASE_URL` both specs | exit 0 three consecutive runs, 35–36 s each |

Diff audit: the phase range touches the files above plus the phase evidence;
`shared/src/codec.ts` and `tests/unit/protocol.test.ts` are the only production
files outside the original `Touches`, and the plan now lists them. Working tree
was clean except untracked `.conductor/` before the evidence commit.
