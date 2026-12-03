# Integrated verification — 20261203-down-revive

Track: `Down, Bleedout, and Revive`
Branch: `feat/20261203-down-revive`
Base: `main` @ `cc3dd146468e498f35003e460b535ab52e56cfff`
Head at verification: `67db58c` (Phases 1–5 and the R1 fixes squashed; app code frozen)
Date: 2026-12-03

## Commands

| Layer | Command | Exit | Result |
|---|---|---|---|
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | 0 | 146 typecheck files; lint clean; 168 files formatted; client (904 modules) and server (120 modules) builds. |
| unit | `bun run test` | 0 | 65 files / 863 tests passed. |
| unit gate | `bun run verify` | 0 | Runs static + unit + build together; passed. |
| integration | `bun run test:integration` | 0 | 11 files / 93 tests passed. |
| e2e | `bun run test:e2e:smoke` | 0 | 6 passed (1.9 m) against `emberfall:test` `sha256:8980e9d0...`, one worker. |
| smoke | `bun run smoke` | 0 | `/health` 200 on an ephemeral port; rooms 0, players 0, uptime 0 s. |
| coverage | `bun run test:coverage` | 0 | 95.28% lines (2,043/2,144); server 94.55%, shared 98.25%. Gate is 80% for new `shared/` and `server/` code. |

## E2E detail

```text
Running 6 tests using 1 worker

  ok 1 art.spec.ts › art on: two clients load the manifest, actor and world textures, and the HUD
  ok 2 art.spec.ts › art off: two clients request no playfield art and still render the HUD
  ok 3 dev-console.spec.ts › two clients see a forced night, a forced spawn, and dawn from the dev console
  ok 4 revive.spec.ts › a downed player is revived by an ally and the summary counts the revive (25.7s)
  ok 5 revive.spec.ts › a downed player Help ping reaches both clients (10.8s)
  ok 6 smoke.spec.ts › two players share a room, see each other move, kill the same Shade, and see a downed teammate

  6 passed (1.9m)
```

The revive spec exercises the shipped build end to end: down with a live
countdown, a 1.8 s `E` hold by the ally, revive at 50% HP, restored movement,
and `Revives 1` / `Revives 0` in the defeat summary. The ping spec proves the
`Q` Help ping reaches both clients. The pre-existing room, movement, combat,
art, and dev-console specs still pass.

## Acceptance criteria coverage

| AC | Evidence |
|---|---|
| AC-1 | `tests/unit/client-control.test.ts`, `client-health.test.ts`, `client-movement.test.ts`, `client-revive.test.ts`; Phase 3 evidence. |
| AC-2 | `tests/unit/world.test.ts` bleedout drain/clamp/dawn; snapshot field in `codec.test.ts`/`snapshot-budget.test.ts`; Phase 2 evidence. |
| AC-3 | `tests/unit/client-revive.test.ts` durations, decay, interrupt, one intent; Phase 3 evidence. |
| AC-4 | `tests/integration/revive.test.ts` valid grant and the full rejection matrix; Phase 2 evidence. |
| AC-5 | `tests/unit/client-revive.test.ts` Last Ember multipliers; `tests/unit/world.test.ts` 1.25× server ceiling at 2+ down; Phase 3 and R1 evidence. |
| AC-6 | `client-health` / `client-revive` spectate and dawn restore; Phase 3 evidence. |
| AC-7 | `tests/unit/world.test.ts` all-down wipe stays green; Phase 2 evidence. |
| AC-8 | `tests/integration/revive.test.ts` reach/cooldown; `tests/unit/client-revive.test.ts` 3 s TTL; `revive.spec.ts` ping on both clients. |
| AC-9 | `tests/unit/client-revive-ui.test.ts`; `revive.spec.ts` summary assertions. |
| AC-10 | `tests/unit/protocol.test.ts`, `snapshot-budget.test.ts` (1,176 bytes); Phase 1 evidence. |
| AC-11 | `tests/unit/client-ui-art.test.ts`, `client-revive-ui.test.ts`; `art.spec.ts` still green. |
| AC-12 | `tests/unit/dev-edits.test.ts` `bleedout`; README documents it. |
| AC-13 | This file: static, unit, integration, e2e, smoke all exit 0. |

## Notes

- The Docker image was rebuilt after the R1 fixes
  (`sha256:8980e9d0...`); the earlier image served Phases 4–5.
- Deviations accepted per phase: Phase 1 `server.ts` placeholders until Phase 2
  and no-op handlers until Phase 4 (replaced); Phase 2 stale-report grace after
  a revive (found by primary verification and fixed); Phase 4 color/view-type
  substitutions; Phase 5 HP-regeneration tolerant assertion; R1 keeps the F5/F7
  fix-level evidence at the pure-helper/ordering level (no browser `Game`
  harness).
- Review round 1 found one High (Last Ember server ceiling), two Medium, and four
  Low; all seven were fixed in Phase R1 and round 2 passed with no new findings.
- No known Critical or High defects. The revive grant is server-validated and
  the bleedout clock is server-owned; movement and damage remain client-reported
  by design.
