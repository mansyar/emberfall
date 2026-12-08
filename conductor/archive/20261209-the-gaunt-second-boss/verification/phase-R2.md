# Phase R2 Verification — Review Fixes (round 2)

**Finding resolved:** F4 (Medium, introduced by R1; delta re-review round 2, `review.md`).
**Fix commit:** see git log (`fix(boss): …` atop `5379a42`).

## Change

`client/src/game/boss-controller.ts` `pushAttack`: the applied-marker carry-over from a
synthesized (negative-id) queued entry now applies only when the synthesized entry matches
the incoming real event by `attackKind` AND `impactAtMs`, and the matched synthesized entry
is dropped from the queue (superseded). A synthesized previous-circle entry with a different
impact time no longer marks the distinct next `triple_grave` circle as already applied.

## Tests

- `tests/unit/client-boss.test.ts` — `does not carry an applied synthesized marker over to
  the next circle (R2-F4)`: mid-join synth tell impacts (id -1 applied, damage lands), real
  circle-2 event pushed before prune, assert id 2 NOT applied on push and damages at its
  impact (2× total).
- `… (R2-F4)` supersede case: real same-circle event (same kind+impact) after synth →
  exactly one damage, id 1 applied.

## Verification

- **Command:** `bunx vitest run tests/unit/client-boss.test.ts` → 33 passed, exit 0.
- **Command:** `bun run verify` (typecheck, lint, format, all unit tests, both builds) → exit 0.

## Primary verification (independent)

- **Command:** `bun run verify` plus the targeted file run above, executed by the primary
  agent (fast-path fix applied directly).
- **Exit code:** 0
- **Result:** verified. `client/src/game/boss.ts` untouched; no protocol change.
