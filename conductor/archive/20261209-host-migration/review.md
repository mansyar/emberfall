# Review: Host migration

- **Track:** `20261209-host-migration`
- **Type:** `feature`
- **Branch:** `t3/complete-host-migration-track`
- **Range:** `49592a94b15dc9cf6a7513973c58da34ddd6c211..8757d98`
- **Date:** `2026-12-09`
- **Verdict:** `PASS`

## Summary

Core host mechanics are sound and all configured checks are green at HEAD
`a445634` (verify, integration 159/159, coverage, host e2e 2 passed, smoke
25/25): creator-host, join-sequence promotion funneled through
`RoomRegistry.leaveRoom` for both explicit leave and window expiry,
no-reclaim, and the active-player snapshot `isHost` bit all behave as
specified. One High defect blocks: an away (in-reconnect-window) host is
invisible — `isHost` is stamped only on active SnapshotPlayers and away
`RosterEntry` records carry no host flag — so a late joiner cannot see the
correct host while the host is away (FR-5) and promotion to an
away-but-unexpired seat-holder, an explicit spec edge case, produces no
badge or toast (FR-6). The AFK half of AC-4 is also only argued by absence
of any AFK mechanism rather than behaviorally tested (F2, Medium).

**Round 2 (delta re-review, `608a344..83d9576`): PASS.** Phase R1 resolved
F1–F4: away roster entries (snapshot and welcome) now carry `isHost`
(protocol v15), the server stamps it, and the client badges an away host
and toasts promotion to an away seat-holder; idle-host retention and the
hostless registry state are pinned by behavioral tests; the badge CSS is
grouped. No new findings. See "Round 2" below.

## Verification

Freshness reuse: `verification/integrated.md` passed all required layers at
`a445634` (= HEAD, zero code diff since), so its results are reused.

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| test | `bun run verify` (unit 1514) | pass | `verification/integrated.md` |
| integration | `bun run test:integration` | pass (159/159) | `verification/integrated.md` |
| coverage | `bun run test:coverage` | pass (1673; statements 88.21%) | `verification/integrated.md` |
| lint/typecheck/build | within `bun run verify` | pass | `verification/integrated.md` |
| e2e | `bun run test:e2e:smoke` | pass (25/25 incl. host 2) | `verification/integrated.md`, `verification/phase-3.md` |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T2 | `tests/integration/host-migration.test.ts` + `verification/phase-1.md` | covered |
| FR-2 | P1.T3 | `tests/integration/host-migration.test.ts` (leave + expiry promotion) | covered |
| FR-3 | P1.T3 | `tests/integration/host-migration.test.ts` (in-window keeps host; expired rejoin non-host) | covered |
| FR-4 | P1.T3, R1.T2 | downed half `tests/integration/host-migration.test.ts:188`; idle half R1 test `:311` (F2 resolved) | covered |
| FR-5 | P1.T1, R1.T1 | integration + e2e late-joiner for active hosts; away-host flagged on snapshot + welcome rosters (F1 resolved) | covered |
| FR-6 | P2.T1-T3, R1.T1 | `tests/unit/client-host.test.ts` + `tests/e2e/host.spec.ts`; away-host badge + promotion toast (F1 resolved) | covered |
| FR-7 | P1.T3 | `tests/integration/host-migration.test.ts:207` + `server/src/rooms.ts:226-228` (weak intermediate assertion — F3) | covered |
| NFR-1 | P1.T1-T3 | diff confined to shared/server/client metadata paths; `verification/integrated.md` | covered |
| NFR-2 | P1.T1 | `shared/src/protocol.ts` + `codec.ts` flags bit; version convention — see F1 fix | covered |
| NFR-3 | P1.T2 | `server/src/rooms.ts` (in-memory `hostId`/`joinSeq` only) | covered |
| AC-1 | P1.T4 | integration leave-promotion test | covered |
| AC-2 | P1.T4 | integration window-keeps-host + rejoin test | covered |
| AC-3 | P1.T4 | integration expiry-promotion + no-reclaim test | covered |
| AC-4 | P1.T3, P1.T4, R1.T2 | downed half + idle-host behavioral test (F2 resolved) | covered |
| AC-5 | P3.T1, R1.T1 | `tests/e2e/host.spec.ts` active-host scenarios + R1 integration/unit away-host scenarios (F1 resolved) | covered |
| AC-6 | P1.T4, P3.T2 | integration creator + last-leave tests; `verification/integrated.md` | covered |

## Findings

### Critical

- <none>

### High

- **F1 — Away host invisible: late joiner sees no host; promotion to an away seat-holder is silent**
  - **File:** `server/src/session.ts:200`
  - **What:** Away roster entries carry no `isHost`: `awayRoster` pushes only `{id, displayName, away:true}`, `RosterEntry` (`shared/src/protocol.ts:196-201`) has no host field, `client/src/app.ts:486-495` drops any host flag for away entries, `client/src/ui/hud.ts:386-396` renders `[Away]` and continues before the host badge, and `detectHostChange` (`hud.ts:66`) scans only active players. Codec snapshot away entries write only two strings (`shared/src/codec.ts:1647`).
  - **Why:** While the host is inside the 60s reconnect window no snapshot player carries `isHost`, so a late joiner sees no host (FR-5). Promotion to the earliest-joined away seat-holder — explicitly required by the spec edge cases ("promotion targets seat-holders whose window has not expired, earliest join order first", spec.md:90-92) — is silent: no badge, no toast (FR-6/AC-5). The integration `hostIds()` helper only inspects `players[]`, enshrining the invisibility.
  - **Fix:** Carry `isHost` on away entries end-to-end: add `RosterEntry.isHost`; pack a host bit into the snapshot away encoding in `shared/src/codec.ts` (flags byte per away entry; update size estimate at `codec.ts:338` and the welcome-roster branch at `codec.ts:520`/`1525` consistently; follow the protocol versioning convention in `protocol.ts`); stamp it in `awayRoster` (`server/src/session.ts:195-204`); thread it in `client/src/app.ts:486-495`; render `[Host]` alongside `[Away]` in `hud.ts` instead of continuing past it; make `detectHostChange` consider players plus away entries so promotion to an away seat-holder toasts at promotion time. Add integration coverage: late joiner while host is away sees the away host flagged; host leaves while next-in-line is away-unexpired → away seat-holder becomes host (flagged, toast fires); then expiry promotes the next active player.
  - **Requirement:** FR-5 (also FR-6, AC-5)
  - **Test gap:** away-host visibility + away promotion integration tests; `detectHostChange` away cases; codec round-trip for flagged away entries.

### Medium

- **F2 — AC-4 AFK half has no behavioral test**
  - **File:** `tests/integration/host-migration.test.ts:188`
  - **What:** The suite tests a downed host retaining host but no AFK/idle host case; `verification/phase-1.md:37` substitutes grep reasoning ("server has no AFK state or timer") for the promised test. No AFK mechanism exists in `server/src`/`client/src` today (validated by grep), so retention holds by construction but nothing pins it.
  - **Why:** Plan P1.T4 and AC-4 promise "AFK/downed keeps host" verification; a future AFK implementation or idle sweep could demote an idle host without any test failing.
  - **Fix:** Add a behavioral integration test: an active host that sends no input/state for a sustained period while peers act retains `isHost`.
  - **Requirement:** AC-4 (FR-4)
  - **Test gap:** idle-host retention integration test.

### Low

- **F3 — Last-leave hostless assertion is masked by next-join host adoption**
  - **File:** `tests/integration/host-migration.test.ts:207`
  - **What:** The test observes only that the next joiner becomes host, which `joinRoom`'s adoption check (`server/src/rooms.ts:212`) guarantees even if `leaveRoom`'s `hostId = null` (`rooms.ts:228`) were removed (validated by reading).
  - **Why:** FR-7's hostless intermediate state has no socket observer; deleting line 228 would stay green.
  - **Fix:** Add a small `RoomRegistry` unit test asserting `room.hostId === null` (and `emptySinceMs` set) immediately after the solo `leaveRoom` call.
  - **Requirement:** FR-7
  - **Test gap:** registry-level hostless assertion.

- **F4 — `.hud-roster-host` duplicates `.hud-roster-tag` declarations**
  - **File:** `client/src/styles/hud.css:330`
  - **What:** `.hud-roster-host` duplicates every declaration of `.hud-roster-tag` (hud.css:322-328) except `color: var(--color-fire-mid)` (validated by reading).
  - **Why:** Duplicated declarations drift independently.
  - **Fix:** Group shared declarations under `.hud-roster-tag, .hud-roster-host { ... }`; leave `.hud-roster-host` with only its color.
  - **Requirement:** none
  - **Test gap:** none.

## Overrides

- <none>

## Plan compliance

Every phase and task (P1.T1-P1.T4, P2.T1-P2.T3, P3.T1-P3.T2) is checked off
with its checkpoint (`a97fb47`, `fc6d59a`, `cc7dee0`) and evidence file; no
phase is marked verified without evidence. Phase 1's AC-4 AFK claim
overstates grep reasoning as verification (F2). Phase 2's recorded deviation
(no DOM-level HUD unit test; badge covered by Phase 3 e2e) is documented in
`verification/phase-2.md`. The product+test diff is within the union of
phase Touches; the sole outside-Touches change is the user-directed
phase-agent model setting (commit `2c98f4d`), reported in
`verification/integrated.md` deviations. Conductor state files were excluded
from code review.

## Out of scope

- The AFK badge/timer system itself (GDD D30/D73) — future track; only the no-demote guarantee is this track's concern (F2).
- Lobby Start gate / D78 "controls difficulty and start" beyond creator-at-creation — deferred to RM-21 per spec assumptions.
- Cross-version client compatibility for snapshot host bits — same-version clients only (spec NFR-2).
- Pre-existing inline player-facing literals in `client/src/ui/hud.ts` (e.g. `[Away]`); the new `[Host]` badge/toast follow local precedent.

## Debt

- <none — F1-F4 resolved in Review Fixes Phase R1 (checkpoint `83d9576`)>

## Doc sync

`none` — post-review sync complete: `conductor/product-guidelines.md` already describes D79 host promotion; no product/tech-stack/README changes required (recorded in `verification/integrated.md` and metadata `doc_sync`).

## Round 2

Delta re-review of `608a344..83d9576` (fresh reviewer, round 2 of 2): **PASS**, no new findings.

| Finding | Resolution | Evidence |
| --- | --- | --- |
| F1 (High) | resolved | `server/src/session.ts` stamps `isHost` on away + welcome rosters; `shared/src/codec.ts` away flags byte + welcome bitmask (protocol v15); client `[Host]` badge for away hosts and `detectHostChange` toasts away promotion. Tests: `tests/integration/host-migration.test.ts:237,272`, `tests/unit/protocol-codec.test.ts:111`, `tests/unit/client-host.test.ts:79-103` |
| F2 (Medium) | resolved | Idle-host retention integration test `tests/integration/host-migration.test.ts:311` |
| F3 (Low) | resolved | Hostless registry pin `tests/unit/reconnect-session.test.ts:228` |
| F4 (Low) | resolved | Grouped badge CSS `client/src/styles/hud.css:322-333` |

Verification freshness: orchestrator `bun run verify` exit 0 at the identical code tree; `verification/phase-R1.md` records integration (162 passed) and coverage (88.27% statements) at that head.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 1 | 1 | 2 | 0 |
| 2 | PASS | 0 | 0 | 0 | 0 | 4 |
