# Phase 1 Verification — Arena content registry + Chapel/Frozen Pond definitions

Track: `20261209-arenas-chapel-frozen-pond`
Branch: `t3/arenas-chapel-frozen-pond`
Base: `2a10d53`

## Commits

| SHA | Subject |
|---|---|
| `fca7738` | `test(content): pin arena registry, chapel, and pond expectations` |
| `0527ada` | `feat(content): add chapel and frozen pond arenas with registry` |

## What landed

- `content/src/arenas/chapel.ts` (new): Ruined Chapel, `satisfies Arena`, 1280×720,
  fire `{x:640, y:380, hp:100}`, 7 obstacles (six 48×48 pillars in a ring around
  the fire + one 180×32 broken-pews rectangle south of the fire), 8 spawn points
  (campsite edge layout). Lanes to the fire stay open between pillars and around
  the pews ends.
- `content/src/arenas/pond.ts` (new): Frozen Pond, `satisfies Arena`, 1280×720,
  fire `{x:640, y:380, hp:100}`, 7 obstacles (one 340×80 ice-sheet slab north of
  the fire + four 120×70 corner boulders + two 60×90 frozen pines on the west/east
  edges), 8 spawn points (campsite edge layout).
- `content/src/index.ts`: exports `CHAPEL` and `POND` (validated copies via
  `loadContent`, mirroring `CAMPSITE = CONTENT.arena`), `ARENA_IDS`
  (`['campsite', 'chapel', 'pond']` as const), `ArenaId`, `ARENAS`
  (`Record<ArenaId, Arena>`), and `arenaById(id: string | undefined): Arena`
  (switch resolver following the existing `weaponById`/`cardById` style; absent or
  unknown ids fall back to `CAMPSITE`). Existing `CAMPSITE` / `CONTENT.arena`
  exports untouched; `content/src/arenas/campsite.ts` untouched.
- `tests/unit/content-arenas.test.ts` (new): registry contents and identity,
  resolver fallback (undefined / `''` / unknown / wrong-case ids → campsite),
  schema validation of every registered arena through the public
  `validateContent` API (no parallel validator), chapel/pond dimensions, obstacle
  and spawn counts, and a byte-identical campsite regression pin (deep-equal
  against the pre-track literal values).
- No hazard geometry exported from content. Phase 2 can derive chapel debris
  anchors from the pillar obstacle rects and owns the pond thin-ice patch data as
  sim concerns.

## Test-first record (red → green)

Setup note: the fresh worktree had no `node_modules`, so the first targeted run
failed with `ERR_MODULE_NOT_FOUND: Cannot find package 'vitest'`. Ran the
configured setup command `bun install` (passed, 72 packages), then re-ran.

Red — `bunx vitest run tests/unit/content-arenas.test.ts` before implementation:

```
FAIL  tests/unit/content-arenas.test.ts (7 failed, 1 passed)
  - ARENA_IDS is not iterable
  - arenaById is not a function
  - Cannot convert undefined or null to object (ARENAS undefined)
  - CHAPEL / POND undefined
  (the 1 pass was the pre-existing CONTENT.arena === CAMPSITE check)
```

Green — same command after implementation:

```
Test Files  1 passed (1)
     Tests  8 passed (8)
```

## Phase verification command

`bun run test:unit`:

```
Test Files  97 passed (97)
     Tests  1529 passed (1529)
```

Also ran `bun run verify` as extra assurance (typecheck ✓, lint ✓, format check ✓
— all 294 files formatted, unit suite ✓, client + server build ✓). `bun run
test:e2e` was not run: the phase brief names `bun run test:unit` as the phase
verification command, and this phase changes no runtime behavior (the shipped
bundle arena remains the campsite; the new exports are not yet wired in).

## Notes / discrepancies for the primary

- Pond obstacle count: the phase brief specifies 7 obstacles (ice sheet + four
  boulders + two pines); `plan.md` P1.T2 says six. The brief was followed (7). The
  primary may want to reconcile the plan wording.
- `arenaSchema` is not exported from `content/src/schemas.ts`, so the test
  validates through the public `validateContent`/`loadContent` API by swapping
  `arena`, per the brief's "assert through the public content API / schema"
  instruction. No schema change was needed and `schemas.ts` is untouched.
- `arenaById` accepts `string | undefined` (absent maps to `undefined` for the
  optional protocol field Phase 2 will add). If Phase 2 wants to tolerate a JSON
  `null` at the boundary, normalise there or widen the signature then.

## Rework round 1

Primary review found the round-0 pond definition deviated from
`plan.md` P1.T2.2: the ice sheet is ground dressing, not a blocking obstacle
rect. The round-0 brief had misstated the pond as 7 obstacles including an
ice-sheet slab (see the discrepancy note above, now superseded by this
section).

Correction:

- `content/src/arenas/pond.ts`: removed the ice-sheet obstacle rect
  (`{x:470, y:180, width:340, height:80}`) and updated the doc comment. The
  pond now has exactly 6 obstacles — four 120×70 corner boulders and two
  60×90 frozen pines. 1280×720, fire `{x:640, y:380, hp:100}`, and the 8 edge
  spawn points are unchanged; all schema constraints still hold.
- `tests/unit/content-arenas.test.ts`: pond obstacle expectation updated from
  7 to 6, with the comment noting the ice sheet is ground dressing.

Test-first record for the rework:

Red — test updated first, then `bunx vitest run tests/unit/content-arenas.test.ts`:

```
FAIL  defines the frozen pond on the 1280x720 field with six obstacles and eight spawns
AssertionError: expected [ { x: 470, y: 180, …(2) }, …(6) ] to have a length of 6 but got 7
Tests  1 failed | 7 passed (8)
```

Green — same command after removing the slab rect:

```
Test Files  1 passed (1)
     Tests  8 passed (8)
```

Phase verification — `bun run test:unit`:

```
Test Files  97 passed (97)
     Tests  1529 passed (1529)
```

Commits (on top of the primary's squashed round-0 commit `06e3edc`):

| SHA | Subject |
|---|---|
| `24080c8` | `test(content): expect six pond obstacles without ice-sheet slab` |
| `813f729` | `fix(content): drop ice-sheet slab from pond obstacles` |

This evidence amendment is committed separately on top; its SHA is recorded in
the phase report to the primary.

## Primary verification

Primary agent independently re-ran un run test:unit on the reworked head: 97 files / 1529 tests passed (exit 0). Rework round 1 corrected the pond obstacle count to 6 per plan P1.T2.2. Phase commits squashed to f5eefd (eat(content): add chapel and frozen pond arenas with registry); guard (phase_guard.py --phase-base 2a10d53) reported clean tree, no state/secret violations, no files outside Touches, can_squash true.
