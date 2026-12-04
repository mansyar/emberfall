# Conductor Roadmap

<!-- next-rm-id: 14 -->

> Planned and future work. The roadmap stores **intent** - ordering, priority,
> and dependencies - not live state. `conductor-status` joins every entry whose
> `track` column is filled to that track's real metadata and registry state, so
> this file never has to be kept in sync by hand. Reorder rows within a bucket
> to set sequence. The roadmap is forward-looking: when a track completes, the
> completion commit removes its row - there is no Done bucket. Abandoned tracks
> move to `Dropped` with an `abandoned after <track-id>` reason. Use
> `conductor-roadmap` to add, refine, promote, or drop items; do not hand-edit
> the `id` or `track` columns.

## Now

| id     | title                                                              | type    | priority | depends_on | track | origin |
| ------ | ------------------------------------------------------------------ | ------- | -------- | ---------- | ----- | ------ |
| RM-12  | Legibility: follow camera, player scale, and VFX scale               | feature | high     | —          | —     | user   |
| RM-13  | End-of-run restart and return-to-lobby actions                       | feature | high     | —          | —     | user   |

## Next

| id     | title                                                             | type    | priority | depends_on | track | origin |
| ------ | ----------------------------------------------------------------- | ------- | -------- | ---------- | ----- | ------ |
| RM-11  | Stoke and the dawn flare                                          | feature | high     | RM-12, RM-13 | —   | user   |
| RM-3   | Warden boss, boss framework, audio, and juice                     | feature | high     | RM-11      | —     | user   |
| RM-4   | Arsenal: five weapons and the remaining upgrade cards             | feature | high     | RM-3       | —     | user   |

## Later

| id     | title                                                             | type    | priority | depends_on | track | origin |
| ------ | ----------------------------------------------------------------- | ------- | -------- | ---------- | ----- | ------ |
| RM-5   | The Gaunt: second boss and its night-7 fight                      | feature | medium   | RM-3       | —     | user   |
| RM-6   | Sessions: reconnect, settings, presets, and host migration        | feature | medium   | RM-4       | —     | user   |
| RM-7   | Balance and onboarding pass driven by sibling playtests           | chore   | medium   | RM-4, RM-6 | —     | user   |
| RM-8   | Tech debt: Node 20 action bumps, dev-console sweep test, shot-trail clamp | chore   | low      | —          | —     | user   |
| RM-9   | Post-v1: endless, meta-progression, Tauri exe, and more content   | feature | low      | RM-7       | —     | user   |

## Solution notes from session 1

Session 1 (`docs/playtest/session-1/findings.md`) produced three fixes and one
constraint. These are intent sketches to start each spec from, not committed
designs — the track's spec decides the final numbers.

**RM-12 — legibility (F2 High, F3 Medium, F4 keep)**

- *Frame:* the world is a fixed 1280×720 view with a 12 px player (radius 6), so
  the character is under 2% of screen height. Either add a follow camera that
  keeps the local player centred at a bounded zoom (roughly 1.6–2.0×, smoothed,
  with a small dead zone so aiming does not jitter the view), or shrink the
  world design space and let the HUD stay screen-space. Pick one and record the
  GDD D04/§5.4 delta in the same change — that section still describes the fixed
  view.
- *Player:* raise the visual body to roughly 10–12 px radius and scale the
  sprite/shape to match. Keep the collision radius a separate constant if the
  larger body changes contact and movement feel.
- *Bullet:* the pistol core is 3 px with an 8 px sprite; widen the core and
  lengthen the trail so a shot is traceable across the frame.
- *VFX:* normalise particle spawn scale to the new body size (current groups run
  0.35–0.9), and bring the revive burst ring (26 px) and wisp glow (20 px) into
  proportion.
- *Constraint for F4:* no change to aim, fire, or reload timing and feel. This
  track moves the picture, not the gun.

**RM-13 — end-of-run actions (F1 High)**

- Add **Restart** and **Back to lobby** to the defeat overlay (`#ended`), which
  today carries a title only; the restart control currently exists only inside
  the dawn victory panel.
- Restart must work without reloading the page: reuse the server's run reset
  instead of the current reload handler, and keep the room code intact.
- Back to lobby should leave the room cleanly (socket closed, room code cleared)
  so players can create or join another room from the same tab.
- Cover the states that actually happen after a wipe: a downed player
  restarting, a spectating player restarting, and any player triggering it
  rather than only the host.
- The defeat summary should keep the nights/kills/revives line added by the
  revive track.



| id   | title | reason |
| ---- | ----- | ------ |
