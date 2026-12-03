# Dev Console — Phase 1 Verification

- **Track:** `20261203-dev-console` — Dev Console
- **Phase:** 1 — Server Gate, Transport, and Inspection
- **Date:** 2026-12-03
- **Branch:** `chore/20261203-dev-console`
- **Base commit:** `adbe8cbaa741ae711e8c024e8f2b703a8ae7bce9`
- **Code head:** `2e95278` (`test(dev-console): cover gate, parser, and inspection commands`)
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| static + unit + build | `bun run verify` | 0 | `bun check -b` clean (105 files); `oxlint` clean; `bun fmt --check` clean (123 files); 522 unit/integration tests in 45 files; client and server builds succeeded |
| integration | `bun run test:integration` | 0 | 73 tests in 10 files, including the new `dev-console` suite |

Run separately on Windows so each layer's exit code is unambiguous; both are the
two halves of the phase command `bun run verify && bun run test:integration`.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | With `DEV_TOOLS` unset, a text frame is rejected and no dev handler is reachable; the normal suite is unchanged. | `tests/integration/dev-console.test.ts` → "rejects a text frame when DEV_TOOLS is unset" asserts a binary `protocol_error` ("Frames must be binary.") and no text result; all pre-existing suites pass unchanged. | pass |
| AC-2 | In dev mode, `help`/`state`/`players`/`enemies`/`cards`/`loadout` return current server truth. | `tests/unit/dev-inspect.test.ts` covers each verb against a real `createWorld` + `Room`; `tests/integration/dev-console.test.ts` covers each verb over a live socket. | pass |
| AC-9 | Malformed, oversized, unknown, out-of-range, and unjoined commands return errors without stopping the tick. | `tests/unit/dev-parser.test.ts` (invalid JSON, non-object, bad/oversized command, byte cap incl. multi-byte, requestId); `tests/integration/dev-console.test.ts` (malformed, unknown, oversized, unjoined, then a successful `state`). | pass |

Out-of-range values belong to Phase 2/3 commands and are not part of this
phase's inspection surface; command-shape bounds are covered here.

## What changed

- `server/src/dev.ts` — socket-free dev module: constants (`DEV_FRAME_MAX_BYTES`
  4096, `DEV_LOG_CAP` 50, `DEV_COMMAND_MAX` 512), `parseDevFrame` with byte-first
  cap and requestId echo, bounded `DevLog`, and an allowlist
  `executeDevCommand` dispatcher for `help`, `state`, `players`, `enemies`,
  `cards`, `loadout`, and `log`.
- `server/src/server.ts` — `ServerOptions.devTools`, `DEV_TOOLS === '1'`
  resolved once at creation, `handleDevText` branch ahead of the binary path
  with `not_joined` / `no_room` rejection, one JSON `devResult` per attempt,
  attribution, and a never-throw send. With the gate unset the existing
  `protocol_error` path is byte-for-byte unchanged.
- `tests/integration/helpers.ts` — `startServer(entry, env)` merges env;
  `TestClient` routes text frames to a separate queue and exposes
  `waitForText`.
- `tests/unit/dev-parser.test.ts`, `tests/unit/dev-inspect.test.ts`,
  `tests/integration/dev-console.test.ts` — parser, dispatcher, and live-socket
  coverage.

No change to `PROTOCOL_VERSION`, the binary codec, tags, snapshots, or
`content/`, `shared/`, or `client/`.

## Evidence paths

- `server/src/dev.ts`
- `server/src/server.ts`
- `tests/unit/dev-parser.test.ts`
- `tests/unit/dev-inspect.test.ts`
- `tests/integration/dev-console.test.ts`
- `tests/integration/helpers.ts`

## Deviations

None. `dev.ts` also exports a small `devVerb` helper used by the transport; it
lives inside the phase's `Touches` file and does not widen the public protocol.

## Notes

- `too_large` responses intentionally do not echo `requestId`: the byte cap is
  checked before parsing so an oversized frame is never fed to `JSON.parse`.
- `state` reports the numeric `NIGHT_PHASE` values and rounds the active timer
  up, matching snapshot behavior.
- `server/src/dev.ts` is not yet in the coverage `include` list; Phase 5 owns
  adding dev modules to the 80% gate, so this phase did not touch
  `vitest.config.ts`.
- Phase 1 records the server-wide log (oldest first, cap 50); unjoined senders
  have no player id, so only attempts with a known player are attributed.

## Primary verification

Independently re-run by the primary on the phase tree (commit `dc9956d`, working
tree clean apart from untracked `.conductor/`).

| Command | Exit | Output |
| --- | --- | --- |
| `bun run verify` | 0 | 105 files typechecked; oxlint clean; 123 files formatted; 45 test files / 522 tests passed; client 887 modules (438.05 kB) and server 145.48 kB built |
| `bun run test:integration` | 0 | 10 files / 73 tests passed |

Diff audit: `adbe8cb..HEAD` changes only the brief's allowed paths —
`server/src/dev.ts`, `server/src/server.ts`, `tests/integration/helpers.ts`,
three new test files, and this evidence file (7 files, +1241/−2). No
`shared/`, `content/`, `client/`, protocol, or Conductor-state file changed.

Acceptance review:

- **AC-1** — `createServer` resolves `devTools` once from `options.devTools ??
  process.env.DEV_TOOLS === '1'`; with the gate unset the string branch still
  sends `protocol_error` "Frames must be binary." (`server/src/server.ts`), and
  the integration test proves no text result is emitted.
- **AC-2** — the dispatcher's seven inspection verbs read live `Room` and
  `WorldState`; unit and live-socket tests cover `help`, `state`, `players`,
  `enemies`, `cards`, `loadout`, and `log`.
- **AC-9** — byte cap is checked before `JSON.parse`; malformed JSON, unknown
  verbs, oversized frames, and unjoined senders each return one structured
  `devResult`, and the follow-up `state` succeeds.

Verdict: Phase 1 accepted; no rework required.

