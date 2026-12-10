## Summary

Pays down the three seams the last cleanup track left behind, with no behaviour change:
the four contract constants and `clamp`/`lerp` now live once in `@emberfall/shared`, every
room-scoped server send goes through one encode-and-send helper, and the client's wiring
moved into an importable factory. `server/src/server.ts` drops from 1422 to 281 lines and
`client/src/main.ts` from 798 to 17, which brings both under unit test for the first time.

## Track

- **ID:** `20261208-core-seams`
- **Type:** `refactor`
- **Spec:** [`conductor/archive/20261208-core-seams/spec.md`](conductor/archive/20261208-core-seams/spec.md)
- **Plan:** [`conductor/archive/20261208-core-seams/plan.md`](conductor/archive/20261208-core-seams/plan.md)
- **Review:** [`conductor/archive/20261208-core-seams/review.md`](conductor/archive/20261208-core-seams/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Shared contract constants and math | Declare the shared constants and `clamp`/`lerp` once, keep every old import working | verified | `fd885fb` | Old sites re-export the shared binding; a contract test asserts identity by reference and scans the sites for stray literals |
| 2: Server broadcast seam | One encode-and-send helper for every room send | verified | `046802f` | Eleven room sends routed; per-socket `readyState` skip and error isolation; 100% coverage on the new module |
| 3: Server handler extraction | Handlers take an explicit session context; `server.ts` ≤400 lines | verified | `b4c8feb` | `session.ts` owns the maps once; `server.ts` is 281 lines holding HTTP routes, WS hooks, tick, disconnect, sweep |
| 4: Client composition root | `main.ts` is a bootstrap; the factory imports without a DOM | verified | `8c92ef1` | `main.ts` is 17 lines; the factory is driven by a fake connection in a node-only test |

## Requirements

- [x] `FR-1` — The four contract constants are declared once in `@emberfall/shared` (test: `tests/unit/shared-contract.test.ts`)
- [x] `FR-2` — One `clamp` and `lerp` in shared, local copies removed (test: `tests/unit/shared-contract.test.ts`)
- [x] `FR-3` — `server.ts` keeps bootstrap, socket lifecycle and tick only; handlers take a context (`tests/unit/server-handlers.test.ts`)
- [x] `FR-4` — Every room-scoped send goes through one helper that tolerates a closed or throwing socket (`tests/unit/server-broadcast.test.ts`)
- [x] `FR-5` — `main.ts` is a bootstrap; the app factory imports safely with no `document` (`tests/unit/client-app.test.ts`)
- [x] `NFR-1` — Behaviour preserving: wire bytes and simulation outcomes unchanged; every pre-existing assertion's expected text intact
- [x] `NFR-2` — New server modules are in the Vitest coverage allowlist and clear the 80% gate
- [x] `NFR-3` — Every configured verification layer passes, including the E2E smoke
- [x] `NFR-4` — No public export removed; the `audio` surface was restored to its previous shape
- [x] `NFR-5` — No dependency changes
- [x] `AC-1` … `AC-5` — See `conductor/archive/20261208-core-seams/review.md`

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| typecheck | `bun check -b` | pass | `conductor/archive/20261208-core-seams/verification/integrated.md` |
| lint | `bun lint` | pass | same |
| format | `bun fmt` | pass | same |
| build | `bun run build` | pass | same |
| unit | `bun run test` | pass (95 files / 1504 tests) | same |
| integration | `bun run test:integration` | pass (15 files / 133 tests) | same |
| coverage | `bun run test:coverage` | pass (89.32 / 81.75 / 90.86 / 89.27 vs gate 80) | same |
| smoke | `bun run smoke` | pass | same |
| e2e | `bun run test:e2e:smoke` | pass (14 tests) | `conductor/archive/20261208-core-seams/verification/phase-R1.md` |

## Review

- **Verdict:** `PASS`
- **Rounds:** 1
- **Fixed:** 5 findings (1 Medium, 4 Low)
- **Accepted/deferred:** 0 — three test-path retargets are recorded as deviations, not debt

## Deviations and risks

- `vitest.config.ts` gained the three new server modules so NFR-2's coverage gate applies to them.
- Two pre-existing tests (`client-ui-art.test.ts`, `review-round1.test.ts`) had source-text paths retargeted from `main.ts` to `app.ts`. Assertions are unchanged; NFR-1 and AC-5 were revised during review to say exactly that, with the original wording kept visible as superseded.
- `client/src/app.ts` is 911 lines, above the style guide's ~300-line guidance. The injectable type surface (162 lines) moved to `client/src/app-types.ts`; what remains is one composition root with no obvious second seam.
- The new `readyState` skip in `broadcast.ts` cannot drop a frame in practice because leave and disconnect remove the socket first.

## Follow-ups

- none

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

No migration or data change: the refactor touches no wire format, no schema, and no
stored record. Reverting restores the previous module layout.
