# Session 1 Log

Filled by the host during the session. See
[`../protocol.md`](../protocol.md) for setup, controls, restarts, and the debrief
questions.

## Header

| Field | Value |
| --- | --- |
| Session | 1 |
| Date | 2026-12-04 |
| Host | P1 (host) |
| Participants | P1 (host) plus three siblings; names not recorded |
| Start | not recorded (host did not note a clock time) |
| End | not recorded (host did not note a clock time) |
| Duration | about 5 minutes, give or take (host estimate) |
| Outcome | Fire went out on night 4 — defeat. The host reported the four notes below; the structured per-night and per-participant debrief data was not captured. |
| Build | `a44a3b2` (PR #6, revive loop) |
| URL | <https://emberfall.ansyar-world.top> |

## Deploy proof

Captured 2026-12-04 before the session by the primary (the phase subagent's shell
policy blocked the probe command; it was run directly and the values below are
from that run). Re-probe before play and replace the values if the build moves.

| Field | Value |
| --- | --- |
| Exit status | 0 |
| `/health` status | 200 |
| `/health` body | `{"status":"ok","rooms":0,"players":0,"uptimeSeconds":3828}` |
| Bundle path | `/assets/index-IcdHzB-Q.js` |
| Bundle bytes | 254452 |
| `Revives` marker | true |
| `Bleedout` marker | true |

Probe: request `/health` and `/`, fetch the referenced JS bundle, and confirm it
contains both `Revives` and `Bleedout`.

## Nights

Per-night rows were captured from the host's report only: the run reached night 4
and the fire went out there. Fire HP, revive counts, and per-night detail were
not recorded. Blank cells mean "not captured", not "not reached".

| Night | Reached? | Outcome (cleared / wiped / skipped) | Fire HP at dawn | Revives used | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | yes | cleared (night 2 reached) | not recorded | not recorded |  |
| 2 | yes | cleared (night 3 reached) | not recorded | not recorded |  |
| 3 | yes | cleared (night 4 reached) | not recorded | not recorded |  |
| 4 | yes | fire out — run ended | 0 (fire out during the night; no dawn) | not recorded | Defeat. Whole session about 5 minutes. |

## Restarts

None — no run-ending blocker occurred. The run ended in defeat (the fire went
out), which is normal game flow, not a restart trigger.

| Time | Trigger | Action taken |
| --- | --- | --- |
| — | none | — |

## Drops

None observed.

| Player | Time | Action taken |
| --- | --- | --- |
| — | — | — |

## Debrief

Ask the five questions from the protocol. Record answers verbatim where useful.

### Host report (verbatim, 2026-12-04)

1. "the POV is too big or broad. I can hardly see the bullet. and my character."
2. "the VFX is A LOT larger than the character, strange"
3. "after fire is out, there is no visible option to restart or go back to lobby"
4. "aiming and shooting feel is good. reload feel fair."

P2, P3, and P4 were not asked the five questions in this session; their answers are
still missing and should be captured next time.

### P1 (host)

1. Fun 1–5, and why:
2. Best moment:
3. Worst or most confusing moment:
4. Revive feel (too slow / right / too fast):
5. Play again next week, and why:

### P2

1. Fun 1–5, and why:
2. Best moment:
3. Worst or most confusing moment:
4. Revive feel (too slow / right / too fast):
5. Play again next week, and why:

### P3

1. Fun 1–5, and why:
2. Best moment:
3. Worst or most confusing moment:
4. Revive feel (too slow / right / too fast):
5. Play again next week, and why:

### P4

1. Fun 1–5, and why:
2. Best moment:
3. Worst or most confusing moment:
4. Revive feel (too slow / right / too fast):
5. Play again next week, and why:
