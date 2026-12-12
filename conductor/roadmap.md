# Conductor Roadmap

<!-- next-rm-id: 37 -->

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

| id     | title                                                              | type     | priority | depends_on | track                     | origin |
| ------ | ------------------------------------------------------------------ | -------- | -------- | ---------- | ------------------------- | ------ |

## Next

| id     | title                                                             | type    | priority | depends_on | track | origin |
| ------ | ----------------------------------------------------------------- | ------- | -------- | ---------- | ----- | ------ |

## Later

| id     | title                                                             | type    | priority | depends_on                  | track | origin |
| ------ | ----------------------------------------------------------------- | ------- | -------- | --------------------------- | ----- | ------ |
| RM-33  | E2E probe clock control: deterministic sim time     | chore   | medium   | RM-32                        | [20261211-e2e-probe-clock-control](./tracks/20261211-e2e-probe-clock-control/index.md) | user   |
| RM-32  | E2E flake hardening: poll and budget audit                      | chore   | medium   | —                           | [20261210-e2e-flake-hardening](./tracks/20261210-e2e-flake-hardening/index.md)                            | user   |
| RM-7   | Balance and onboarding pass                                       | chore   | medium   | RM-22, RM-5, RM-21, RM-17   | —     | user   |
| RM-34  | E2E speed and determinism: smoke hang, poll-only waits, budget caps | chore | medium   | —                           | —     | user   |
| RM-35  | Coverage holes: handlers/session edge tests, report-only client coverage | chore | medium | —                       | —     | user   |
| RM-18  | Ping wheel: Help / Here / Danger / Nice                           | feature | low      | —                           | —     | user   |
| RM-20  | PWA install: manifest, icons, and offline shell                   | chore   | low      | —                           | —     | user   |
| RM-9   | Post-v1: endless, meta-progression, Tauri exe, and more content   | feature | low      | RM-7                        | —     | user   |
| RM-36  | Unit suite hygiene: fold phase files, drop source-scan and manifest tests | chore | low    | —                           | —     | user   |

## Dropped

| id   | title | reason |
| ---- | ----- | ------ |
