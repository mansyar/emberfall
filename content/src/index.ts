import { CAMPSITE as CAMPSITE_DATA } from './arenas/campsite.ts';
import { SHADE as SHADE_CONTENT } from './enemies.ts';
import { contentSchema, type Arena, type Content, type Enemy, type Weapon } from './schemas.ts';
import { PISTOL as PISTOL_CONTENT } from './weapons.ts';

export * from './schemas.ts';

function firstById<T extends { readonly id: string }>(items: readonly T[], id: string): T {
  const match = items.find((item) => item.id === id);
  if (match === undefined) {
    throw new Error(`Emberfall content is missing the "${id}" definition.`);
  }
  return match;
}

/**
 * Validates a content bundle, throwing with the zod path on failure. Exported so
 * tests can prove bad data is rejected; the shipped bundle is validated below.
 */
export function validateContent(input: unknown): Content {
  const result = contentSchema.safeParse(input);
  if (!result.success) {
    throw new Error(`Invalid Emberfall content: ${result.error.message}`);
  }
  return result.data;
}

/**
 * Loads a content bundle for the game, validating it first so startup fails
 * loudly instead of shipping broken tuning. Content is data only: no functions,
 * no apply callbacks (ADR-002, GDD §11).
 */
export function loadContent(raw: unknown): Content {
  return validateContent(raw);
}

/** The shipped bundle. Runs once at import; invalid data fails startup. */
export const CONTENT: Content = loadContent({
  weapons: [PISTOL_CONTENT],
  enemies: [SHADE_CONTENT],
  arena: CAMPSITE_DATA,
});

/** The starting weapon, validated and typed. */
export const PISTOL: Weapon = firstById(CONTENT.weapons, 'pistol');

/** The night-one enemy, validated and typed. */
export const SHADE: Enemy = firstById(CONTENT.enemies, 'shade');

/** The first arena, validated and typed. */
export const CAMPSITE: Arena = CONTENT.arena;
