import { CAMPSITE as CAMPSITE_DATA } from './arenas/campsite.ts';
import { CHAPEL as CHAPEL_DATA } from './arenas/chapel.ts';
import { POND as POND_DATA } from './arenas/pond.ts';
import { CARDS_DATA } from './cards.ts';
import { GAUNT, WARDEN } from './bosses.ts';
import { BRUTE, CINDER, ENEMIES_DATA, SPITTER, SWARMLING } from './enemies.ts';
import { NIGHTS_DATA } from './nights.ts';
import {
  contentSchema,
  type Arena,
  type Boss,
  type Card,
  type Content,
  type Enemy,
  type Night,
  type ProjectileWeapon,
  type PulseWeapon,
  type Weapon,
} from './schemas.ts';
import { EMBER, LIGHT, REVIVE, RUN, STOKE } from './tuning.ts';
import { WEAPONS as WEAPONS_DATA } from './weapons.ts';

export * from './schemas.ts';
export {
  DEFAULT_PRESET,
  EMBER,
  LIGHT,
  PRESETS,
  REVIVE,
  RUN,
  SIM,
  STOKE,
  presetSettings,
  type PresetSettings,
} from './tuning.ts';

function firstById<T extends { readonly id: string }>(items: readonly T[], id: string): T {
  const match = items.find((item) => item.id === id);
  if (match === undefined) {
    throw new Error(`Emberfall content is missing the "${id}" definition.`);
  }
  return match;
}

/** Keeps legacy projectile callers typed after adding non-projectile kinds. */
function firstProjectileById(id: string): ProjectileWeapon {
  const weapon = firstById(CONTENT.weapons, id);
  if (weapon.kind !== 'projectile') {
    throw new Error(`Emberfall content weapon "${id}" is not a projectile.`);
  }
  return weapon;
}

/** Keeps pulse callers typed without widening the other weapon constants. */
function firstPulseById(id: string): PulseWeapon {
  const weapon = firstById(CONTENT.weapons, id);
  if (weapon.kind !== 'pulse') {
    throw new Error(`Emberfall content weapon "${id}" is not a pulse.`);
  }
  return weapon;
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
  run: RUN,
  light: LIGHT,
  ember: EMBER,
  stoke: STOKE,
  revive: REVIVE,
  nights: NIGHTS_DATA,
  weapons: WEAPONS_DATA,
  enemies: ENEMIES_DATA,
  bosses: [WARDEN, GAUNT],
  cards: CARDS_DATA,
  arena: CAMPSITE_DATA,
});

/** Every weapon, validated and typed. */
export const WEAPONS: readonly Weapon[] = CONTENT.weapons;

/** The starting weapon, validated and typed. */
export const EMBER_PISTOL: ProjectileWeapon = firstProjectileById('ember_pistol');

/** The close-range pellet weapon, validated and typed. */
export const SCATTER: ProjectileWeapon = firstProjectileById('scatter');

/** The piercing bolt weapon, validated and typed. */
export const NEEDLE: ProjectileWeapon = firstProjectileById('needle');

/** The burning flame cone weapon, validated and typed. */
export const FLAME_WAND: Weapon = firstById(CONTENT.weapons, 'flamewand');

/** The chaining bolt weapon, validated and typed. */
export const CHAIN_SPARK: Weapon = firstById(CONTENT.weapons, 'spark');

/** The pulsing support weapon, validated and typed. */
export const DAWN_BELL: PulseWeapon = firstPulseById('bell');

/** The weapon every player starts with. */
export const DEFAULT_WEAPON_ID = 'ember_pistol';

/**
 * Legacy alias kept while shared/, server/, and client/ migrate to explicit
 * weapon ids. It points at the Ember Pistol, not the old `pistol` definition.
 */
export const PISTOL: ProjectileWeapon = EMBER_PISTOL;

/** The night-one chaser, validated and typed. */
export const SHADE: Enemy = firstById(CONTENT.enemies, 'shade');

/** Every enemy, validated and typed. */
export const ENEMIES: readonly Enemy[] = CONTENT.enemies;

/** Every boss, validated and typed. */
export const BOSSES: readonly Boss[] = CONTENT.bosses;

/** The night-five and night-seven bosses, validated and typed. */
export { GAUNT, WARDEN };
export { bossHpForPlayers } from './bosses.ts';

/** Every dawn card, validated and typed. */
export const CARDS: readonly Card[] = CONTENT.cards;

/** The ten-night table, validated and typed. */
export const NIGHTS: readonly Night[] = CONTENT.nights;

/** The first arena, validated and typed. */
export const CAMPSITE: Arena = CONTENT.arena;

/** The ruined chapel arena, validated and typed. */
export const CHAPEL: Arena = loadContent({ ...CONTENT, arena: CHAPEL_DATA }).arena;

/** The frozen pond arena, validated and typed. */
export const POND: Arena = loadContent({ ...CONTENT, arena: POND_DATA }).arena;

/** Every arena id, in picker order. */
export const ARENA_IDS = ['campsite', 'chapel', 'pond'] as const;

/** A registered arena id. */
export type ArenaId = (typeof ARENA_IDS)[number];

/** Every arena by id, validated and typed. */
export const ARENAS: Record<ArenaId, Arena> = {
  campsite: CAMPSITE,
  chapel: CHAPEL,
  pond: POND,
};

/** Looks up a weapon by its content id. */
export function weaponById(id: string): Weapon | undefined {
  return WEAPONS.find((weapon) => weapon.id === id);
}

/** Looks up a weapon by its one-byte wire id. */
export function weaponByWireId(wireId: number): Weapon | undefined {
  return WEAPONS.find((weapon) => weapon.wireId === wireId);
}

/** Looks up an enemy by its wire kind. */
export function enemyByKind(kind: number): Enemy | undefined {
  return ENEMIES.find((enemy) => enemy.kind === kind);
}

/** Looks up a boss by its content id. */
export function bossById(id: string): Boss | undefined {
  return BOSSES.find((boss) => boss.id === id);
}

/** Looks up a boss by its wire kind. */
export function bossByKind(kind: number): Boss | undefined {
  return BOSSES.find((boss) => boss.kind === kind);
}

/** Looks up a card by its id. */
export function cardById(id: string): Card | undefined {
  return CARDS.find((card) => card.id === id);
}

/**
 * Looks up an arena by its id, falling back to the campsite for an absent or
 * unknown id so an unpicked or unrecognised arena choice still runs.
 */
export function arenaById(id: string | undefined): Arena {
  switch (id) {
    case 'chapel':
      return CHAPEL;
    case 'pond':
      return POND;
    default:
      return CAMPSITE;
  }
}

export { BRUTE, CINDER, SPITTER, SWARMLING };
