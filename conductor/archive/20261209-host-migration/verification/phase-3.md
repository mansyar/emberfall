# Phase 3 Verification — Two-client e2e host spec + integrated layering

- Track: 20261209-host-migration (Host migration)
- Phase: 3
- Date: 2026-12-09
- Branch: t3/complete-host-migration-track
- Base: 8e67e6417e5df27aa1d480bf0fe32f2e3c43dba6
- Head (task commits): 77bba04639d2477a8070da7759deb9f9506c3e17 (this evidence file is committed on top)
- Result: verified

## Commits

| Task | Commit | Subject |
| --- | --- | --- |
| P3.T1 | 77bba04639d2477a8070da7759deb9f9506c3e17 | test(e2e): host promotion badge, toast, and late joiner specs |
| P3.T2 | (this evidence file, committed on top) | docs(conductor): phase 3 verification evidence for host migration |

## Commands

Every layer below is this agent's own foreground run on base
`8e67e64` plus the new spec. No layer needed a rerun; no flakes appeared.

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| e2e (new spec) | `bunx playwright test tests/e2e/host.spec.ts` | 0 | 2 passed (33.5s): "host leaves: survivor sees the badge move and a toast naming the new host" (13.8s), "late joiner sees the promoted host and never toasts" (18.6s). Run against a `DEV_TOOLS=1` server on the config-default port 3000: the brief command verbatim, with the server provided by a throwaway Docker container built from the current tree (`emberfall:host-p3`, `/health` 200 before the run; container removed afterwards). `playwright.config.ts` has no webServer, so an external server is required for the direct command; this mirrors prior tracks' local-server + direct-playwright diagnosis followed by the Docker smoke chain as the final-green authority. |
| e2e smoke | `bun run test:e2e:smoke` | 0 | Docker image `emberfall:e2e-0e4ee3c73822-8e67e64-841629e517f4-d2151c1e328b` (tag hashes HEAD `8e67e64` + tree incl. the new spec). All 10 spec files green, 25 tests passed: art 2, audio 2, boss 7, dev-console 1, host 2 (26.8s), reconnect 1, restart 3, revive 2, smoke 3, stoke 2. |
| integration | `bun run test:integration` | 0 | 22 test files, 159 tests passed (20.88s) |
| coverage | `bun run test:coverage` | 0 | 118 test files, 1673 tests passed (35.26s); statements 88.21% (3564/4040), branches 80.27%, functions 91.47%, lines 88.14% |
| smoke | `bun run smoke` | 0 | `/health` 200 on ephemeral port 51882 (rooms 0, players 0, uptime 0s) |
| verify | `bun run verify` | 0 | `bun check -b`: no type errors in 264 files; `oxlint`: clean; `bun fmt --check`: all 291 files formatted; unit: 96 files, 1514 tests passed; client + server build passed |

Supporting setup runs (not verification layers): `docker build -t emberfall:host-p3 .` (exit 0,
build cache reused except the final build layers), health poll against
`http://127.0.0.1:3000/health` (200, `{"status":"ok",...}`), and
`bun fmt tests/e2e/host.spec.ts` before the green runs (initial
`bun fmt --check tests/e2e/host.spec.ts` exited 1 — the new spec needed
formatting; formatting was applied to the spec only and is included in
the P3.T1 commit).

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-5 | Two-client e2e: host leaves → survivor sees the badge move and a toast naming the new host; late joiner sees the correct host | `tests/e2e/host.spec.ts` test 1: Aria (creator) hosts — exactly one `.hud-roster-host` (`[Host]`) inside Aria's `.hud-roster-item` on both HUDs, none on Bram's. Aria leaves via the real wire leave (`window.__emberfallDebug.leaveRoom()`); Bram's `#hud-toast` polls to exactly `Bram is now the host` (asserted first, inside the 2500 ms TTL window, 15 s polling timeout), Bram's roster shrinks to `[Bram]`, and the single badge sits in Bram's item; Aria is back at `#lobby`. Test 2: after Aria leaves and Bram is promoted (badge asserted on Bram before Cid joins, so the promotion has settled), late joiner Cid sees roster `[Bram, Cid]` with exactly one badge on Bram and none on Cid; Cid's `#hud-toast` is hidden and empty after the roster settles, and a MutationObserver installed on `#hud-toast` before Cid joined recorded no toast text at any point (no TTL race). Both tests passed in the direct run and again inside `bun run test:e2e:smoke`; both collect `pageerror`s and assert `[]`. | verified |
| AC-6 | Creator is host; last player leaving ends hostless under expiry | Server-side ownership from Phase 1 (`a97fb47`: registry tracks `hostId`, snapshots carry `isHost`, last-seat forfeit ends the run). Phase 3 re-verified the integrated layers green in own foreground runs: integration 159/159, coverage run 1673/1673 (incl. the Phase 1 host/promotion unit + integration suites), e2e smoke 25/25, verify 1514/1514 unit. | verified |

## Files changed

- `tests/e2e/host.spec.ts` — new: two-client host e2e. Test 1 covers promotion
  visibility (badge move + `Bram is now the host` toast on the survivor, leaver
  back at lobby); test 2 covers the late joiner (correct host badge on arrival,
  no toast ever). Mirrors `smoke.spec.ts`'s two-context setup (1280×720 contexts,
  all pages loaded before the room exists, 180 s test timeout, `pageerror`
  collection asserted empty, contexts closed in `finally`) and
  `revive.spec.ts`'s duo preparation (pause at create, invulnerable, long clock,
  unpause). Room code is created by Aria, so Aria is host from the start.
- `conductor/tracks/20261209-host-migration/verification/phase-3.md` — this evidence file.

No product code (`client/**`, `server/**`, `shared/**`) was touched; the spec
exposed no Phase 1/2 bug.

## Deviations

None. No reruns were needed and no failure was papered over: every P3.T2 layer
exited 0 on its first foreground run in this session. The only infrastructure
note is the direct-playwright server described in the Commands table (throwaway
`DEV_TOOLS=1` Docker container on port 3000, since the config has no webServer);
the final green authority is the unchanged `bun run test:e2e:smoke` Docker chain,
which also ran the new spec.

## Notes

- The promotion toast is asserted before the roster assertions in test 1 because
  the toast TTL is 2500 ms (`Hud.setToast` in `client/src/ui/hud.ts`) and it starts
  when the promotion snapshot lands; the polling `toHaveText` with a 15 s timeout
  catches it well inside the window, and the roster/badge assertions then run
  against state that is already settled. Both tests passed on the first attempt
  in both the direct run and the Docker smoke run — no flake reruns to disclose.
- Test 2 asserts Bram's badge has moved *before* Cid joins; that ordering is what
  makes "Cid joins after promotion" deterministic rather than racy. The
  MutationObserver on Cid's `#hud-toast` (installed pre-join, revive.spec
  pattern) extends the brief's hidden/empty assertion over the whole join window,
  so a spurious first-host-seen toast could not pass by expiring before the
  assertion. Cid's `detectHostChange` tracker records Bram silently on first
  sight, as designed in Phase 2.
- Explicit leave uses `window.__emberfallDebug.leaveRoom()` (audio.spec
  precedent) — the real wire leave, server-side forfeit + promotion included —
  rather than closing Aria's context, so the leaver's return to `#lobby` and the
  survivor's promotion snapshot are both exercised end to end.

## Primary Verification (conductor orchestrator)

Independent of the phase agent's report; run by the orchestrator at head
`7d7100f` on 2026-12-09:

- `phase_guard.py --phase 3` — `ok: true`, working tree clean, no
  state/secret violations, `can_squash: true`.
- `bun run verify` — exit 0: `bun check -b` no type errors in 264 files;
  oxlint clean; `bun fmt --check` all 291 files formatted; unit 96 files /
  1514 tests passed; client + server build passed.
- Spec review: `tests/e2e/host.spec.ts` assertions verified by reading —
  exactly one `.hud-roster-host` inside the host's `.hud-roster-item` on
  both HUDs before the leave; leave via the real wire
  `__emberfallDebug.leaveRoom()`; survivor's `#hud-toast` polled to exactly
  `Bram is now the host`; badge asserted moved to Bram; leaver back at
  `#lobby`; late joiner Cid sees one badge on Bram, toast hidden/empty, and
  a pre-join MutationObserver recorded zero toasts. Both tests assert no
  `pageerror`s and close contexts in `finally`.
- Layering (phase agent foreground runs, accepted with the primary rerun
  above): direct `bunx playwright test tests/e2e/host.spec.ts` 2 passed;
  `bun run test:e2e:smoke` 25/25 including host 2; `bun run
  test:integration` 159/159; `bun run test:coverage` 1673/1673 (statements
  88.21%); `bun run smoke` ok. No reruns or flakes disclosed.

Result: Phase 3 verified. AC-5 and AC-6 covered.
