# Conductor Roadmap

<!-- next-rm-id: 24 -->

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
| RM-3   | Boss framework and the Warden (night 5)                            | feature | high     | —          | 20261205-warden-boss | user   |

## Next

| id     | title                                                             | type    | priority | depends_on | track | origin |
| ------ | ----------------------------------------------------------------- | ------- | -------- | ---------- | ----- | ------ |
| RM-15  | Audio foundation: mixer, SFX, ambience, music, and volume         | feature | high     | —          | —     | user   |
| RM-4   | Arsenal foundation: weapon schema, Scattergun, and Needle Bow     | feature | high     | —          | —     | user   |
| RM-16  | Flame Wand and Chain Spark: burn and chain mechanics              | feature | medium   | RM-4       | —     | user   |
| RM-22  | Dawn Bell and the full ~22-card pool                              | feature | medium   | RM-16      | —     | user   |
| RM-5   | The Gaunt: second boss and its night-7 fight                      | feature | medium   | RM-3       | —     | user   |

## Later

| id     | title                                                             | type    | priority | depends_on                  | track | origin |
| ------ | ----------------------------------------------------------------- | ------- | -------- | --------------------------- | ----- | ------ |
| RM-21  | Arenas: Chapel and Frozen Pond with per-run selection             | feature | medium   | —                           | —     | user   |
| RM-6   | Reconnect: 60 s window, token, and 50% HP respawn                 | feature | medium   | —                           | —     | user   |
| RM-23  | Host migration                                                    | feature | medium   | RM-6                        | —     | user   |
| RM-17  | Settings, three difficulty presets, and solo pause                | feature | medium   | RM-15                       | —     | user   |
| RM-19  | Run history and the end-of-run summary                            | feature | medium   | —                           | —     | user   |
| RM-7   | Balance and onboarding pass                                       | chore   | medium   | RM-22, RM-5, RM-21, RM-17   | —     | user   |
| RM-18  | Ping wheel: Help / Here / Danger / Nice                           | feature | low      | —                           | —     | user   |
| RM-20  | PWA install: manifest, icons, and offline shell                   | chore   | low      | —                           | —     | user   |
| RM-8   | Tech debt: Node 20 actions, revive flake, dev-console sweep, shot-trail clamp, flare z-order | chore   | low      | —                           | —     | user   |
| RM-9   | Post-v1: endless, meta-progression, Tauri exe, and more content   | feature | low      | RM-7                        | —     | user   |

## Dropped

| id   | title | reason |
| ---- | ----- | ------ |
