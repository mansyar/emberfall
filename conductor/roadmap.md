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
| RM-1   | Run the first sibling playtest on the co-op build                   | chore   | high     | RM-2       | —     | user   |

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

## Dropped

| id   | title | reason |
| ---- | ----- | ------ |
