# Phase R1 — Review Fixes verification

Branch: `feat/20261205-warden-boss`
Base: `8422bb19603779bfc0a169a1cb205d390de26015`

## Gate

- Command: `bun run verify`
- Exit: 0
- Result: `bun check -b` no type errors (163 files); `oxlint` clean; `bun fmt --check` all 185 files formatted; `vitest run` 72 files / 1115 tests passed; `bun run build` client + server succeeded.
- Note: `bun fmt` / `bun run fmt` were not run. The initial verify attempt failed (missing wire `type`, stale `attack` reference, unused import, two long lines); a later verify failed only on a long line in `tests/unit/client-boss.test.ts`; all were fixed by hand and the final verify passed.

## Per-finding fixes and tests

| ID | Fix | Test |
|---|---|---|
| F1 (High) | `shouldCancelBossAttack` in `client/src/game/boss.ts` clears pending state when the snapshot shows the boss gone, `attackKind === none`, or a different kind; a same-kind pre-event snapshot is not a cancel. `pushSnapshot` applies it before synthesis. | `boss attack reconciliation and local impact (F1/F2/F5) > cancels a pending Bash when a snapshot crosses 60% with no attack` (asserts no HP loss, zero knockback, pending null, and no re-synthesis on a none snapshot). |
| F2 (Medium) | `synthesizeBossAttack` builds a mid-join attack from snapshot x/y, `atan2` fire angle, kind/content geometry, `startedAtMs = serverTimeMs`, `impactAtMs = serverTimeMs + attackImpactMs`, and a unique negative client-only id; unknown/warning/none never synthesize. Post-impact snapshots (`attackImpactMs <= 0`) are also rejected, so a lingering active kind cannot be rebuilt as an instant second hit. Real events supersede synthesized ids and carry over the applied marker. | `boss attack reconciliation and local impact (F1/F2/F5) > synthesizes a mid-join attack from snapshot geometry with a client-only id` (also drives `bossAttackView` from the synthesized event); `... > does not synthesize a second damage instance after an impact already passed`. |
| F4 (Medium) | `BOSS_TELEGRAPH_WALL_RADIUS_PX` 40 → 520; 120° arc unchanged. | `boss telegraph view > puts a far-front shooter inside the Shield Wall tell and a rear shooter outside`. |
| F5 (Medium) | `bossImpactFor`, `bossImpactDue`, and `resolveBossImpact` extracted into `client/src/game/boss.ts`; `applyBossImpact` calls `resolveBossImpact` (the real path, not a duplicate). Marks each attackId applied before hit resolution. | `... > applies Bash 18 HP once with 80 px knockback and never reapplies`; `... > applies Slam 25 HP in a full circle with no knockback`; `... > uses the server clock offset for the impact deadline`. Cancellation/no-damage is covered by the F1 test. |
| F6 (Low) | `BOSS_ENRAGE_TELL_MS = 90_000`; HUD label empty until the last 90 s, then `Enrage m:ss`, `Enraged` at zero. | `boss HUD model > starts the enrage countdown at 1:30, not the full 2:00` and updated `... > maps name, health, phase, shield and enrage from the snapshot`. |
| F7 (Low) | Server scheduler uses one filtered order `[summon, wall, slam, bash]`; phase/availability gate in `bossAttackReady`. | `boss enrage (AC-9) > prefers Shield Wall in phase 1 and Slam in phase 2 over a ready Bash`. |
| F9 (Low) | `bossNameForKind` resolves via `bossByKind` with a generic `'Boss'` fallback; `bossSpriteForKind` maps pinned art by kind and returns `null` otherwise (shape fallback); `BossVisual` takes `boss.kind` and is rebuilt when the kind changes. | `boss art and FX transitions > resolves name and art by kind, falling back to a drawn shape for other kinds`. |

## Independent-review follow-up (duplicate-impact window)

An independent review found that `syncBoss` clears the pending attack at `impactAtMs + 100`, but the server can keep reporting the same active `attackKind` for Bash's roughly 120 ms active window. With `attackImpactMs === 0`, synthesis produced `impactAtMs === startedAtMs` under a new negative id, so `resolveBossImpact` could deal a second 18 HP + 80 px knockback instance even though `bossAttackView` hid the tell. `synthesizeBossAttack` now returns `null` when `attackImpactMs <= 0`. The regression test applies a real Bash once, asserts synthesis returns `null` for the lingering snapshot, and asserts HP does not drop again; it also covers Wall/Summon post-impact snapshots. The mid-join tests with remaining time > 0 still pass.

## Files changed

- `client/src/game/boss.ts`
- `client/src/game/game.ts`
- `client/src/render/boss.ts`
- `tests/unit/client-boss.test.ts`
- `server/src/sim/world.ts`
- `tests/unit/boss.test.ts`

## Commits

- `d9a20dd` fix(server): prioritize Wall and Slam over Bash in boss attack scheduler
- `4c283a9` fix(client): reconcile boss attacks, impacts, telegraph range and HUD (F1/F2/F4/F5/F6/F9)
- `87592a6` test(client): cover boss cancellation, synthesis, impact effects and HUD timing
- `ec8b343` fix(client): complete synthesized attack wire type and impact geometry wiring
- `47f7084` fix(client): prevent duplicate boss impact from post-impact synthesis

## Debt (not fixed, per brief)

- F3 RTT/clock sync, F8 u32 wrap, F10 load evidence remain recorded debt; no protocol, codec, or wire changes were made.

## Deviations

- No `Game`-level harness exists (the class needs a Pixi `Application`, `window`, and DOM host, and is not instantiated in `tests/`), so F1/F5 use pure helpers in `client/src/game/boss.ts` that `game.ts` calls directly. The `resolvePending` test helper composes only those real helpers.
- `BossVisual` gained a `kind` argument; this was the smallest way to honor F9's art resolution without changing the wire.
- `bun run test:e2e` was run as a supplementary check and failed 12/12 with `net::ERR_CONNECTION_REFUSED at http://127.0.0.1:3000` - no dev/container server was running. This is environmental, not a code failure; the phase gate (`bun run verify`) passed. Generated Playwright artifacts are under `test-results/` and are ignored.

## Primary verification

- Command: `bun run verify`
- Exit code: 0
- Result: 163 files typechecked, 72 test files / 1,115 tests passed, client and server builds green.
- Working tree: only untracked `.conductor/` after the phase commits.
- Diff vs. base: 6 feature/test files plus this evidence file; all deviations reviewed and accepted (pure helper extraction because no Game harness exists; `BossVisual` kind argument for F9).
