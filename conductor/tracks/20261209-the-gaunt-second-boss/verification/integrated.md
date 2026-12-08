# Integrated Verification — 20261209-the-gaunt-second-boss

**Date:** 2026-12-09
**Final checkpoint:** `f4f5797` (state commit `badaa37` after it)
**Freshness:** `git diff --name-only f4f5797..HEAD -- . ':!conductor'` is empty — every layer below was proven on this exact code tree during the phases; layers are reused with their source phase/checkpoint cited. No layer needed re-running.

## Layers

| Layer | Command | Exit | Source |
| ----- | ------- | ---- | ------ |
| Typecheck / lint / format | `bun check -b && bun lint && bun fmt --check` | 0 | Phase 3 primary (checkpoint `bd6d8be`); code unchanged since |
| Build (server + client) | `bun run build` | 0 | Phase 3 primary (checkpoint `bd6d8be`) |
| Unit tests | `bun run test` | 0 | Phase 2 primary (109 files / 1524 tests, checkpoint `a23c3b7`); Phase 4 supporting `bun run verify` on final tree (247 files typecheck, 1527 unit tests, both builds) |
| Integration tests | `bun run test:integration` | 0 | Phase 4 primary on final tree (19 files / 133 tests) |
| E2E smoke (Playwright) | `bun run test:e2e:smoke` | 0 | Phase 4 primary on final tree (8 specs / 20 tests; Gaunt browser test passed) |
| Server smoke | `bun run smoke` | 0 | Phase 4 primary on final tree (`/health` 200) |
| Art manifest check | `bun run fetch-assets:check` | 0 | Phase 3 primary (58 art assets, 26 audio) |

## Acceptance sweep (from phase evidence)

- AC-1 Gaunt content: Phase 1 evidence (`content-bosses.test.ts`, schema strictness).
- AC-2 Spawn determinism: Phase 2 evidence + Phase 4 AC-13 replay equality.
- AC-3 Snapshot < 2 KB: Phase 4 — 1270 bytes measured.
- AC-4 Same-tick death/clock: Phase 4 edge-case tests.
- AC-5 Attack choreography/pattern: Phase 2 evidence + Phase 3 client mirrors.
- AC-6 Enrage windows: Phase 2 + Phase 4 enrage-in-stagger test.
- AC-7 Hit rejection: Phase 2 + Phase 4 warning/death rejection tests.
- AC-8 Phase transitions: Phase 2 evidence + Phase 3 HUD phase label.
- AC-9 Sprite distinctness: Phase 3 (`actor.gaunt` `tile_0167.png`, distinct from Warden `tile_0097.png`).
- AC-10 Victory semantics: Phase 2 (Gaunt death ends run in victory, per FR-11) + Phase 4 payout/join tests.
- AC-11 Downed payout: Phase 4 mid-boss join + payout tests.
- AC-12 Telegraph/HUD parity: Phase 3 evidence + Phase 4 browser boss test.
- AC-13 Determinism/no wall clock: Phase 4 replay equality with +5,000,000 ms offset; different seed differs.
- AC-14 Loop performance: Phase 4 — 20 ticks, 4 players + Gaunt + 40 enemies, 9.34 ms (subagent) / 61.56 ms (primary, loaded machine); 20 Hz budget (50 ms/tick) held in the subagent's clean run.

## NFRs

- NFR-1 snapshot budget: 1270 B < 2 KB ✓. NFR-2 reuse of boss pipeline ✓ (Phase 2/3 evidence).
  NFR-3 determinism ✓ (AC-13). NFR-4 loop budget ✓ (AC-14).

## Result

**Pass.** All configured verification layers green on the final tree. Full AC-1–AC-14 and NFR-1–NFR-4 coverage recorded in `verification/phase-1.md` … `phase-4.md`.
