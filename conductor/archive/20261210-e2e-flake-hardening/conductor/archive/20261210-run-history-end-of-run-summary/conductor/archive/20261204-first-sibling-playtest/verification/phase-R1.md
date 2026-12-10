# Phase R1 verification: Review Fixes

Range `54ed267..0feea7e` on branch `chore/20261204-first-sibling-playtest`.
Commits: `3a7e449` (F2-F10), `0feea7e` (F1, night 4).

## Findings

| ID | Severity | Resolution | Evidence |
| --- | --- | --- | --- |
| F1 | High | Host supplied the defeat night (4) and an approximate five-minute duration; clock times were not noted and the log says so. Stage 4 reached, fire out at 0. | `docs/playtest/session-1/log.md` Header + Nights row 4; `findings.md` AC-3/AC-4 |
| F2 | Medium | Findings header now states session, date, build, player count, outcome; deploy proof table added; full AC-1–AC-10 table added. | `findings.md` § header + Acceptance evidence |
| F3 | Medium | Restarts section states none and why; drops section states none observed. | `log.md` § Restarts, § Drops |
| F4 | Medium | RM-1 `depends_on` cleared in the roadmap table. | `conductor/roadmap.md` RM-1 row |
| F5 | Medium | F2 fix shape names GDD D04 and §5.4 as superseded and requires a GDD delta inside RM-12. | `findings.md` F2 fix shape |
| F6 | Medium | Projectile citation corrected to `render/combat.ts:555-570` and `weapons.ts:10` with the 3 px core / 8 px sprite detail. | `findings.md` F2 evidence |
| F7 | Medium | Deploy proof records that `DEV_TOOLS` is unset, the server defaults it off (`server/src/server.ts:143`), and dev frames are rejected (`tests/integration/dev-console.test.ts:636`). | `findings.md` Deploy proof |
| F8 | Low | VFX spawn range corrected to 0.35–0.9 with the four group line numbers. | `findings.md` F3 evidence |
| F9 | Low | Grep claim replaced with "the only restart control", naming the dev-console match. | `findings.md` F1 evidence |
| F10 | Low | Phase-1 evidence commit ids replaced with the squashed `56b70d3`. | `verification/phase-1.md` |

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `bun fmt --check` | 0 | 168 files formatted |
| `bun run verify` | 0 | typecheck, lint, 863 unit tests, client + server builds |

## Notes

- F1 could not be resolved from artefacts: only the host knows the night and the
  clock. The host answered "Night 4 ... forgot the start time and end time ...
  about 5 minutes". The log therefore records the duration as an estimate and
  states that clock times were not recorded, rather than inventing them.
- The five-minute, night-4 defeat is itself a finding for RM-7/RM-11 (a first
  run reaches night 4 quickly and the fire goes out there); it is recorded in
  `findings.md` Gate status and not treated as passing either product gate.
- No app code, README, or CI configuration was touched.
