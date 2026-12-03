# Session 1 Findings

Source: the host's debrief notes in [`log.md`](./log.md), plus a code read to
locate each cause. Severity uses the track's scale: Critical (unplayable),
High (blocks or ruins the loop), Medium (noticeable friction), Low (polish).

**Session:** 1, 2026-12-04, production build `a44a3b2` (PR #6), four players
(host plus three siblings). **Outcome:** the fire went out on night 4 — defeat,
after about five minutes. Clock times were not noted by the host.

**Deploy proof** (copied from the log, so this report stands alone):

| Field | Value |
| --- | --- |
| `/health` status | 200 |
| Bundle path | `/assets/index-IcdHzB-Q.js` |
| Bundle bytes | 254452 |
| `Revives` marker | true |
| `Bleedout` marker | true |
| Dev console | `DEV_TOOLS` unset; the server defaults it off (`server/src/server.ts:143`) and rejects dev frames when unset (`tests/integration/dev-console.test.ts:636`) |

| ID | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| F1 | High | After a defeat there is no restart or lobby control; the only way out is a page reload, which loses the room. | Fix in a new track (RM-13). |
| F2 | High | The view is too wide and the player and bullets are too small to track. | Fix in a new track (RM-12). |
| F3 | Medium | VFX read far larger than the characters. | Fix inside RM-12 as a scale pass. |
| F4 | — | Aiming, shooting, and reload feel good. | Keep; protect with a no-change constraint in RM-12. |

## F1 — Defeat is a dead end (High)

The host: "after fire is out, there is no visible option to restart or go back to
lobby".

Evidence:

- `client/index.html:123-128` — the `#ended` overlay holds only a title and a
  summary line. It has no button and no link.
- `client/index.html:168-182` — `#victory-restart` exists only inside the
  `#victory` panel, which is shown only on a dawn win (`client/src/main.ts:281`).
- `client/src/main.ts:238` — the only restart handler is bound to
  `#victory-restart`, and it reloads the page.
- The only restart *control* in `client/` is that button. The dev console's
  restart verb is `DEV_TOOLS`-gated and unavailable in production
  (`client/src/dev/autocomplete.ts:39`, `server/src/sim/world.ts:1155`).

Impact: every wipe ends the session for the whole party. Reloading the page
returns to the lobby without the room code, so the group has to re-share it. This
is the single most expensive defect found, because it turns each defeat into a
manual coordination step for four people.

Fix shape: give `#ended` the same actions as the victory panel — Restart (server
`restartRun`) and Leave to lobby (disconnect and show the lobby form) — and make
the ended overlay keyboard-reachable.

## F2 — The view is too wide for the actors (High)

The host: "the POV is too big or broad. I can hardly see the bullet. and my
character."

Evidence:

- `client/src/game/constants.ts:10-11` — the design space is 1280×720.
- `client/src/game/constants.ts:14` — `PLAYER_RADIUS_PX = 6`, so a player is 12 px
  across in that space, 1.7% of the playfield height. On a 1440p display the
  canvas is upscaled and the player stays proportionally the same, so the ratio,
  not the resolution, is the problem.
- `client/src/render/combat.ts:555-570` — a projectile draws a 3 px core, or an
  8 px sprite when art is on, against `PISTOL.projectileRadius = 3`
  (`content/src/weapons.ts:10`). The bullet is one quarter of the player's width,
  which matches "I can hardly see the bullet".

Impact: aiming and threat reading suffer for everyone; the host's note that aim
feel is good suggests the input is fine and only the presentation is too distant.

Fix shape: a follow camera with a 1.75–2× render zoom (keeping the 1280×720 world
and netcode untouched), or a smaller view rect over the same world. This
supersedes GDD decision D04 and §5.4 ("Fixed… no scrolling, no zoom"); the
playtest is the counter-evidence, so RM-12 must carry a GDD delta as part of its
scope. Move the HUD inside the zoomed area's safe margins and keep the arena
edges readable.

## F3 — VFX are out of scale with the actors (Medium)

The host: "the VFX is A LOT larger than the character, strange".

Evidence:

- `client/src/render/playfield.ts:281` — the revive burst ring runs from 8 px to
  26 px radius, i.e. 1.3× to 4.3× the 6 px player radius.
- `client/src/render/playfield.ts:137` — the wisp glow uses
  `REVIVE.wispLightRadiusPx` (20 px radius, 3.3× the player).
- `client/src/render/vfx.ts:59-60,77-78,95-96,113-114` — particle sprites spawn at
  0.35–0.9 of their texture size, and the textures are authored for the current
  world scale.

Impact: effects cover the actor they belong to and compete with the bullet for
attention. It is a presentation defect, not a simulation one.

Fix shape: scale the burst, wisp glow, and particle emitters to roughly 0.5–0.7×
their current world size while keeping their durations, plus one screenshot pass
at the new camera zoom.

## F4 — Keep: aim, fire, and reload (no action)

The host: "aiming and shooting feel is good. reload feel fair."

No change. RM-12 must not retune `PISTOL` cadence, spread, projectile speed, or
reload timing; the camera and VFX work is presentation only.

## Acceptance evidence

| AC | Status | Evidence |
| --- | --- | --- |
| AC-1 | pass | Deploy proof table above. |
| AC-2 | pass | `protocol.md` §1–§7. |
| AC-3 | partial — accepted debt | `log.md` Header records the date, four participants, an approximate five-minute duration, and the outcome; clock times were not noted by the host, so start/end are explicitly "not recorded". Debt recorded in `review.md`. |
| AC-4 | pass | `log.md` Nights table records nights 1–4 and the night-4 defeat; host quotes are in `log.md` § Debrief → Host report. |
| AC-5 | pass | `log.md` states P2–P4 were not asked. |
| AC-6 | pass | Severity and disposition on every finding above. |
| AC-7 | pass | `roadmap.md`: RM-12/RM-13 added, RM-11 re-pointed, RM-1 dependency cleared. |
| AC-8 | pass | Protocol §5 written; the log records "none — no run-ending blocker". |
| AC-9 | pass | Diff touches only `docs/playtest/**` and `conductor/**`. |
| AC-10 | pass | `protocol.md` §7. |

## Gate status
The product's fun gate (about half of competent four-player runs reach night 10)
is **not measured**: the run ended in defeat on night 4 after about five minutes,
per-night fire HP and revive counts were not captured,
and only one participant's notes exist. The social gate (one full family session)
partially happened but was not logged. Do not treat this session as passing
either gate; the next session needs the per-night table and all four debriefs.
