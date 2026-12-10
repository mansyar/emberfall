# Phase 4 Verification — Client identity and lobby Records panel

- **Track:** 20261210-run-history-end-of-run-summary
- **Phase:** 4 — Client identity and lobby Records panel
- **Date:** 2026-12-10
- **Branch:** `feat/20261210-run-history-end-of-run-summary`
- **Base:** `2e88993` (chore(conductor): Record phase 3 verified (records protocol))
- **Head:** `4ca1fc7` + this evidence commit
- **Result:** verified

## Summary

The client now mints its persistent D103 identity once at startup
(`client/src/settings/identity.ts`: localStorage key `emberfall.identity.v1`,
JSON `{token}`, tolerant load that heals missing/corrupt/wrong-shape values
to a fresh UUID, `crypto.randomUUID()` with a `getRandomValues` UUIDv4
fallback, blocked storage never throws) and sends it as `identityToken` on
every join — fresh, by-code, and reconnect rejoin alike (`sendJoin` trailing
param in `connection.ts`; both `app.ts` call sites). The lobby gains a
Records panel (`client/src/ui/records.ts`, markup in `client/index.html`
between the form and the settings control): toggle with `aria-expanded`,
bests first (Best night, Most revives, Fastest victory as `m:ss` or `—`,
Total runs), then recent runs newest-first (locale date, Victory/Defeat,
difficulty/arena labels from canonical maps in `lobby.ts` mirroring the
pickers, nights reached), an empty state before the first recorded run, and
a confirm-gated "Clear my stats" (inline two-step confirm, never beside the
ready-up/join actions, no `window.confirm`) that empties the panel on the
server ack. Fetch triggers: panel open, socket open while the panel is open,
and lobby re-show (`showLobbyScreen`) so a just-ended run appears without
reopening. The Phase 3 ignore-cases in the connection switch are replaced by
dispatch to optional `onRecordsResponse`/`onRecordsCleared` handlers.

## Commits

| Commit | Subject |
|---|---|
| `a3af3d3` | test(client): cover D103 identity and records panel (FR-2, FR-9) |
| `4ca1fc7` | feat(client): D103 identity, join wiring, and lobby Records panel (FR-2, FR-9) |

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Unit (red) | `bunx vitest run tests/unit/client-identity.test.ts tests/unit/client-records.test.ts` | 1 | Both files failed module-not-found pre-implementation — expected test-first red |
| Unit (targeted) | `bunx vitest run tests/unit/client-identity.test.ts tests/unit/client-records.test.ts tests/unit/client-app.test.ts` | 0 | 3 files, 24 tests passed (new identity + records suites, existing app suite with the 6th `sendJoin` arg) |
| Unit (brief) | `bun run test:unit` | 0 | 103 files, 1588 tests passed |
| Full verify (1) | `bun run verify` | 1 | Typecheck: indexed label access under `noUncheckedIndexedAccess` (`string | undefined`) — fixed with `??` fallback |
| Full verify (2) | `bun run verify` | 1 | Typecheck: DOM lib types `hidden` as `string \| boolean`, not assignable to the seam's `boolean` — seam widened to `string \| boolean` |
| Full verify (3) | `bun run verify` | 1 | Format check flagged `client/src/settings/identity.ts` — fixed with `bun run fmt` (1 file) |
| Full verify (4) | `bun run verify` | 0 | Typecheck (285 files), oxlint, format check (312 files), unit tests, client+server build — all green |
| E2E | `bun run test:e2e` (against `DEV_TOOLS=1` dev server, `DATABASE_PATH` pointed at a temp file) | 0 | 28 passed (7.1m) first try — the known pond load flake did not trigger |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-2 (client) | Client mints/stores its D103 identity and sends token+name at join; identity kept current across joins | `client-identity.test.ts`: mint persists under `emberfall.identity.v1` and is reused verbatim; corrupt JSON, wrong shapes (`{token:42}`, `{}`, `[]`, bare string), empty and non-UUID tokens all heal to a fresh persisted UUID; throwing storage and no storage both return a UUID without throwing; two mints differ; `storeIdentityToken` round-trips and never writes an empty token. `client-app.test.ts` proves the minted UUID rides on the fresh join's `sendJoin`; the rejoin call site passes it too (same `identityToken` const) | verified |
| AC-11 (panel) | Panel reachable from the lobby without starting a run; bests first, then recent runs (date, outcome, difficulty, arena, nights); empty state before first recorded run; fetch on open | `client-records.test.ts`: bests render first (`10`/`5`/`5:00`/`25`), run lines newest-first with Victory/Defeat, Blaze/Ember, Ruined Chapel/The Frozen Pond, Night 10/4, locale dates; empty response shows the empty state with a `—` fastest victory; unknown ids fall back to the raw wire strings; toggle flips `hidden`+`aria-expanded` and fires exactly one fetch per open; `refresh()` fetches only while open (wired to socket-open and lobby re-show in `app.ts`) | verified |
| AC-10 (UI) | Clear is confirm-gated and distinct; empties the panel on server ack | `client-records.test.ts`: first Clear click shows the inline confirm and sends nothing; Cancel sends nothing and restores the button; Confirm fires exactly one clear request; `showCleared()` renders the empty state with zeroed bests. Markup sits outside the lobby form, away from both entry actions; no `window.confirm` anywhere | verified |
| FR-9 | History is fetchable from the lobby before any join | Panel callbacks go straight to `sendRecordsRequest(identityToken)` with no seat/join precondition (seams from Phase 3); opening the panel before the socket is ready fetches on socket open via `recordsPanel.refresh()` in `onOpen`; fields are pre-filled with zeroed bests in markup so the panel is coherent before the first response | verified |

## Evidence paths

- `tests/unit/client-identity.test.ts` — D103 mint/persist/heal/blocked-storage coverage
- `tests/unit/client-records.test.ts` — panel rendering, empty state, confirm-gated clear, refresh gating
- `tests/unit/client-app.test.ts` (join test) — the app sends the minted identity UUID on join
- `client/index.html` + `client/src/styles/lobby.css` — panel markup and minimal styling (inspected via E2E lobby flows)

## Deviations

| File | Reason |
|---|---|
| `client/src/styles/lobby.css` | Outside Touches (brief anticipated). Minimal Records panel styles appended: panel grid, bests layout, `white-space: pre-line` run lines, confirm block, and `[hidden]` overrides so `display: grid` never fights the hidden attribute. Reuses existing `--space-*`/`--color-text-muted` tokens and `button`/`pixel-panel` classes |
| `client/src/app-types.ts` | Outside Touches (brief anticipated). `ConnectionView` Pick list gains `sendRecordsRequest`/`sendClearStats` so the app can send through the narrowed view; fakes cast through `unknown`, so no fake changes were needed |
| `tests/unit/client-app.test.ts` | Outside Touches. The fresh-join `sendJoin` assertion gains the 6th argument (`expect.stringMatching` UUID) — the smallest update for the new identity param |

## Notes

- `client/src/ui/lobby.ts` (in Touches) gained only the exported
  `DIFFICULTY_LABELS`/`ARENA_LABELS` maps mirroring the index.html `<option>`
  text ("Ember/Blaze/Inferno", "The Campsite/Ruined Chapel/The Frozen Pond");
  `LobbyForm` behavior is unchanged and the Records panel imports the maps so
  history rows use the lobby's own words.
- The identity module deliberately stores no display name: the name already
  lives in the lobby form/settings and the server snapshots it per run at
  join (Phase 2). The `identityToken` is sent on reconnect rejoins too; the
  server's rejoin path keeps the seat's existing token and only refreshes the
  name snapshot, so this is safe and keeps the name current.
- The panel is constructed optional-tolerantly (EscMenu precedent): all 12
  element lookups must succeed or the panel is `null` and every use no-ops,
  which keeps every pre-existing app test with fake lookups green untouched.
- The structural element seams type `hidden` as `string | boolean` because
  this project's DOM lib types the real property that way; the panel only
  ever assigns booleans.
- The E2E dev server ran with `DATABASE_PATH` pointed at a temp file
  (deleted afterwards), so no `data/` database was written by this phase's
  E2E run; the client identity minted during E2E lived only in the browser
  contexts' localStorage.
