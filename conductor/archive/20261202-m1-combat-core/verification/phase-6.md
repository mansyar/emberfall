# Phase 6 — End-to-End Proof

| Field | Value |
|---|---|
| Track | `20261202-m1-combat-core` |
| Phase | Phase 6 — End-to-End Proof |
| Date | 2026-12-02 |
| Branch | `feat/20261202-m1-combat-core` |
| Base | `51af140` |
| Code head | `ba4c57c` (this evidence file is the following commit) |
| Result | PASS for `verify`, integration, and coverage; the container E2E is blocked in this executor |
| Tasks | P6.T1–P6.T4 complete |

## Commands

| Command | Exit | Result |
|---|---:|---|
| `bun run verify` | 0 | 61 files typechecked; oxlint clean; 78 files formatted; 21 test files / 278 tests; client 872 modules in 460 ms; server 110 modules / 115.57 KB. The whole gate finished inside a 60,000 ms tool timeout, so wall time is under 60 s (NFR-4). |
| `bun run test:integration` | 0 | 6 files / 59 tests passed in 4.04 s |
| `bun run test:coverage` | 0 | 21 files / 278 tests; 97.63% statements, 93.01% branches, 98.14% functions, 97.58% lines |
| `bun run test:e2e:smoke` | — | **Blocked**: the executor returned `permission.rejected` before Docker or Playwright ran |

### `bun run verify` breakdown

```
bun check -b            ✓ No type errors in 61 files across 1 project [144.14ms]
bun lint (oxlint)       ✓ no findings
bun fmt --check         ✓ All 78 files are formatted
vitest run              ✓ 21 files / 278 tests (13.59 s)
vite build (client)     ✓ 872 modules, built in 460 ms
bun build (server)      ✓ 110 modules, 115.57 KB
```

The full chain ran under the 60,000 ms timeout, which is the wall-clock measurement for NFR-4.

## Coverage (NFR-3)

`server/src/sim/**/*.ts` was added to `coverage.include` in `vitest.config.ts`. The 80%
thresholds and the `client/` exclusion are unchanged.

| File | Stmts | Branch | Funcs | Lines |
|---|---:|---:|---:|---:|
| All files | 97.63 | 93.01 | 98.14 | 97.58 |
| `server/src` | 96.25 | 96.96 | 92.85 | 96.20 |
| `server/src/rooms.ts` | 95.31 | 95.45 | 91.66 | 95.23 |
| `server/src/sim` | 97.02 | 90.62 | 100.00 | 96.92 |
| `server/src/sim/flow-field.ts` | 98.34 | 91.42 | 100.00 | 98.26 |
| `server/src/sim/world.ts` | 96.27 | 90.16 | 100.00 | 96.19 |
| `shared/src` | 98.36 | 94.73 | 98.18 | 98.35 |
| `shared/src/codec.ts` | 98.28 | 94.37 | 97.67 | 98.26 |
| `shared/src/geometry.ts` | 98.63 | 96.66 | 100.00 | 98.61 |

## Snapshot budget (NFR-1)

`tests/unit/protocol.test.ts` builds a `SnapshotMessage` with four players whose names are
`MAX_STRING_BYTES` (64 bytes) and six enemies, then asserts
`encodeMessage(...).byteLength < MAX_FRAME_BYTES`.

- Measured frame: **473 bytes**
- Cap: 8192 bytes
- The same case also round-trips through `decodeMessage`.

## Acceptance criteria

| Criterion | Evidence | Status |
|---|---|---|
| AC-1 — two clients in one room receive the same fire HP and enemy IDs within 3 s | `tests/integration/combat-loop.test.ts`: `ariaSnapshot.enemies` equals `bramSnapshot.enemies` on the same tick, `fireHp`/`fireMaxHp` match, `ended` false; observed on the first shared tick, well inside the 3 s wait | PASS |
| AC-9 — verify, coverage, integration, container smoke, and two-client E2E pass; M0 tests still pass | `verify` (278 tests), `test:coverage` (all thresholds), `test:integration` (59 tests) pass; the 21-file suite includes the M0 room tests. Container smoke and E2E were not runnable here | PARTIAL (container/E2E left to the primary) |
| FR-10 — two clients demonstrate the loop from the built container | Integration covers join → shared Shades → three accepted hits → kill → both downed → `ended`; `smoke.spec.ts` now asserts both tabs show the same `Shades <n>` and `Fire 100/100` and still catches remote movement. The built-container run is the remaining step | PARTIAL (blocked on Docker) |
| NFR-1 — 20 Hz tick, ≤ 6 enemies, six-enemy snapshot < 8 KiB | Six-enemy budget case encodes to 473 bytes; the sim spawn cap and tick rate are unchanged | PASS |
| NFR-3 — 80% coverage on new `shared/`/`server/` code, `client/` excluded | `server/src/sim/**/*.ts` added to `coverage.include`; measured 97.63/93.01/98.14/97.58 against 80% | PASS |
| NFR-4 — `bun run verify` under 60 s | Completed within the 60,000 ms tool timeout | PASS |
| NFR-6 — M0 behavior does not regress | All 21 Vitest files pass, including the M0 room suite; integration is 59/59 | PASS |

## Files changed

- `tests/integration/combat-loop.test.ts` — the two-client join → shoot → kill → downed → end flow.
- `tests/e2e/smoke.spec.ts` — two-tab enemy/fire parity on top of the movement proof.
- `tests/unit/protocol.test.ts` — the four-player/six-enemy snapshot budget case.
- `vitest.config.ts` — `server/src/sim/**/*.ts` in the coverage include list.
- `README.md` — the Combat section, the M1a limits, and factual intro/architecture corrections.

## Deviations

| File | Reason |
|---|---|
| none | No production code outside the listed Touches changed. |

## Notes

- The brief says both clients receive `welcome` with two roster entries. The server only sends
  `welcome` to the joining socket, so Aria's welcome predates Bram. The test asserts Bram's welcome
  carries both names, Aria's carries her own, and both later snapshots carry two players.
- Hit acceptance, the kill counter, and the room end are proven in-process against the real spawned
  server. The E2E deliberately adds no shoot/kill steps, per the phase brief.
- `bun run test:e2e:smoke` was attempted once and rejected by executor permissions:
  `{"error":{"type":"permission.rejected","message":"Permission denied: shell"}}`. Docker was never
  reached in the phase executor; the primary ran it below.

## Primary verification

Run at head `05660b7` with a clean tree apart from untracked `.conductor/`.

| Command | Exit | Result |
|---|---:|---|
| `bun run verify` | 0 | 61 files typechecked, oxlint clean, 78 formatted, 21 test files / 278 tests, client 872 modules (409.98 kB), server 115.57 KB |
| `bun run test` | 0 | 21 files / 278 tests in 4.58 s |
| `bun run test:integration` | 0 | 6 files / 59 tests in 3.72 s |
| `bun run test:coverage` | 0 | 97.63% statements / 93.01% branches / 98.14% functions / 97.58% lines; `server/src/sim` 96.92% lines |
| `docker build -t emberfall:test .` | 0 | image `sha256:eca021b4303e...` |
| `bun run test:e2e:smoke` | 0 | two-client Playwright smoke passed in 8.2 s against the container on a random published port |

The first `bun run test:e2e:smoke` failed because the local `emberfall:test` image predated Phase 5
(no `#enemy-count` element). `tests/e2e/run-smoke.ts` intentionally runs an already-built image;
rebuilding with the current tree fixed it and the rerun passed. CI builds the image in its `docker`
job before the smoke, so no code change was needed.

AC-9 and the built-container leg of FR-10 are therefore **PASS**; the earlier PARTIAL rows are
superseded by this run.
