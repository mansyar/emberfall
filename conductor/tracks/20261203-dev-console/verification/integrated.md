# Integrated Verification — Dev Console

- **Track:** `20261203-dev-console`
- **Branch:** `chore/20261203-dev-console`
- **Base:** `main` @ `9f5f9613580f41be2f8507d76f642f1665ffd03a`
- **Code/evidence head:** `d1d7ed2` (code tree unchanged since `351f98b`)
- **Date:** 2026-12-03

## Layers

| Layer               | Command                        | Result                                                                                         |
| ------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------- |
| Static + unit       | `bun run verify`               | exit 0 — 119 files typechecked, oxlint clean, 138 files formatted, 52 files / 635 tests, builds |
| Integration         | `bun run test:integration`     | exit 0 — 10 files / 84 tests                                                                   |
| Coverage            | `bun run test:coverage`        | exit 0 — 95.18% stmts / 89.42% branch / 97.51% funcs / 95.08% lines; `server/src/dev.ts` 94.18% lines |
| Container build     | `docker build -t emberfall:test .` | exit 0 — `sha256:e7c40442c451fa7abf63eed322d48912308c0af0badc42a6372f5e9740f7eaf5`        |
| Container smoke     | `bun run smoke:container`      | exit 0 — `/health` 200 and client served on host port 32776                                   |
| Container E2E       | `bun run test:e2e:smoke`       | exit 0 — 2 passed (40.5 s): dev-console 20.1 s, smoke 18.7 s                                   |

The container image runs with `DEV_TOOLS=1` for the dev spec only; the production-gate
integration case proves that with the variable unset a valid dev text frame still gets the
unchanged `protocol_error` ("Frames must be binary.") and has no effect.

## Requirement trace

| Requirement | Status  | Evidence                                                                 |
| ----------- | ------- | ------------------------------------------------------------------------ |
| FR-1        | covered | `server/src/server.ts` `devTools` gate; `tests/integration/dev-console.test.ts` gate cases |
| FR-2        | covered | `server/src/dev.ts` `DEV_FRAME_MAX_BYTES`; text transport on `/ws`, no protocol change |
| FR-3        | covered | attribution in `DevContext`; unjoined and malformed integration cases    |
| FR-4        | covered | `help`/`state`/`players`/`enemies`/`cards`/`loadout` in `dev.ts`; `dev-inspect.test.ts` |
| FR-5        | covered | `night`/`skip`/`phase`/`clock`/`pause`/`timescale`; `dev-progression.test.ts` + E2E |
| FR-6        | covered | `spawn`/`spawnAt`/`clear`/`set`; `boss` returns unsupported; `dev-edits.test.ts` |
| FR-7        | covered | `heal`/`down`/`revive`/`hp`/`teleport`/`invuln`; `dev-edits.test.ts`, two-client invuln E2E path |
| FR-8        | covered | `card`/`clearCards`/`embers`; stack limits; loadouts pushed after edits  |
| FR-9        | covered | `collision` on reported movement; reported by `state`                   |
| FR-10       | covered | `seed`/`restart` determinism; `dev-edits.test.ts`                        |
| FR-11       | covered | `DevLog` cap 50, accepted and rejected entries; `log` verb               |
| FR-12       | covered | `?dev=1` overlay, history/autocomplete, `window.__emberfallDebug.dev()`; 34 client unit tests |
| FR-13       | covered | allowlisted verb table only; no eval/import/shell/filesystem path        |
| NFR-1       | covered | gate-off regression test; production behavior unchanged                  |
| NFR-2       | covered | structured errors for malformed/oversized/unknown/out-of-range/unjoined  |
| NFR-3       | covered | no binary protocol or `PROTOCOL_VERSION` change; v3 tests unchanged      |
| NFR-4       | covered | command results under 250 ms in integration; E2E observes HUD within 2 s |
| NFR-5       | covered | 50-entry log, 100-command history, 4096-byte frame cap                   |
| NFR-6       | covered | coverage gate above 80%; `server/src/dev.ts` 94.18% lines                |
| NFR-7       | covered | no persistence; dev state is process-local                               |
| NFR-8       | covered | README `## Dev Console`; workflow `### Dev Console`                      |
| AC-1        | pass    | production-gate integration case                                         |
| AC-2        | pass    | inspection unit and integration cases                                    |
| AC-3        | pass    | progression unit tests; two-client night-4 E2E                           |
| AC-4        | pass    | entity edit tests; `boss` unsupported message                            |
| AC-5        | pass    | player edit tests; invulnerability dev event                             |
| AC-6        | pass    | card grant/clear/ember tests and loadout push                            |
| AC-7        | pass    | collision/seed/restart tests and `state` reporting                       |
| AC-8        | pass    | client unit tests plus browser overlay proof (Phase 4)                   |
| AC-9        | pass    | error-path cases; tick keeps running                                     |
| AC-10       | pass    | `tests/e2e/dev-console.spec.ts` in the built container                   |
| AC-11       | pass    | every layer above exits 0                                                |

## Deviations and known limits

- **Enemy HP wire bound (latent M1b bug).** `MAX_HP = 200` was applied to enemy HP and
  `hitResult.enemyHp`; a scaled Brute at night 4 with two players has ~209.92 HP, so the
  snapshot encode threw and clients froze. `shared/src/codec.ts` now separates the player
  cap from `MAX_ENEMY_MAX_HP = 10_000`; protocol tests cover 600 HP round-trips and 10,001
  rejection.
- **E2E context leak.** The dev spec originally left two WebGL contexts open, starving the
  smoke spec's renderer. Both specs now preload both pages, create rooms without a second
  navigation, close dev contexts at the end, and use a 60 s timeout.
- `timescale` scales simulated `dtMs` and phase clocks; absolute `nowMs`-based enemy timers
  (contact, fuse, glob lifetime) stay wall-clock. Acceptable for a dev tool.
- `boss` intentionally returns an unsupported error until M2.
- Dev commands are trusted: any joined player in a dev-enabled room may command. The tool
  is never enabled in production.
