# Phase 1 Verification — Server host identity + promotion

- Track: 20261209-host-migration (Host migration)
- Phase: 1
- Date: 2026-12-09
- Branch: t3/complete-host-migration-track
- Base: fc175e0ad223ce8a8bc2c1bb040baf2ceadc9c18
- Head (task commits): 1767fbeb3960bb1826b90afe3ee7ad8c638b6ebd (this evidence file is committed on top)
- Result: verified

## Commits

| Task | Commit | Subject |
| --- | --- | --- |
| P1.T1 | 510affe | feat(shared): carry snapshot player isHost in reserved flag bit |
| P1.T2, P1.T3 | 4c31bd3 | feat(server): track room host and promote earliest-joined seat-holder |
| P1.T4 | 1767fbe | test(integration): host migration leave, window, expiry, and reclaim flows |

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| targeted (red) | `bunx vitest run tests/integration/host-migration.test.ts` | 1 | Pre-implementation: 6/6 new tests failed (no `isHost` on the wire) |
| targeted (green) | `bunx vitest run tests/integration/host-migration.test.ts` | 0 | 6/6 host-migration tests passed |
| integration | `bun run test:integration` | 0 | 22 files, 159 tests passed, no regressions |
| verify (1st) | `bun run verify` | 1 | Typecheck + lint passed; `fmt --check` flagged the 2 new files |
| verify (2nd) | `bun run fmt` then `bun run verify` | 0 | check + lint + fmt + unit + build all passed |
| integration (final) | `bun run test:integration` | 0 | Re-run after formatting: 22 files, 159 tests passed |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | Host leaves → earliest-joined remaining player promoted | `host-migration.test.ts` "promotes the earliest-joined remaining player when the host leaves" (3-player room; Bo succeeds, Cid does not) | verified |
| AC-2 | Disconnect inside window keeps host; rejoin restores seat + host | "keeps the host across a disconnect inside the window and restores them on rejoin" (Bo not promoted while away; rejoined Ada is host again) | verified |
| AC-3 | Window expiry promotes; former host rejoining later is not host | "promotes on window expiry and never lets the former host reclaim" (300 ms short-window fixture; old token rejected `invalid_token`; fresh join not host) | verified |
| AC-4 | AFK/downed host retains host | "keeps a downed host as host" (dev `down` keeps `isHost`). AFK: the server has no AFK state or timer (grep of `server/src`), so no AFK path can demote; idle hosts retain host throughout these suites | verified |
| AC-6 | Creator starts host; last-leave → hostless, next joiner becomes host | "makes the creator the initial host and the only one"; "goes hostless when the last player leaves and the next joiner becomes host" | verified |
| NFR-1 | No sim/gameplay change | Diff touches only `shared/src/{protocol,codec}.ts`, `server/src/{rooms,session}.ts` (snapshot build), and the new test; full unit + integration suites green | verified |
| NFR-2 | Additive, versioned snapshot change | `isHost` reuses reserved bit 2 of the existing player flags byte (same precedent as the shipped `aura` bit); frame layout/size unchanged, `PROTOCOL_VERSION` unchanged; decode omits the field when false | verified |
| NFR-3 | Server-authoritative host | Host lives only in server `Room.hostId`; snapshots derive `isHost` from it; the client sends nothing host-related | verified |

## Evidence paths

- `tests/integration/host-migration.test.ts` — the six Phase 1 flows over real sockets (also exists in the archived reconnect suite's harness style: `tests/integration/reconnect-entry.ts` short-window fixture reused for expiry).
- `shared/src/protocol.ts` — `SNAPSHOT_PLAYER_FLAG.host`, `SnapshotPlayer.isHost`.
- `shared/src/codec.ts` — encode bit, `assertBooleanByte('player isHost')`, bounded flags byte incl. host bit, absent-means-false decode.
- `server/src/rooms.ts` — `Room.hostId`, `Room.nextJoinSeq`, `RoomPlayer.joinSeq`, creator host, `earliestJoined` succession in `leaveRoom`.
- `server/src/session.ts` — `broadcastSnapshot` stamps `isHost: player.id === room.hostId`.

## Deviations

None. All code changes are inside the phase Touches (`shared/src/**`, `server/src/**`, `tests/integration/host-migration.test.ts`); the only other write is this evidence file. No protocol-version bump and no unit-test pin updates were needed (see Notes).

## Notes

- Design: host state is room metadata, not sim state. Both seat-death paths already funnel into `RoomRegistry.leaveRoom` (`forfeitSeat` serves explicit leave and tick expiry), so succession lives there exactly once: creator is host at `createRoom`; `joinRoom` assigns the next join sequence and adopts host only when the room is hostless (empty); `leaveRoom` on an emptying room sets `hostId = null` (existing empty-room TTL sweep unchanged), otherwise promotes the earliest-joined remaining seat-holder. Disconnect (`markSeatAway`) never calls `leaveRoom`, so in-window drops keep the host with no special case. Token rejoin does not touch the room, so the restored seat keeps its host; after forfeit the token is dead and a fresh join is a new seat at the back of the join order, which is why reclaim is impossible.
- Promotion targets seat-holders whose window has not expired, earliest join order first — including an away-but-unexpired seat, per the spec edge case. While such a host is away they are absent from `players[]`, so no snapshot player carries `isHost` until they return or forfeit (at which point succession runs again through the same `leaveRoom` path).
- No `PROTOCOL_VERSION` bump: `host` takes reserved bit 2 of the player flags byte, following the repository's own precedent for the `aura` bit ("Reusing the downed byte keeps the frame layout (and PROTOCOL_VERSION) unchanged"). Same-version peers only, per NFR-2. Client rendering of the badge/toast is Phase 2 (FR-6/AC-5).
- `Room.hostId` / `Room.nextJoinSeq` / `RoomPlayer.joinSeq` are optional fields so hand-built `Room` literals in existing unit tests stay valid untouched; the registry always maintains them for real rooms.
- Environment: fresh worktree needed `bun install` before tests could run (deps absent); recorded here, not a code change.
- First `bun run verify` failed only on formatting of the two new server/test files; `bun run fmt` fixed them and the re-run passed end to end.

## Primary verification

Primary agent independently re-ran the phase checks on head `aa53d3f`:

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| integration (1st) | `bun run test:integration` | 1 | 158/159 passed; `night-loop.test.ts` boss test timed out after 3000 ms waiting for a frame (load/timing symptom) |
| targeted rerun | `bunx vitest run tests/integration/night-loop.test.ts` | 0 | 4/4 passed — load flake per Targeted-Rerun Protocol |
| integration (clean full run) | `bun run test:integration` | 0 | 22 files, 159 tests passed |
| verify | `bun run verify` | 0 | check + lint + fmt + unit + build passed |

Guard (`phase_guard.py`): working tree clean, no state/secret violations, no files outside Touches, `can_squash: true`.
