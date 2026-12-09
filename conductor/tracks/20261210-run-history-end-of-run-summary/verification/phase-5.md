# Phase 5 Verification — Summary screen completion

- **Track:** 20261210-run-history-end-of-run-summary
- **Phase:** 5 — Summary screen completion
- **Date:** 2026-12-10
- **Branch:** `feat/20261210-run-history-end-of-run-summary`
- **Base:** `78496e6` (chore(conductor): Record phase 4 verified (client identity and records panel))
- **Head:** `baf94c0` + this evidence commit
- **Result:** verified

## Summary

Both endings now carry the run-history completion (FR-8): the app captures
the caller's bests at run start (`runStartBests`, in `handleWelcome` and
`handleRunRestarted`, before issuing a fresh `fetchRecords()`), computes
immediate personal-best callouts from the client-side duration at the end
edge, and refines them when the summary-mount records response lands —
recomputed against the server duration of the row whose `runId` matches the
finished run, then re-shown. The pure helper `computeRecordCallouts`
(records.ts) is quiet with no prior bests, calls out a new best night, a
first victory, or a strictly faster victory (defeats earn the best-night
line only). `formatSummary` (hud.ts, shared by both endings) gains the arena
label, the snapshot embers count, and callout lines — byte-identical when
the new fields are absent. The defeat panel gains the shareable seed with
the victory copy pattern (clipboard → "Copied", unavailable/rejected →
selectable seed + "Press Ctrl+C"), and the victory overlay's re-render
signature covers the new fields so late-arriving callouts re-render without
wiping a "Copied" confirmation. Everything is additive: no fetch failure can
break or delay either summary.

## Commits

| Commit | Subject |
|---|---|
| `344fdbc` | test(client): cover summary record callouts and defeat seed copy (FR-8) |
| `baf94c0` | feat(client): record callouts, labels, and defeat seed copy on summaries (FR-8) |

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Unit (red) | `bunx vitest run tests/unit/client-summary-records.test.ts` | 1 | 13 failed / 2 passed pre-implementation — the 2 passes are the byte-identical `formatSummary` pins (regression net intact before the change); expected test-first red |
| Unit (targeted) | `bunx vitest run tests/unit/client-summary-records.test.ts tests/unit/client-app.test.ts tests/unit/client-revive-ui.test.ts tests/unit/presets.test.ts tests/unit/client-records.test.ts` | 0 | 5 files, 65 tests passed after two fixture fixes: `FakeConnection` gained `sendRecordsRequest`/`sendClearStats` spies (welcome/end now fetch records), and the hud copy test stubs an `HTMLElement` global for Node |
| Unit (brief) | `bun run test:unit` | 0 | 104 files, 1603 tests passed |
| Full verify (1) | `bun run verify` | 1 | Typecheck (286 files) and lint passed; format check flagged `hud.ts` and the new test — fixed with `bun run fmt` |
| Full verify (2) | `bun run verify` | 0 | Typecheck, oxlint, format check (313 files), unit tests, client+server build — all green |
| E2E | `bun run test:e2e` (against `DEV_TOOLS=1` dev server, `DATABASE_PATH` pointed at a temp file) | 0 | 28 passed (6.8m) first try |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-8 / AC-11 (callouts) | New best night, first victory, and fastest victory are called out when the just-finished run sets them; quiet otherwise | `client-summary-records.test.ts` `computeRecordCallouts`: prior-null quiet; first victory (prior fastest null); best-night + fastest together; faster alone; defeat earns best-night only; tie and slower victories quiet; no-record run quiet. App wiring computes immediately at the end edge and refines on the records response by `runId` (server duration, client fallback) | verified |
| FR-8 (labels + embers) | Both endings show difficulty + arena labels and the snapshot embers count when present | `formatSummary` renders `Blaze · Ruined Chapel · Embers 7` after the unchanged `Nights/Kills/Revives · preset` base; app passes `arena: message.arenaId` and the local player's snapshot `embers` into both summaries (`client-app.test.ts` end-overlay test now expects `embers: 1` in the victory `show` call) | verified |
| FR-8 (defeat seed) | Defeat summary offers the copyable seed with "Copied" feedback, mirroring victory | Hud copy tests: seed from the summary lands in `#ended-seed`; click writes it via `navigator.clipboard` and flips to "Copied"; clipboard absent → "Press Ctrl+C" fallback without throwing; seed line clears when a summary carries no seed. Markup in the ended panel (`#ended-seed`/`#ended-copy`), wired optionally via lookup like the controls hint | verified |
| AC-11 (existing summaries unchanged) | Prior summary content/actions keep working; output byte-identical without the new fields | Pins in `presets.test.ts` and `client-revive-ui.test.ts` pass unmodified; new pin cases cover absent-fields output; victory overlay dedupe preserved (same summary keeps "Copied", added callouts re-render and reset the label) | verified |

## Evidence paths

- `tests/unit/client-summary-records.test.ts` — callout conditions, format pinning, defeat copy (success + fallback + clear), victory re-render signature
- `tests/unit/client-app.test.ts` — end-state routing carries `embers` into the victory summary; welcome/end fetch paths exercised against the fake connection
- `tests/unit/presets.test.ts`, `tests/unit/client-revive-ui.test.ts` — pre-existing `formatSummary` pins, green unmodified

## Deviations

| File | Reason |
|---|---|
| `client/src/ui/records.ts` | Outside Touches (brief directed). `computeRecordCallouts` + `FinishedRunSummary` live in the records domain module, which already imports the label maps and duration formatter |
| `client/index.html` | Outside Touches (brief directed). `#ended-seed` line and `#ended-copy` button added to the defeat panel markup; hud.ts consumes them optionally (absent = no-op), mirroring the controls-hint precedent |
| `tests/unit/client-app.test.ts` | Outside Touches (brief anticipated). Victory `show` assertion gains `embers: 1` (the local player's snapshot count now rides along); `FakeConnection` gains `sendRecordsRequest`/`sendClearStats` spies because welcome and the end edge now fetch records |

## Notes

- Label source choice (brief asked to verify first): `lobby.ts` imports only
  `@emberfall/shared` and game constants — it does not import `hud.ts`, so
  `hud.ts` safely imports `ARENA_LABELS` from `./lobby` (no cycle). The
  difficulty label keeps hud's existing exhaustive `formatPresetName`.
- Callout timing: the summary renders immediately with callouts from the
  client-side run duration; the end-edge `fetchRecords()` response (which
  includes the just-recorded run) then refines via the matched row's server
  `durationS`, falling back to the client duration when no row matches
  (e.g. store-less or tokenless runs stay quiet). Re-shows are generation-
  safe: victory dedupes on its signature, hud re-render is idempotent text.
- `runStartBests` is captured before the fresh fetch at both welcome and
  restart, so the comparison is always against pre-run bests; the fetch
  itself only advances the panel/`lastRecordsBests` cache.
- The defeat copy handler guards its selection fallback for non-DOM
  environments (the victory overlay's pre-existing pattern is unchanged).
- The E2E dev server ran with `DATABASE_PATH` pointed at a temp file
  (deleted afterwards); no `data/` database was written by this phase's
  runs. Format fixes from `bun run fmt` are folded into the feature commit.
