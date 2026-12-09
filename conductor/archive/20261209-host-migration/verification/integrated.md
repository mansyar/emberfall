# Integrated verification — 20261209-host-migration

Primary-run record for the track as a whole (base
`49592a94b15dc9cf6a7513973c58da34ddd6c211` → HEAD `cc7dee0` checkpoint plus
the Phase 3 record commit). Per-phase evidence: `phase-1.md`, `phase-2.md`,
`phase-3.md` in this directory.

## Required integrated command

`bun run test:integration && bun run test:e2e:smoke && bun run smoke` plus
the coverage gate (`bun run test:coverage`, 80% on new `shared/`+`server/`
code) and `bun run verify` (workflow.md `commands.verify` family; Phase 3
verification bar covers all six layers).

## Results (2026-12-09, foreground runs)

| Suite | Command | Exit | Result |
| --- | --- | --- | --- |
| Verify (check+lint+fmt+unit+build) | `bun run verify` | 0 | No type errors in 264 files; oxlint clean; all 291 files formatted; unit 96 files / 1514 tests passed; client + server build passed. Run by the phase agent at Phase 3 head and independently rerun by the conductor at `7d7100f` (identical product tree to checkpoint `cc7dee0`). |
| Integration | `bun run test:integration` | 0 | 22 files, 159/159 tests passed (incl. the new `tests/integration/host-migration.test.ts` suite). |
| Coverage | `bun run test:coverage` | 0 | 118 files, 1673/1673 tests passed; statements 88.21%, branches 80.27%, functions 91.47%, lines 88.14% — above the 80% gate. |
| E2E (new host spec, direct) | `bunx playwright test tests/e2e/host.spec.ts` | 0 | 2 passed (33.5s) against a throwaway `DEV_TOOLS=1` Docker server (config has no webServer). |
| E2E smoke | `bun run test:e2e:smoke` | 0 | All 10 spec files, 25/25 tests passed, including `host.spec.ts` 2 passed (26.8s) in the Docker chain. |
| Smoke | `bun run smoke` | 0 | `smoke: ok` — /health 200. |

No layer needed a rerun in Phase 3; no failures were overridden. (Phase 1's
primary integration run hit one unrelated `night-loop.test.ts` load-timing
timeout; targeted rerun 4/4 and a clean full rerun 159/159 are recorded in
`phase-1.md`.)

## Criterion coverage

| ID | Evidence |
| --- | --- |
| AC-1 | Phase 1 integration: host explicit leave promotes earliest-joined remaining seat-holder; snapshot `isHost` moves. `verification/phase-1.md`. |
| AC-2 | Phase 1 integration: disconnect inside the 60s window keeps host and seat; rejoin restores both. |
| AC-3 | Phase 1 integration: window expiry promotes; former host rejoins as non-host (no reclaim). |
| AC-4 | Phase 1 integration/unit: AFK host and downed host retain host. |
| AC-5 | Phase 3 e2e `tests/e2e/host.spec.ts`: creator hosts on both HUDs; on explicit leave the survivor sees the badge move and the toast `Bram is now the host`; late joiner Cid sees the correct host badge and never toasts (MutationObserver-verified). Phase 2 unit coverage for badge threading and `detectHostChange` semantics. |
| AC-6 | Phase 1: room creation makes creator host; last leave ends hostless under existing expiry. Phase 3 integrated layering above re-verified green as a whole. |
| NFR-1 | No simulation/gameplay change: track diff touches no sim code (`shared/src/protocol.ts`/`codec.ts` gain the additive `isHost` flags bit only; server roster/host bookkeeping; client roster/toast rendering). |
| NFR-2 | Additive wire change: `isHost` reuses reserved flags bit 2 — snapshot layout/size and `PROTOCOL_VERSION` unchanged (Phase 1 notes). |
| NFR-3 | Host state is in-memory `Room.hostId` + per-seat join sequence; no persistence added. |

## Track diff vs base

21 files, +1110/−20: product changes in `shared/src/{protocol,codec}.ts`,
`server/src/{rooms,session}.ts`, `client/src/{app.ts,ui/hud.ts,styles/hud.css}`,
`.opencode/agents/conductor-phase.md` + `conductor/workflow.md` (phase-agent
model, user-directed), conductor track state, and new tests
(`tests/integration/host-migration.test.ts`, `tests/unit/client-host.test.ts`,
`tests/e2e/host.spec.ts`).

## Deviations recorded

- `isHost` reuses reserved snapshot flags bit 2 (aura precedent) instead of
  a layout change; wire size and protocol version unchanged.
- No DOM-level HUD unit test for the badge (unit setup has no DOM harness);
  badge rendering is covered by the Phase 3 e2e instead.
- Branch metadata retargeted from `feat/20261209-host-migration` to the T3
  worktree branch `t3/complete-host-migration-track` at the in-progress
  commit `fc175e0`.
- Phase subagent model changed at user direction mid-track to
  `opencode-go/muse-ember-1.1-free` (`2c98f4d`); Phases 2-3 ran on it.

## Signoff

- Completed-by: conductor orchestrator (primary verification reruns at each
  phase gate; phase agents executed per-phase work)
- Reviewed-by: conductor review gate follows (see `review.md`)
