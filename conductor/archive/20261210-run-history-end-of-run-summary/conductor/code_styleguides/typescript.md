# Emberfall TypeScript Style Guide

> Based on the Google TypeScript Style Guide, adapted to Bun tooling and this codebase.
> The formatter and typechecker are the source of truth; this guide covers what they cannot enforce.

## 1. Tooling

| Concern | Command | Notes |
|---|---|---|
| Types | `bun check -b` | TypeScript 7.0.2, all cores; do not run `tsc --noEmit` |
| Lint | `bun lint` | Built-in rules; reads the repo config |
| Format | `bun fmt` | Prettier-compatible; configured in `.prettierrc` |
| Unit tests | `bun run test` | Vitest |
| E2E | `bun run test:e2e` | Playwright |

If `bun fmt` and this guide disagree, the formatter wins. Change the guide, not the formatter.

## 2. Language Rules

- **`const` by default; `let` only when reassigned. `var` is forbidden.**
- **ES modules only.** No `namespace`, no `require`.
- **Named exports.** Default exports only where a tool requires them (e.g., `vite.config.ts`).
- **Strict equality.** Always `===` / `!==`.
- **Explicit semicolons.** Do not rely on ASI.
- **No `any`.** Use `unknown` and narrow, or a precise type.
- **No type assertions or non-null `!`** unless unavoidable; add a one-line justification.
- **No `const enum`.** Prefer string-literal unions; plain `enum` only for numeric bit flags.
- **No `eval`, `Function(...)`, or wrapper objects** (`new String`, `new Number`).
- **Type-only imports:** `import type { Foo } from './foo';`.
- **Arrays:** `T[]` for simple types, `Array<A | B>` for unions.
- **Optional fields:** prefer `foo?: T` over `foo: T | undefined`.
- **No `{}` type.** Use `unknown`, `object`, or `Record<string, unknown>`.
- **`undefined` over `null`.** `null` is allowed only at JSON/protocol boundaries.
- **Exhaustive switches.** End union switches with a `never` check.
- **No floating promises.** `await`, return, or `void` with a comment.
- **No silent catches.** Log with context or rethrow.

## 3. Types & Data

- **`type` for unions, aliases, and protocol payloads; `interface` for object shapes that may be extended.**
- **String-literal unions for states and IDs**, not enums:
  ```ts
  type EnemyId = 'swarmling' | 'shade' | 'spitter' | 'cinder' | 'brute';
  type AvatarState = 'idle' | 'walk' | 'dash' | 'down' | 'stoke';
  ```
- **`readonly` for content and protocol data.** Never mutate a shared content object; clone first.
- **Discriminated unions over boolean flags** for state machines and events.
- **Units in names:** `speedPxPerSec`, `cooldownMs`, `radiusPx`, `damagePerHit`.
- **Content IDs are `snake_case`** and match the file key (`ember_pistol`, `w_flame`).

## 4. Architecture Boundaries

These are enforced by review and, where possible, by lint rules.

- `shared/` and `content/` **never** import from `client/` or `server/`.
- `client/` and `server/` may import from `shared/` and `content/`.
- `client/` **never** imports `server/`; `server/` **never** imports `client/`.
- **All network messages live in `shared/protocol.ts`.** No ad-hoc WebSocket payloads.
- **Content is declarative data**, validated by zod at startup. No functions, no `apply()` callbacks. Modifiers are `{ stat, op, value }`.
- **Determinism:** simulation and content generation use the seeded RNG in `shared/rng.ts`. `Math.random()` is forbidden outside cosmetic effects.
- **Fixed-step server sim** (20 Hz). No `Date.now()` inside simulation logic; the tick loop passes time in.
- **Authority:** server owns enemies, fire, waves, embers, and loadouts; each client owns its avatar, HP, projectiles, and damage (GDD §16). Do not move authority without a GDD decision.

## 5. Functions & State

- Prefer functions and plain objects. Classes only for stateful systems with a clear lifecycle (e.g., a room, a sim loop).
- Keep pure logic pure; isolate I/O at the edges.
- Early returns over nested `if`s.
- No mutation of inputs; return new objects.
- Avoid boolean parameters; use an options object or a union.
- One exported concept per file; keep files under ~300 lines where practical.

## 6. Naming

| Kind | Case | Example |
|---|---|---|
| Types, interfaces, classes | `UpperCamelCase` | `PlayerState`, `Room` |
| Variables, functions, methods | `lowerCamelCase` | `spawnWave`, `embersCarried` |
| Module constants | `SCREAMING_SNAKE_CASE` | `MAX_PLAYERS`, `TICK_MS` |
| Files | `kebab-case` | `spawn-wave.ts`, `room-registry.ts` |
| Content IDs | `snake_case` | `ember_pistol`, `w_flame` |

- No `_` prefixes or suffixes.
- Booleans read as predicates: `isDowned`, `hasEmbers`, `canRevive`.
- Avoid abbreviations except `id`, `hp`, `px`, `ms`, `x`, `y`.

## 7. Errors & Logging

- Throw `Error` with an actionable message: what failed and what to check.
- Never swallow an error; if recovery is intentional, log why.
- User-facing text comes from the string module, never from an exception message.
- Server logs include the room code and player id where relevant; **never log tokens or IPs**.

## 8. Comments

- JSDoc for exported APIs; `//` for *why*, not *what*.
- No redundant `@param {type}` / `@return {type}`.
- Document invariants: tick order, authority, and anything a future agent could break silently.
- No commented-out code. Delete it; git remembers.

## 9. Tests

- Vitest for pure logic and simulation; Playwright for multiplayer.
- Test names describe behavior: `it('slows bleedout inside the light')`.
- One behavior per test; no snapshot tests for gameplay.
- Determinism tests always use a fixed seed.
- Every bug fix gets a regression test.

## 10. Formatting

- 2-space indent, single quotes, semicolons, trailing commas, 100-column soft limit.
- `.prettierrc` is the authority; these values are the intended config.
- No manual alignment; let `bun fmt` do it.
