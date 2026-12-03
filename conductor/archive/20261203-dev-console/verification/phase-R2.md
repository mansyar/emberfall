# Phase R2 — Round-2 Review Fixes

| Field | Value |
| --- | --- |
| Track | `20261203-dev-console` |
| Phase | R2 |
| Date | 2026-12-03 |
| Branch | `chore/20261203-dev-console` |
| Base | `fee0b21` |
| Result | verified |

## Goal

Close the round-2 low-severity findings F7, F8, and F10. F9 (no sweep-cleanup
test for per-room dev logs) is accepted debt and was left out of scope.

## Findings

| Finding | Severity | Fix commit | Status | Evidence |
| --- | --- | --- | --- | --- |
| F7 — gate-off notice wiring untested | Low | `73cf52b` | resolved | `isDevToolsDisabledError` extracted and unit-tested; `main.ts` calls it. |
| F8 — unreachable evidence SHAs | Low | `c2f6f45` | resolved | `verification/phase-R1.md` gains a `## Commit mapping` note. |
| F10 — `readEnemyHp` accepts NaN | Low | `b8f9b53` | resolved | `!Number.isFinite(value)` rejection plus a wire-level test. |
| F9 — no sweep-cleanup test | Low | — | out of scope | Accepted debt per the phase brief. |

## What changed

### R2.T1 — enemy HP finiteness (F10)

`shared/src/codec.ts` `readEnemyHp` now rejects with the existing
`invalid_payload` range error when the value is not finite, matching
`readEnemyMaxHp` and `assertEnemyHp`. Player and fire HP bounds are untouched.

`tests/unit/protocol.test.ts` extends `rawSnapshotFrame` with `enemyHp` and
`enemyMaxHp` options (the decoder reads both fields) and adds two cases: a
hand-built snapshot with NaN enemy HP decodes to `invalid_payload`, and a
snapshot with enemy HP `600` (above the player cap) still decodes with `hp` 600.

Note: `Reader.f32` already rejects non-finite floats, so the new guard is
defence in depth rather than the only barrier; the test pins the wire-level
behaviour either way.

### R2.T2 — gate-off predicate (F7)

`client/src/dev/console.ts` exports `DEV_TOOLS_DISABLED_ERROR`
(`'Frames must be binary.'`) and `isDevToolsDisabledError(message)`, which
returns true only for that exact text. `client/src/main.ts` calls the predicate
in `handleError` instead of comparing the literal inline; the `protocol_error`
code check, the HUD status, the console UX, and the server error text are
unchanged.

`tests/unit/client-dev-console.test.ts` proves exact-match true and false for
another protocol error, empty string, a lowercase variant, a trailing-space
variant, and unrelated connection text.

### R2.T3 — evidence traceability (F8)

`verification/phase-R1.md` gains a `## Commit mapping` section: `f94f8f4`,
`4cef6ee`, `46cdd54`, `44920ae`, `7de442e`, `e2827a4`, and `90a87f1` were
squashed into checkpoint `abc46e0`
(`fix(dev-console): resolve the review findings (F1-F6)`), which is the only
reachable commit. No historical evidence was rewritten.

## Command outcomes

Run separately on the phase head, Windows.

| Command | Exit | Summary |
| --- | --- | --- |
| `bun run verify` | 0 | 119 files typechecked, oxlint clean, 138 files formatted, 52 test files / 646 tests, client 893 modules (446.34 kB), server 162.15 KB |
| `bun run test:integration` | 0 | 10 files / 86 tests |
| `bun run test:coverage` | 0 | overall 95.23% stmts / 89.52% branch / 97.51% funcs / 95.13% lines; `shared/src/codec.ts` 98% lines; `server/src/dev.ts` 94.18% lines |

No Docker, Playwright, or dev server was run, per the brief.

## Acceptance criteria

| ID | Evidence | Status |
| --- | --- | --- |
| AC-11 | `bun run verify`, `bun run test:integration`, and `bun run test:coverage` all exit 0 separately. | pass |
| FR-12 | The gate-off client path still settles pending commands, now via a tested predicate instead of an inline literal. | pass |
| NFR-4 | No exact timing assumptions added; the new tests are deterministic codec and predicate checks. | pass |
| NFR-8 | No protocol version or binary layout change; only decode-side validation and client wiring. | pass |

## Deviations

1. **`rawSnapshotFrame` gained `enemyMaxHp`.** The decoder reads an enemy
   `maxHp` after `hp`, but the hand-built fixture wrote only `hp`, so any frame
   with a decoded enemy entry was truncated. The fixture now writes both fields
   with a 24 default; existing callers are unaffected.

## Remaining limitations

- F9 remains accepted debt: there is still no direct test that the room sweep
  drops the per-room dev log.
- The R2.T1 guard duplicates `Reader.f32`'s finiteness check; kept for parity
  with the sibling enemy-HP readers.
