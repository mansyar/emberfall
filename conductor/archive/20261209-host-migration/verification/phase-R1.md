# Phase R1 verification — track 20261209-host-migration

- Track: `20261209-host-migration`
- Phase: R1 (review fixes F1–F4, round 1 BLOCK)
- Date: 2026-12-09
- Branch: `t3/complete-host-migration-track`
- Base: `608a344e81f5891aa388e402e1b38cfd5e4d400f`
- Head (code): `3fa7803` — the evidence commit (`docs(conductor): phase R1 verification evidence for host migration`) lands on top of this head.

## Commits by task

| Task | Commits |
| --- | --- |
| R1.T1 (F1, shared + server) | `00b0d9b` fix(protocol): carry host flag on away roster entries |
| R1.T1 (F1, client) | `f4bb098` fix(client): badge and toast for an away host |
| R1.T1 (F1, codec tests) | `7527672` test(protocol): away host flag round-trip |
| R1.T1 (F1, client tests) | `3f05b73` test(client): away-host change detection and signature coverage |
| R1.T1 + R1.T2 (integration tests) | `a05037c` test(integration): away host visibility, away promotion, idle host retention |
| R1.T3 (F3) | `836a9d8` test(server): pin hostless state after solo leave |
| R1.T4 (F4) | `26cfca9` style(client): group roster badge css declarations |
| Expectation fixes required by the welcome host flag | `9c7c5da` test(server): expect host flag on welcome roster |
| Expectation fixes required by the welcome/away host flag | `3fa7803` test(integration): expect host flag on welcome and away rosters |
| Evidence (this file) | `docs(conductor): phase R1 verification evidence for host migration` |

## Findings

| Finding | Fix | Evidence |
| --- | --- | --- |
| F1 (High): away host invisible — no `isHost` on away roster entries end-to-end; promotion to an away seat-holder was not visible (badge/toast) and late joiners could not see the host from snapshots while the host was away. | Protocol v14 → v15 (layout addition, per `protocol.ts` versioning convention): `RosterEntry.isHost?: boolean` (absent = false) and `ROSTER_FLAG` (bit 0 away, bit 1 host). Codec: snapshot trailing away list gains a per-entry flags byte (decode sets `isHost` only when the host bit is set); welcome roster byte becomes the same bitmask; payload size estimate accounts for the extra away byte; boolean-field validation covers roster/away `isHost`. Server: `awayRoster` and `sendWelcome` stamp `isHost` when `player.id === room.hostId`. Client: `app.ts` threads `entry.isHost === true` into HUD entries for snapshot away and welcome rosters and passes the away view to `detectHostChange`; `hud.ts` renders `[Host]` alongside `[Away]` and `detectHostChange` falls back to the away list when no active player is flagged (first host silent, same-id away/return silent, hostless snapshot never toasts and never clears the tracker). | Codec round-trip test (`7527672`); client unit tests for promotion-to-away toast, away-host same-id silence, away-host return silence, hostless-with-away silence, and signature distinction (`3f05b73`); integration: late joiner sees no active `isHost` but the away host flagged (snapshot + welcome roster), and A(host)/B/C away-promotion then expiry-promotion (`a05037c`). |
| F2 (Medium): idle-host retention (AC-4/FR-4) had no behavioral test. | Integration test: the host sends no input/state while the peer sends state for 30 rounds at 50 ms intervals (~1.5 s, well past a snapshot tick); snapshots at tick ≥ initial+25 still show the host as the sole `isHost`. No AFK mechanism exists, so this pins the no-demotion guarantee behaviorally. | `a05037c` (idle-host test in `tests/integration/host-migration.test.ts`). |
| F3 (Low): hostless intermediate state after solo leave invisible to socket-level tests. | `RoomRegistry` unit test: create a solo-host room, `leaveRoom` at a known time, assert `hostId === null`, `emptySinceMs` equals the leave time, and the player map is empty. | `836a9d8` (`tests/unit/reconnect-session.test.ts`). |
| F4 (Low): duplicated roster badge CSS declarations. | Grouped shared declarations under `.hud-roster-tag, .hud-roster-host { ... }`; `.hud-roster-host` now carries only `color: var(--color-fire-mid);`. No visual change. | `26cfca9` (`client/src/styles/hud.css`). |

## Commands run (exit codes; red → green where applicable)

All commands were run in the foreground by the phase subagent, each in its own shell call.

| Command | Exit | Summary |
| --- | --- | --- |
| `bunx vitest run tests/unit/protocol-codec.test.ts tests/unit/client-host.test.ts tests/unit/protocol-messages.test.ts tests/unit/presets.test.ts` | 1 (red) | 1 failed / 182 passed — new codec round-trip test hit `ReferenceError: welcome is not defined` (fixture not yet imported in `protocol-codec.test.ts`). Fixed by importing the `welcome` fixture. |
| `bunx vitest run tests/unit/protocol-codec.test.ts tests/unit/client-host.test.ts` | 0 (green) | 2 files, 100 tests passed — codec round-trip (flagged away host in snapshot and welcome roster) and client away-host detection/signature coverage pass. |
| `bunx vitest run --project integration tests/integration/host-migration.test.ts` | 0 | 9 tests passed — includes the new late-joiner away-host, away-promotion/expiry, and idle-retention tests. |
| `bunx vitest run tests/unit/reconnect-session.test.ts` | 0 | 11 tests passed — includes the new hostless-state registry pin. |
| `bun run verify` (first run) | 1 (red) | check/lint/fmt passed; unit stage failed with 1 failure in `tests/unit/server-handlers.test.ts` (exact welcome-roster expectation missing the new `isHost: true` on the creator entry); 1520 unit tests passed. Fixed in `9c7c5da`. |
| `bun run verify` (re-run after `9c7c5da`) | 0 (green) | check + lint + fmt --check + unit + build all passed. |
| `bun run test:integration` (first run) | 1 (red) | 2 failed / 160 passed — exact-match expectations missing `isHost`: creator welcome in `tests/integration/rooms.test.ts` and the away Ada snapshot entry in `tests/integration/reconnect.test.ts`. Fixed in `3fa7803`. |
| `bunx vitest run --project integration tests/integration/host-migration.test.ts tests/integration/rooms.test.ts tests/integration/reconnect.test.ts` (targeted, after `3fa7803`) | 0 | 53 tests passed across the 3 files. |
| `bun run test:integration` (full re-run after `3fa7803`) | 0 (green) | 22 files, 162 tests passed. |
| `bun run test:coverage` | 0 | All files: statements 88.27%, branches 80.33%, functions 91.47%, lines 88.2% — above the 80% gate. |
| `bun run verify` (final re-run at code head `3fa7803`) | 0 | check + lint + fmt --check + unit + build all passed at the final code head, before this evidence commit. |

Targeted protocol/codec runs were the first two rows; `protocol-messages` and `presets` (version assertions bumped 14 → 15) were included in the first targeted run and in `bun run verify`.

## Files changed

- `shared/src/protocol.ts` — `PROTOCOL_VERSION` 15, v15 comment, `ROSTER_FLAG`, `RosterEntry.isHost`.
- `shared/src/codec.ts` — snapshot away flags byte, welcome roster bitmask, size estimate, boolean validation, bitmask decoders.
- `server/src/session.ts` — `awayRoster` and `sendWelcome` stamp `isHost` for `room.hostId`.
- `client/src/app.ts` — thread `isHost` for snapshot away + welcome HUD entries; pass away view to `detectHostChange`.
- `client/src/ui/hud.ts` — optional away list in `detectHostChange`; `[Host]` badge rendered for away host entries.
- `client/src/styles/hud.css` — grouped roster badge declarations (F4).
- `tests/unit/presets.test.ts`, `tests/unit/protocol-messages.test.ts` — protocol version assertions 14 → 15 (test names updated; the message-tag expectation `14` left unchanged — it is a tag, not the version).
- `tests/unit/protocol-codec.test.ts` — away-host snapshot/welcome round-trip test.
- `tests/unit/client-host.test.ts` — away promotion toast, away same-id silence, away return silence, hostless-with-away silence, away-host signature distinction.
- `tests/unit/reconnect-session.test.ts` — hostless `RoomRegistry` pin (F3).
- `tests/unit/server-handlers.test.ts` — expected welcome roster carries `isHost` (see deviations).
- `tests/integration/host-migration.test.ts` — away inspection helpers and the three new tests (late joiner, away promotion + expiry, idle retention).
- `tests/integration/rooms.test.ts`, `tests/integration/reconnect.test.ts` — exact-match expectations gain `isHost: true` (see deviations).
- `conductor/tracks/20261209-host-migration/verification/phase-R1.md` — this evidence file.

## Deviations

- Exact-match expectation updates in `tests/integration/rooms.test.ts` and `tests/integration/reconnect.test.ts` (outside the brief-listed `tests/integration/host-migration.test.ts`), plus `tests/unit/server-handlers.test.ts`: stamping `isHost` on the welcome roster (and the away snapshot list) changed those payloads, so exact-equality expectations needed the flag added. These are mechanical expectation updates required for a green suite, committed separately as `9c7c5da` and `3fa7803`. No `tests/e2e/**` changes were made or found necessary.
- R1.T3 placed in `tests/unit/reconnect-session.test.ts` rather than a dedicated rooms unit file: no `tests/unit/*room*` file exists, and that file is the existing unit test exercising `RoomRegistry.createRoom`/`joinRoom`.
- Extra split commits beyond the brief's suggested messages: `7527672` (codec round-trip) and the two expectation-fix commits above. All brief-suggested commit subjects for T1–T4 and evidence were used as listed.

## Notes

- No simulation/gameplay behavior change (NFR-1); same-version clients only (NFR-2) — the version bump is required because the snapshot away list gains a byte (layout addition), following the convention documented at the top of `shared/src/protocol.ts`. The welcome roster reuses its existing per-entry byte as a bitmask, so it adds no length.
- Away entries always carry the away bit on the wire; decode derives `away`/`isHost` from the bits independently, and `isHost` is present only when set (absent = false), mirroring `SnapshotPlayer.isHost`.
- `detectHostChange` keeps its two-argument call compatibility: the away list is an optional third parameter defaulting to empty, so existing two-argument callers/tests are unaffected.

## Primary Verification

- `phase_guard.py --phase R1`: `ok: true`, clean tree, no state/secret violations, `can_squash: true`. Outside-touches: `tests/integration/reconnect.test.ts` and `tests/integration/rooms.test.ts` — disclosed mechanical exact-match expectation updates for the changed welcome/away payloads; accepted.
- `bun run verify` (primary rerun at `aa9dcdc`): exit 0 — typecheck, lint, fmt --check, unit, and build all pass.
- Subagent runs at the same head credited for the layers outside `verify`: `test:integration` 162 passed, `test:coverage` above the 80% gate (statements 88.27%).
