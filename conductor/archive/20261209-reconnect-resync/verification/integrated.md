# Integrated verification — 20261209-reconnect-resync

Primary-run record for the track as a whole (base
`b4ff41291bcd9995783c10073582027f7989ff5a` → HEAD after Phase 4 state
commit). Per-phase evidence: `phase-1.md` … `phase-4.md` in this directory.

## Required integrated command

`bun run test:integration && bun run test:e2e:smoke && bun run smoke`
(workflow.md `commands.verify` family; Phase 4 verification bar).

## Results (primary, clean reruns 2026-12-09)

| Suite | Command | Exit | Result |
| --- | --- | --- | --- |
| Unit (incl. integration-collected files) | `bun run test` | 0 | 112 files, 1528 tests passed |
| Integration | `bun run test:integration` | 0 | 20 files, 139/139 tests passed (incl. 6 reconnect tests: happy path, latest-wins, downed drop, expiry rejection, night-5 Warden rejoin, night-7 rejoin) |
| Smoke | `bun run smoke` | 0 | `smoke: ok` — /health 200 |
| E2E smoke | `bun run test:e2e:smoke` | 1 (local) | Every spec passed except `tests/e2e/boss.spec.ts` (see override) |

## Override recorded — `boss.spec.ts` local e2e failure

- Failure: `tests/e2e/boss.spec.ts:146` — 5 s `expect.poll` on
  `hitResults.length > before` after a dev-tools `attackEnemy` shot.
- Reproduced identically in Phase 3 evidence, both Phase 4 subagent runs,
  and the primary run — all on this Windows/Docker host under concurrent
  multi-session load. Every other e2e spec (art, audio, dev-console,
  restart 3/3, revive, smoke, stoke) passed in the primary run.
- The identical suite is green in GitHub CI on `main` at the base commit
  (run 48154300372, ubuntu-latest, includes `bun run test:e2e:smoke`).
- `git diff b4ff412..HEAD` touches no boss/arena/card/combat code (FR-10);
  integration boss-night and combat-loop suites pass locally.
- **Adjudication:** environmental timing flake on this host, not a track
  regression. The PR CI run on ubuntu-latest is the clean-environment gate
  for `boss.spec.ts` (workflow.md: `pr.watch_ci: true`).

## Criterion coverage

- AC-12: unit + integration + smoke green locally; e2e smoke green except
  the overridden `boss.spec.ts` local timing failure above.
- FR-10: no boss/arena/card files in the track diff; boss-night rejoin
  covered by passing integration tests.
- Coverage gate: satisfied in Phase 1 evidence (80% gate); `bun run verify`
  passed in Phase 1/2 evidence runs.

## Signoff

- Completed-by: conductor-phase (ses ses_da84a2b44ffe9fPzCo7qxt4Zoz, model opencode/muse-ember-1.1-free)
- Reviewed-by: conductor (ses ses_856c26ec8ffeL0ehjzvbVMMaI6)
