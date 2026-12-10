## Summary

Adds a development console for reaching late-run states without replaying the
whole progression. The server exposes an allowlisted JSON command channel only
when `DEV_TOOLS=1`; the client overlay is enabled only with `?dev=1`.
`bun run dev:console` starts both dev servers with the gate on and opens the
overlay. The same commands are available through
`window.__emberfallDebug.dev(command)`.

The track also fixed a latent enemy-HP wire bug: scaled enemies above the player
HP cap (for example a night-4 Brute) previously failed snapshot encoding and
froze clients.

## Track

- **ID:** `20261203-dev-console`
- **Type:** `chore`
- **Spec:** [`conductor/archive/20261203-dev-console/spec.md`](conductor/archive/20261203-dev-console/spec.md)
- **Plan:** [`conductor/archive/20261203-dev-console/plan.md`](conductor/archive/20261203-dev-console/plan.md)
- **Review:** [`conductor/archive/20261203-dev-console/review.md`](conductor/archive/20261203-dev-console/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Server Gate, Transport, and Inspection | Gate, JSON transport, allowlist, attribution/log, inspection verbs | verified | `76ef588` | Gate-off path unchanged |
| 2: Progression and Time Control | `night`, `skip`, `phase`, `clock`, `pause`, `timescale` | verified | `dac8ecb` | Loadouts pushed after dev transitions |
| 3: Entity, Player, Loadout, and World Edits | Spawn/clear/set, player edits, cards, collision, seed, restart | verified | `e279d95` | `boss` cleanly unsupported until M2 |
| 4: Client Overlay and Window API | `?dev=1` overlay, history/autocomplete, window API | verified | `8314578` | Browser-proven focus and commands |
| 5: E2E, Docs, and Coverage | Two-client dev E2E, gate regression, launcher, docs, coverage | verified | `ac660be` | Fixed scaled-enemy HP codec; stabilized E2E |
| R1: Review Fixes | Pause flake, proven timescale, simulation clock, disabled notice, per-room log | verified | `abc46e0` | F1-F6 |
| R2: Round-2 Review Fixes | NaN enemy HP, gate-off predicate test, evidence mapping | verified | `0b03061` | F7, F8, F10; F9 debt |

## Requirements

- [x] `FR-1` - Server accepts dev commands only with `DEV_TOOLS=1` (test: `tests/integration/dev-console.test.ts`)
- [x] `FR-2` - JSON text frames on `/ws`, 4096-byte cap, no binary protocol change
- [x] `FR-3` - Joined players only, attributed, logged
- [x] `FR-4` - Inspection verbs report server truth
- [x] `FR-5` - Progression and time control drive the real clock
- [x] `FR-6` - Entity edits use the real simulation; `boss` unsupported until M2
- [x] `FR-7` - Player HP, down/revive, teleport, invulnerability
- [x] `FR-8` - Card grants, clears, embers respect stack limits
- [x] `FR-9` - Collision toggle reported by `state`
- [x] `FR-10` - Seed and restart are deterministic
- [x] `FR-11` - Bounded per-room log of accepted and rejected commands
- [x] `FR-12` - `?dev=1` overlay, history, autocomplete, window API
- [x] `FR-13` - Allowlist only; no eval, import, shell, or filesystem
- [x] `NFR-1` - Production behavior unchanged without the gate
- [x] `NFR-2` - Malformed/oversized/unknown/unjoined commands return structured errors
- [x] `NFR-3` - No `PROTOCOL_VERSION` change
- [x] `NFR-4` - Acks within 250 ms; effects visible within 2 s
- [x] `NFR-5` - Bounded logs, history, and frames
- [x] `NFR-6` - Coverage gate met (`dev.ts` 94.18% lines)
- [x] `NFR-7` - No persistence
- [x] `NFR-8` - README and workflow document the console
- [x] `AC-1`..`AC-9` - Gate, inspection, progression, edits, offers, determinism, overlay, and error paths
- [x] `AC-10` - Two clients in a dev container see a forced night and spawn
- [x] `AC-11` - Verify, integration, coverage, and dev E2E pass

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| unit | `bun run verify` | pass - 52 files / 646 tests | `conductor/archive/20261203-dev-console/verification/integrated.md` |
| integration | `bun run test:integration` | pass - 10 files / 86 tests | same |
| coverage | `bun run test:coverage` | pass - 95.23% stmts, 89.52% branch, 95.13% lines | same |
| container | `docker build` + `bun run smoke:container` | pass - `/health` 200 | same |
| e2e | `bun run test:e2e:smoke` | pass - 2 tests, 38.9 s | same |

## Media

![Dev console overlay showing a `help` result over the night HUD](.conductor/media/20261203-dev-console/dev-console.png)

Captured at code `0b03061` from the built container with `DEV_TOOLS=1`.

## Review

- **Verdict:** `PASS`
- **Rounds:** 3
- **Fixed:** 10 findings
- **Accepted/deferred:** 1 (F9: no sweep-cleanup test for per-room dev logs; cleanup is implemented)

## Deviations and risks

- Dev commands are trusted for any joined player in a dev-enabled room; the tool
  is never enabled in production. No rate limit.
- The enemy-HP codec fix raised the enemy wire bound to 10,000 while player and
  fire HP keep the 200 cap.
- Combat deadlines now run on a scaled simulation clock; hit-rate limiting stays
  on wall time.
- `boss` remains unsupported until M2.
- F9 low residual: per-room dev logs are deleted on sweep but have no direct test.

## Follow-ups

- M2: wire `boss` to the real Warden and Gaunt.

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>
```

No data migration; dev state is process-local and the gate defaults off.
