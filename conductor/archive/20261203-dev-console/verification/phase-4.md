# Phase 4 — Client Overlay and Window API

| Field | Value |
| --- | --- |
| Track | `20261203-dev-console` |
| Phase | 4 |
| Date | 2026-12-03 |
| Branch | `chore/20261203-dev-console` |
| Base | `913118e860f67459daf1bfb8cca24e501d17654e` |
| Head | `bc5474569e27a0f4ffc5d396711cf2648f1c5b8d` |
| Result | verified |

## Goal

A tester who opens `/?dev=1` can press backtick to open a console, run any dev
verb, see the result, recall history, autocomplete, and drive the same command
from `window.__emberfallDebug.dev("state")`. E2E `?debug=1` stays untouched.

## Commits

| Commit | Subject |
| --- | --- |
| `a1fc9b868f34bc88074b800c684927fe37a3b5b9` | `feat(client): route dev text frames over the socket` |
| `991e0418ca12bfa7acbc84ee6b718137f163aa46` | `feat(client): add dev command history and completion` |
| `bc5474569e27a0f4ffc5d396711cf2648f1c5b8d` | `feat(client): add the ?dev=1 console and window dev API` |

## Files

New:

- `client/src/dev/frames.ts` — tolerant `devResult`/`devEvent` parser and `DEV_COMMAND_MAX`.
- `client/src/dev/history.ts` — 100-entry recall with consecutive dedupe and draft restore.
- `client/src/dev/autocomplete.ts` — pure Tab completion from the verb table and real content ids.
- `client/src/dev/console.ts` — DOM-free console controller (open/close, submit, log, requests, history, completion, events, destroy).
- `client/src/dev/dom-view.ts` — DOM adapter for backtick/Escape, form submit, input keys, and log rendering.
- `client/src/styles/dev.css` — fixed bottom overlay styling.
- `tests/unit/client-dev-frames.test.ts`
- `tests/unit/client-dev-history.test.ts`
- `tests/unit/client-dev-autocomplete.test.ts`
- `tests/unit/client-dev-console.test.ts`
- `tests/unit/client-dev-flags.test.ts`

Modified:

- `client/index.html` — overlay markup and the `dev.css` link after `dawn.css`.
- `client/src/debug.ts` — `isDevConsoleEnabled`, optional `dev()`, optional dev runner on `installDebugHook`.
- `client/src/net/connection.ts` — tolerant text-frame routing and `sendDevCommand`.
- `client/src/main.ts` — creates the console after a joined `?dev=1` room, wires results/events, installs and removes the hook, forwards local `invulnerable`.
- `client/src/game/game.ts` — `debugSetInvulnerable(on)`; `debugInvulnerableOn()` delegates.

No changes to `server/**`, `shared/**`, `content/**`, or `PROTOCOL_VERSION`.

## Command outcomes

`bun run verify` — exit 0:

- `bun check -b`: no type errors in 117 files.
- `bun lint` (oxlint): no findings.
- `bun fmt --check`: all 136 files formatted.
- `bun run test`: 52 files, 632 tests passed (598 pre-existing + 34 new).
- `bun run build`: client built 893 modules; server bundled 120 modules.

## FR-12 evidence

- `client/index.html` carries the `#dev-console` section with the log, form, and
  `maxlength="512"` input; it starts `hidden` and only `DomDevConsoleView` shows it.
- `main.ts` constructs `DevConsole` inside `handleWelcome`, only when
  `isDevConsoleEnabled(window.location.search)` is true, so production and the
  `?debug=1` E2E never bind the overlay.
- `DevConsole` binds backtick toggle/Escape close through the view, focuses the
  input on open, blurs on close, submits non-empty trimmed input, echoes
  `> command`, renders output plus pretty JSON data, and caps the transcript at
  200 lines.
- History keeps 100 commands, drops consecutive duplicates, recalls with
  Up/Down, and restores the draft after the newest entry.
- Tab completion covers verbs, `card <id>`, and `spawn`/`spawnAt <enemyId>` from
  `@emberfall/content`; unknown prefixes return `null`.
- `GameConnection.sendDevCommand` writes
  `{"type":"dev","command":...,"requestId":...}` as a text frame and returns
  false when closed, empty, or over 512 characters. `receive` handles strings
  before the binary codec, routes `devResult`/`devEvent` to optional handlers,
  and warn-ignores malformed or unknown text.
- `window.__emberfallDebug.dev(command)` is installed with `?dev=1` and delegates
  to `DevConsole.request`; if the console is absent it rejects with
  `The dev console is not available.` The `?debug=1` hook keeps only the original
  six members.

## NFR-4 evidence

The console logs the echoed command immediately and resolves the Promise from
the same socket `message` event that delivered the server's `devResult`; there
is no polling or extra round trip on the client. Unit tests cover the
request/result correlation, matching request ids, unmatched results, and the
5-second client timeout. Wall-clock acknowledgement and 2-second snapshot
visibility are exercised by the Phase 5 two-client E2E; this phase does not run
a browser.

## AC-8 evidence

`tests/unit/client-dev-flags.test.ts` proves `isDevConsoleEnabled` is true only
for `?dev=1` and that `isDebugEnabled` is unchanged for `?debug=1`.
`tests/unit/client-dev-console.test.ts` drives the controller through a fake
view: toggle/focus/blur, one-frame submit, result rendering, failure rejection,
timeout, closed-socket rejection, size limit, Up/Down draft preservation, Tab
completion, event formatting, log cap, and destroy. The debug hook's optional
runner is the same `DevConsole.request` path, so the overlay and
`window.__emberfallDebug.dev()` share one implementation.

## Deviations

None. Every change stayed inside the brief's `Touches` list.

## Known limits

- No browser or E2E run in this phase (Phase 5 owns it), so the overlay has not
  been exercised in a real DOM.
- The console exists in the client bundle but is only instantiated after a
  successful join with `?dev=1`; production gating on the server remains Phase 1
  and Phase 5's responsibility.
- Command results depend on `DEV_TOOLS=1` on the server; with dev tools off the
  request times out or the socket rejects it as a normal protocol error.

## Primary verification

Independent rerun at `bc54745` on 2026-12-03:

| Check | Result |
| --- | --- |
| `bun run verify` | exit 0: 117 files typechecked, oxlint clean, 136 formatted, 52 files / 632 tests, client 893 modules (445.74 kB), server 161.67 kB |
| `bun run test:integration` | exit 0: 10 files / 83 tests |
| Diff `913118e..HEAD` | 17 files, +1521/-9; only `client/**`, `tests/unit/client-dev-*`, and this evidence file |
| Server/shared/content edits | none |
| Production gate | unchanged; `main` still creates the console only after a joined `?dev=1` room |

Browser proof with `DEV_TOOLS=1` and `http://localhost:5173/?dev=1`
(Playwright, 1280x720, room created as `Probe`):

- `window.__emberfallDebug.dev('state')` resolved `{ok: true, night: 1}`.
- Backtick opened the overlay and focused `#dev-console-input`.
- `state` produced JSON, `help` contained `spawnAt`, and `night 4` changed
  `#night-label` to `Night 4`.
- `invuln on` logged `event invulnerable ... on`.
- Backtick closed the overlay; no page errors or console errors were recorded.

The temporary probe script lived under `.conductor/` and was removed. No
Docker or committed E2E was run in this phase; Phase 5 owns both.

