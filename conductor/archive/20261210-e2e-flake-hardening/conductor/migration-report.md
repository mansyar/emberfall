# Conductor Migration Report

- **Date:** 2026-12-06T02:01:00+11:00
- **From:** Conductor 1.x (unversioned `index.md`)
- **To:** Conductor 2.0 (T3 Code & OpenCode)
- **Mode:** Upgrade in place

## Context

- **Preserved:** `product.md`, `tech-stack.md`, `product-guidelines.md`, `roadmap.md`, `tracks.md`, `code_styleguides/`
- **Updated:** `workflow.md` — preserved existing Emberfall Workflow Config, Verification Strategy, Dev Console, and Coolify Deployment sections; added T3 Code `agents` routing (`phase: "opencode:opencode-go/hy4-flash"`, `reviewer: "inherit"`)
- **Index:** merged in place; added `<!-- conductor-version: 2 -->`, `## Roadmap`, and `## Capabilities` while preserving `## Core`, `## Design` (`../docs/GDD.md`), `## Code Style`, and `## Tracks`
- **Scaffolding:** added `conductor/tracks/.gitkeep`, updated `.gitignore` to ignore `.conductor/`, and created `AGENTS.md` with the managed Conductor block
- **Agents & Orchestration:** kept customized v2.3 OpenCode subagents (`.opencode/agents/conductor-phase.md`, `.opencode/agents/conductor-reviewer.md`), verified T3 Code `orchestrator_capabilities`, and synced `dev`, `test`, `lint`, and `build` scripts into T3 Code project settings

## Tracks

No active tracks exist in `conductor/tracks/`. All 10 previous tracks are already completed and archived under `conductor/archive/`.

| Track | Status | Missing metadata | Plan v2 | Spec v2 | Recommended action |
| --- | --- | --- | --- | --- | --- |
| *(none active)* | — | — | — | — | Start new work with `conductor-new-track` |

## Open Questions & Assumptions

- None (existing Emberfall context documents were preserved unchanged).

## Limits

- Legacy tracks (if any are restored later) are blocked by `conductor-implement`, `conductor-review`, and phase revert until they are recreated or manually repaired.
- Old specs and plans are not rewritten automatically.
- When a legacy track is repaired, remove `legacy: true` from its metadata and update the spec/plan to the v2 contract.
- The pre-migration directory is backed up locally at `.conductor/backups/conductor-v1-20261206-015937/`.
- v2 runs sequentially in the current worktree and creates no worktrees (`.conductor/worktrees/` is not present in this repository).
