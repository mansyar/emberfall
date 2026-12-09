# Phase 2 Verification — Client host badge + promotion toast

- Track: 20261209-host-migration (Host migration)
- Phase: 2
- Date: 2026-12-09
- Branch: t3/complete-host-migration-track
- Base: 4bb27ed4b859fe070fa4a8645f2260f98416e00a
- Head (task commits): 6097a516c712888f63882a97c0fb5fa18b5f04a2 (this evidence file is committed on top)
- Result: verified

## Commits

| Task | Commit | Subject |
| --- | --- | --- |
| P2.T1 | 7b85da0292b86a321cbf0d155f495f0569519573 | feat(client): show host badge in roster |
| P2.T2 (+ tests) | 6097a516c712888f63882a97c0fb5fa18b5f04a2 | feat(client): toast on host change |

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| unit (T1) | `bun run test:unit -- tests/unit/client-host.test.ts` | 0 | 96 files, 1509 tests passed (script runs the whole unit suite) |
| fmt check probe | `bun run fmt:check ...` | 1 | No such script — repo exposes `bun fmt` (verify runs `bun fmt --check`) |
| fmt check (red) | `bun fmt --check client/src/ui/hud.ts client/src/app.ts tests/unit/client-host.test.ts` | 1 | `tests/unit/client-host.test.ts` needed formatting |
| fmt fix | `bun fmt tests/unit/client-host.test.ts client/src/ui/hud.ts client/src/app.ts` | 0 | 1 file formatted, 2 unchanged; included in the P2.T2 commit |
| unit (T2) | `bun run test:unit -- tests/unit/client-host.test.ts` | 0 | 96 files, 1514 tests passed |
| verify | `bun run verify` | 0 | check + lint + fmt --check + unit + build all passed (own foreground run) |

Integration and e2e were not run: Phase 3 owns them.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-6 (badge half) | Roster shows a host badge on the host | `HudRosterEntry.isHost` threaded as `player.isHost === true` from the snapshot mapping in `client/src/app.ts`; `Hud.updateRoster` renders `[Host]` (title "Room host", class `hud-roster-host` in `hud.css` next to `.hud-roster-tag`) on the single `isHost` entry, never on away entries (away branch continues first); host flag is in `buildRosterSignature` so the badge appears/disappears on change. Tests: "host badge roster signature" in `tests/unit/client-host.test.ts` | verified (client half) |
| FR-6 (toast half) / AC-5 (client half) | A host change produces a visible toast naming the new host, exactly once | Pure `detectHostChange(lastKnownHostId, players)` in `client/src/ui/hud.ts` tracks the last known host id; `app.ts` fires `hud.setToast('<name> is now the host')` only on a non-null new host differing from the last known id, and resets the tracker wherever toast/roster state resets (welcome, run-restarted, lobby screen, plus `leaveRoom`). Tests: "detectHostChange" — initial host silent, A→B toasts naming B once, absent-then-returning same host silent, local-player promotion toasts | verified (client half; two-client E2E is Phase 3) |

## Files changed

- `client/src/ui/hud.ts` — `HudRosterEntry.isHost`; exported `buildRosterSignature` (now includes the host flag) used by `Hud.updateRoster`; `[Host]` badge rendering after the away branch; exported pure `detectHostChange`.
- `client/src/app.ts` — snapshot mapping threads `isHost: player.isHost === true`; `lastKnownHostId` state wired to `detectHostChange` + `hud.setToast(...)`; tracker resets at welcome / run-restarted / lobby / leave.
- `client/src/styles/hud.css` — `.hud-roster-host` badge class next to `.hud-roster-tag`.
- `tests/unit/client-host.test.ts` — new: roster-signature host-flag tests and `detectHostChange` tests (initial, A→B once, absent-return, local promotion, hostless).

No `shared/**`, `server/**`, or `tests/e2e/**` changes (Phase 3 owns e2e).

## Deviations

None. No HUD DOM-rendering test was added: the existing unit setup has no DOM `createElement` harness, and the brief's minimum is pure-function tests plus app wiring, which is what `tests/unit/client-host.test.ts` covers (badge flag reaching the entry/signature and the away-merge never marking away seats as host).

## Notes

- Toast semantics follow the brief exactly: first host seen after joining is recorded silently (no spurious toast for late joiners/creators — including a local player promoted while they were the initial recorded host, which cannot happen since promotion only fires on an A→B id change); a host absent from `players[]` (away inside the reconnect window) leaves the tracker untouched, so the same host returning does not toast; the renderer only toasts when both the previous and new host ids are non-null and different.
- The welcome roster carries no `isHost` (Phase 1 added it to snapshots only), so the badge appears on the first snapshot after joining; the tracker likewise records the host from snapshots, reset on welcome so a new room never inherits a stale id.
- `buildRosterSignature` was extracted as an exported helper (same string composition as before, plus the host segment) so the dedupe behaviour is unit-testable without a DOM.

## Primary verification

Primary agent independently re-ran the phase check on head `8dbd29f`:

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| verify | `bun run verify` | 0 | check + lint + fmt --check + unit + build passed |

Guard (`phase_guard.py`): working tree clean, no state/secret violations, no files outside Touches, `can_squash: true`.
