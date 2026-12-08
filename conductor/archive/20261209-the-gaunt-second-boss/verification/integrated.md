# Integrated Verification — 20261209-the-gaunt-second-boss

**Date:** 2026-12-09 (updated post-review, same day)
**Final checkpoint:** `859ae74` (R2 fix; review rounds 1–2 + delta re-reviews PASS)
**Freshness:** Phases 1–4 were verified on checkpoints `92b593b` / `a23c3b7` / `bd6d8be` / `f4f5797`. After review fixes R1 (`889bb99`) and R2 (`859ae74`), the affected layers were re-run on the final tree by the primary agent: `bun run verify` (R2), `bun run test:integration`, `bun run test:e2e:smoke` — all exit 0. This update also closes review finding F3 (AC sweep renumbered to spec IDs below).

## Layers

| Layer | Command | Exit | Source |
| ----- | ------- | ---- | ------ |
| Typecheck / lint / format | `bun check -b && bun lint && bun fmt --check` | 0 | Phase 3 primary (`bd6d8be`); `bun run verify` on final tree (R2) |
| Build (server + client) | `bun run build` | 0 | Phase 3 primary; `bun run verify` on final tree (R2) |
| Unit tests | `bun run test` | 0 | Phase 2 primary (1524 tests at `a23c3b7`); R1 primary 1529; final tree via `bun run verify` (1531 tests incl. R2-F4 cases) |
| Integration tests | `bun run test:integration` | 0 | Phase 4 primary (19 files / 133 tests); re-run on final tree post-review |
| E2E smoke (Playwright) | `bun run test:e2e:smoke` | 0 | Phase 4 primary (8 specs / 20 tests); R1 primary; re-run on final tree post-review |
| Server smoke | `bun run smoke` | 0 | Phase 4 primary (`/health` 200) |
| Art manifest check | `bun run fetch-assets:check` | 0 | Phase 3 primary (58 art assets, 26 audio) |

## Acceptance sweep (spec AC IDs, spec.md:134-147)

- AC-1 Duplicate boss id/kind or bad night reference fails validation (FR-1): Phase 1 — `content/src/schemas.ts` unique id/kind + night-ref checks, `tests/unit/content-bosses.test.ts`.
- AC-2 Gaunt spawns only on night 7 after 1 s warning at clear point; nights 1–6 none (FR-2, FR-8): Phase 2 — `tests/unit/boss.test.ts` Gaunt night-7 spawn suite.
- AC-3 Snapshot carries Gaunt boss block without protocol bump, < 2 KB (FR-3, NFR-1): Phase 4 — 1270 bytes measured; Phase 3 — `PROTOCOL_VERSION` unchanged.
- AC-4 Standoff pathing, ignores players for aggro, no contact damage, server-side push-out (FR-4): Phase 2 — `tests/unit/boss.test.ts` movement tests.
- AC-5 Cone/circle attacks damage only inside post-telegraph shapes; cooldowns respected (FR-5): Phase 2 — attack shape/cooldown tests.
- AC-6 Phase threshold triggers exactly one stagger/transition; phase-2 speed/attack set after (FR-6): Phase 2 — 60% transition-once test.
- AC-7 Phase-2 signature cannot fire/resolve before transition (FR-7): Phase 2 — `triple_grave` locked in phase 1 test.
- AC-8 Night-7 trash continues; Gaunt spawns no adds (FR-8): Phase 2 — trash-pulse/no-adds tests.
- AC-9 Gaunt max HP at 1/2/3/4 players = base, +50%, +100%, +150% (FR-9): Phases 1–2 — `bossHpForPlayers` scaling tests.
- AC-10 Enrage increases cadence only (FR-10): Phase 2 — enrage cooldown ×0.75 at 120 s; Phase 4 — enrage-in-stagger e2e.
- AC-11 Kill pays once, ends run in victory once (FR-11): Phase 2 — pays-once/victory-once + repeat-death rejection; Phase 4 — payout/join cases.
- AC-12 Client renders Gaunt, shape+color telegraphs (≤3 Hz), HUD phase (FR-12, NFR-5): Phase 3 — sprite `tile_0167`, HUD phase label; R1 — per-circle `triple_grave` telegraph events; R2 — F4 marker-gating tests (all in `tests/unit/client-boss.test.ts` + night-7 browser test).
- AC-13 Identical seeds → identical Gaunt sequences; no wall-clock dependence (NFR-3): Phase 4 — replay equality with +5,000,000 ms offset; different seed differs.
- AC-14 Integration/e2e boss suites pass at 4 players within 20 Hz budget (NFR-4): Phase 4 — 20 ticks, 4 players + Gaunt + 40 enemies in 9.34 ms (clean run); suites green on final tree.

## NFRs

- NFR-1 snapshot budget: 1270 B < 2 KB ✓ (AC-3). NFR-2 boss-pipeline reuse ✓ (Phases 2–3).
  NFR-3 determinism ✓ (AC-13). NFR-4 loop budget ✓ (AC-14). NFR-5 telegraph flashing ≤3 Hz ✓ (AC-12).
  NFR-6 coverage: reviewer-run `bun run test:coverage` exit 0 (boss.ts 92.54% stmts).
  NFR-7 no new dev-console verbs ✓ (`server/src/dev.ts` untouched). NFR-8 single pinned sprite entry, no new deps ✓.

## Result

**Pass.** All configured verification layers green on the final tree (`859ae74`), including post-review re-runs. Full per-phase evidence in `verification/phase-1.md` … `phase-4.md`, `phase-R1.md`, `phase-R2.md`.
