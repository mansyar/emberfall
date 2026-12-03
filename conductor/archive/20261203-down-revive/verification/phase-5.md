# Phase 5 verification — Two-Client E2E, Docs, and Handoff

Track: `20261203-down-revive`
Phase: 5 — Two-Client E2E, Docs, and Handoff
Branch: `feat/20261203-down-revive`
Phase base: `d367fa888e21c885fb7806a01c62c3ad3b0f1cf5`

## Commands

| # | Command | Exit | Notes |
|---|---|---|---|
| 1 | `bun run verify` | 0 | typecheck, lint, fmt check, 65 test files / 857 tests, client + server build |
| 2 | `bun run test:integration` | 0 | 11 files / 93 tests |
| 3 | `bun run test:e2e:smoke` | 0 | **Run by the primary via permission handoff** against `emberfall:test` (`sha256:e65524795d2e...`): 6 passed (1.8 m), including both `revive.spec.ts` tests. Not rerun by this phase. |

## E2E specs added

`tests/e2e/revive.spec.ts` (two tests, each two contexts at 1280×720, `test.setTimeout(60_000)`):

1. `a downed player is revived by an ally and the summary counts the revive`
   - room create/join with `?dev=1`, wait for the bridge, `invulnerable()` on both
   - both rosters show two names; teleport `dev` verb acknowledged; Aria/Bram distance ≤ 20 px
   - Aria `down()` → `#downed` visible, `#downed-timer` matches `/^Bleedout \d+\.\ds$/` and decreases; Bram's snapshot says `downed: true`
   - Bram focuses the canvas, holds `e` 1 800 ms → Aria `#downed` hidden, HP ≥ 50, revive toast, both snapshots say Aria is up
   - Aria holds a movement key 300 ms → x displacement ≥ 10 px
   - both players down → `#ended` visible on both, `#ended-summary` = `Revives 1` (Bram) / `Revives 0` (Aria); no `pageerror`
2. `a downed player Help ping reaches both clients`
   - Aria down, server snapshot confirms downed, canvas focus, tap `q`
   - Aria's and Bram's `#hud-toast` both match `/needs help/` within 5 s

## E2E output (primary run, permission handoff)

```text
$ bun run tests/e2e/run-smoke.ts

Running 6 tests using 1 worker

  ok 1 tests\e2e\art.spec.ts:51:1 › art on: two clients load the manifest, actor and world textures, and the HUD (8.2s)
  ok 2 tests\e2e\art.spec.ts:108:1 › art off: two clients request no playfield art and still render the HUD (3.7s)
  ok 3 tests\e2e\dev-console.spec.ts:16:1 › two clients see a forced night, a forced spawn, and dawn from the dev console (28.6s)
  ok 4 tests\e2e\revive.spec.ts:82:1 › a downed player is revived by an ally and the summary counts the revive (26.0s)
  ok 5 tests\e2e\revive.spec.ts:197:1 › a downed player Help ping reaches both clients (10.8s)
  ok 6 tests\e2e\smoke.spec.ts:82:1 › two players share a room, see each other move, kill the same Shade, and see a downed teammate (29.3s)

  6 passed (1.8m)
```

## Acceptance criteria

| AC / FR | Result | Evidence |
|---|---|---|
| AC-13 — `verify`, `test:integration`, and the container E2E pass, including two-client down-and-revive | Pass | Command 1 exit 0, command 2 exit 0, command 3 exit 0 (6/6 container specs incl. both `revive.spec.ts` cases). |
| AC-8 — Help ping reaches all clients once; cooldown rejects a second; expires at 3 s | Pass | `tests/integration/revive.test.ts` covers reach and the 2 s cooldown; the 3 s TTL is covered by the `helpPingRemainingMs` unit test (R1, F3); container `revive.spec.ts` test 2 shows `/needs help/` on both clients. |
| FR-1 — wisp speed/light/no action/ember drop | Delivered in Phase 3 | `client/src/game/**` unit suites pass in command 1. |
| FR-2 — 20 s bleedout, half speed in light, per-snapshot time | Delivered in Phases 1–3 | `content`, codec, server, and client tests pass in command 1. |
| FR-3 — 24 px + 8 px, 1.5/1.25/1.0 s, decay, interrupt | Delivered in Phases 1–3 | `client-revive` suite passes in command 1. |
| FR-4 — server-validated revive grant at 50% max HP | Delivered in Phase 2 | `tests/integration/revive.test.ts` passes in command 2. |
| FR-5 — Last Ember damage/revive speed | Delivered in Phases 1–3; server damage ceiling fixed in R1 | `client-revive` and `world` Last Ember tests pass in command 1. |
| FR-6 — spectate at 0, dawn auto-revive | Delivered in Phase 3 | Unit suites pass in command 1. |
| FR-7 — all-down wipe preserved | Pass | Server unit/integration pass; container `revive.spec.ts` test 1 ends the run with both down and shows `#ended`. |
| FR-8 — `Q` Help ping, 2 s cooldown, 3 s TTL | Pass | Integration + client tests pass; container `revive.spec.ts` test 2 shows the ping on both clients. |
| FR-9 — revive count in the summary | Pass | `client-revive-ui` passes; container test 1 asserts `Revives 1` / `Revives 0`. |
| FR-10 — protocol v4 messages/fields | Delivered in Phase 1 | Codec/protocol tests pass in command 1. |
| FR-11 — wisp/ring art-on/art-off, reduced motion | Delivered in Phase 4 | `client-ui-art`/`client-revive-ui` pass in command 1. |
| FR-12 — `dev bleedout <0-20>` | Delivered in Phase 2; documented here | `dev-edits` tests pass; README now lists the verb. |

## Docs

- `README.md`: downed paragraph now describes the wisp (40% speed, small light, no
  attack), the 24 px `E` revive at half HP (1.5 s for two), the 20 s bleedout at
  half speed in firelight, and the `Q` Help ping. Limits drop "revive action,
  bleedout timer", keep stoke/flare and difficulty presets, and add that the
  revive grant is server-validated while movement and damage stay
  client-reported. The dev-console verb list gains `bleedout <0-20> [target]`.
- `docs/GDD.md`: §5.1 `Q` row now reads "Help ping while downed (wheel later)";
  §8 adds the server-owned bleedout clock broadcast and the server-validated
  revive grant (alive requester, downed/unexpired target, range, night); §17.3
  adds the M1b slice (Help only, `Q` tap, 2 s cooldown; wheel planned). Locked
  numbers untouched.

## Files changed

- `tests/e2e/revive.spec.ts` (new)
- `README.md`
- `docs/GDD.md`
- `conductor/tracks/20261203-down-revive/verification/phase-5.md` (this file, uncommitted)

## Commits

- `02d1a0b` test(e2e): prove two-client down, revive, and help ping
- `b1437c2` docs: reconcile revive controls, dev verb, and ping slice

These task commits were squashed into `aebb7dc` at phase acceptance.

## Deviations

- `tests/e2e/revive.spec.ts` originally accepted the personal or shared toast
  text because the burst broadcast immediately replaced the target's personal
  toast. Review F4 fixed the ordering (the target keeps its personal toast), and
  R1 tightened the assertion to `/Bram revived you — \d+ HP/`.
- The revive E2E reads HP as `≥ 50` instead of exactly 50 because light regen can
  add HP between the grant and the assertion. The exact 50% grant is covered by
  `tests/integration/revive.test.ts`.
- The movement proof picks `a` or `d` from Aria's x instead of always `d`, so a
  right-edge spawn cannot press into the arena wall.
- The wipe waits 1 200 ms after the revive so the server's 1 000 ms stale-report
  grace cannot swallow Aria's second down report.
- The spec uses the existing `tests/e2e/dev-fixtures.ts` helpers (`?dev=1`), per
  the brief's requirement that `dev()` be present.

## Notes

- `bun run test:e2e:smoke` was run by the primary through the permission handoff
  and exited 0 (6 passed); this phase did not rerun it and did not touch the
  Docker image.
- No app code, `shared/`, `content/`, `conductor` state, `plan.md`, `spec.md`, or
  metadata was touched.

## Primary verification

| Check | Command | Result |
|---|---|---|
| Working tree | `git status --porcelain` | Only `.conductor/` and this evidence file; allowed. |
| Files changed | `git log --oneline d367fa8..HEAD`; `git show --stat` | Exactly the two reported commits and 3 tracked files (`tests/e2e/revive.spec.ts`, `README.md`, `docs/GDD.md`), all inside Touches. |
| Phase gate | `bun run verify` | Exit 0: 146 typecheck files, lint, 168 files formatted, 65 files / 857 tests, client + server builds. |
| Integration | `bun run test:integration` | Exit 0: 11 files / 93 tests. |
| Container E2E | `bun run test:e2e:smoke` | Exit 0: 6 passed in 1.8 m against `emberfall:test` (`sha256:e65524795d2e...`), including both `revive.spec.ts` tests. |
| AC-13 / AC-8 | Read of `tests/e2e/revive.spec.ts` and the E2E output | The revive spec proves down → hold E → up at HP ≥ 50 → movement → `Revives 1`/`0`; the ping spec proves `/needs help/` on both clients. Cooldown is covered by the integration suite; the 3 s TTL is covered by the R1 `helpPingRemainingMs` unit test. |
| Docs | `git diff d367fa8..HEAD -- README.md docs/GDD.md` | README controls/limits/dev verbs and GDD §5.1/§8/§17.3 match shipped behavior; locked numbers unchanged. |

Accepted deviations: the revive toast was later tightened by R1/F4; HP is
asserted `≥ 50` because light regen can add HP after the grant; the movement key
is chosen from the spawn side; the wipe waits 1.2 s for the stale-report grace;
the spec uses the existing `?dev=1` fixtures.
