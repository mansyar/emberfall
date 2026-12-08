# Review: Reconnect: 60 s window, token, and 50% HP respawn

Base: `b4ff41291bcd9995783c10073582027f7989ff5a` (origin/main)
Reviewed checkpoints: `49485d6` (Phase 1), `6f8bbe4` (Phase 2), `8bf257d` (Phase 3),
plus the cross-phase range `b4ff412..6940031` (conductor/ excluded).
Reviewer: read-only `conductor-reviewer` subagent; primary validated every finding
against the code before fixing.

## Round 1 — BLOCK

Verdict: BLOCK. 2 High, 3 Medium, 2 Low; all seven findings validated as real.

| ID | Severity | Finding | Fix |
|----|----------|---------|-----|
| F1 | High | Host-created rooms never reconnect: lobby sends `roomCode: ''`, welcome never updates the stored join request, rejoin presents `''` and the server rejects it. | `handleWelcome` stores the wire room code via `withAuthoritativeRoomCode` (+ unit test). |
| F2 | High | Restart left seats with dead tokens: no rotation, no token on `runRestarted`, client cleared its token; pre-restart hash stayed valid after restart (FR-1). | `rotateSeatToken` on every seat at restart (away clocks preserved); per-socket `runRestarted` carries the fresh token (protocol v12); client stores it. Integration test covers rotation + stale-token rejection. |
| F3 | Medium | Explicit leave took the drop path: seat/token held 60 s, slot not freed (FR-8). | `forfeitSeat` shared by expiry and leave; `handleLeave` forfeits immediately; client clears its token before sending leave. Integration + unit tests. |
| F4 | Medium | Away roster was client inference: ghost markers after forfeit, wrong counts, fresh joiners never saw markers (FR-7/AC-8). | Server sends explicit away data: snapshot `away` list + welcome roster `away` flags (protocol v12); client renders the server list via `mergeAwayRoster`, inference deleted. Integration tests. |
| F5 | Medium | Reconnect retry loop never terminated when the server was unreachable (FR-6/AC-9 edge, NFR-3). | `reconnectTick` finishes to the lobby path at remaining ≤ 0 via `reconnectExpired` (+ unit test). |
| F6 | Low | Ready check counted away seats, so dawn could not skip while a seat was away (FR-2). | `handleReady` uses `activePlayers`. Integration test. |
| F7 | Low | Revive ranges included away seats; an away downed player could be revived (FR-2/FR-4). | `handleRevive` positions from `activePlayers`. Integration test (revive refused; rejoin still downed). |

Protocol bump documented in `shared/src/protocol.ts`: v11 → v12 (welcome away
flags, snapshot away list, `runRestarted` token). FR-9 trailing-field rule kept.

Coverage disagreements accepted: FR-1 (F2), FR-2 (F6/F7), FR-6/AC-8 (F4),
FR-7/AC-9 (F5), FR-8 (F3). Plan compliance: Phase 1 task checkboxes were
unchecked in plan.md; checked by the primary in the fix commit.

### Reviewer `needs` adjudication

The round-1 reviewer asked for a pre-fix `bun run test:e2e:smoke` result to
adjudicate the leave/away paths. That need is superseded: F3/F4 change those
exact paths, so the operative evidence is the post-fix run below.

### Standing override (AC-12 e2e leg)

`tests/e2e/boss.spec.ts` fails on this loaded Windows/Docker host in untouched
code (same failure at base, Phase 3, Phase 4, and both post-fix runs), while
main CI at the base commit is green. Waived on that evidence; PR CI on
ubuntu-latest is the clean-environment gate. All other specs pass locally.

## Fix-round verification (post-fix, primary-run)

- `bun check -b` — clean (253 files)
- `bun lint` — clean
- `bun run test` — 112 files / 1536 tests passed
- `bun run test:integration` — 20 files / 145 tests passed (6 new review tests:
  restart rotation, explicit-leave forfeit, away list lifecycle, dawn skip,
  away-revive refusal)
- `bun run build` — passed
- `bun run test:e2e:smoke` — exit 1 solely on the standing `boss.spec.ts`
  override; `restart.spec.ts` 3/3 passed, including
  "Back to lobby returns the caller to the lobby and shrinks the roster"

## Round 2 — PASS WITH FINDINGS

Same reviewer re-checked fix commit `1f2753e` against F1–F7 and scanned the
fix diff for regressions. All seven round-1 fixes verified correct and
complete; no coverage disagreements; no plan-compliance issues; the `needs`
adjudication above accepted; the `boss.spec.ts` override accepted as
non-blocking. No regressions found (codec size accounting matches the writers,
forfeit-during-dawn and welcome/snapshot away sources consistent).

One new finding, non-blocking:

| ID | Severity | Finding | Disposition |
|----|----------|---------|-------------|
| F8 | Low | F1 wiring has no app-level/e2e regression test: only the pure-helper unit test covers it; integration rejoins pass `welcome.roomCode` explicitly (how the bug was masked). | Accepted residual. Filed as https://github.com/mansyar/emberfall/issues/18 (e2e create-room → drop → auto-reconnect). Fix itself verified by reviewer inspection. |

Final verdict: PASS WITH FINDINGS (round 2 of 2). Review closed.
