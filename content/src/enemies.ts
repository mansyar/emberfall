import type { Enemy } from './schemas.ts';

/**
 * Night-one trash. The Shade is the original chaser; the swarmling is a cheap
 * rush unit, and the rest unlock on later nights from the night table.
 */
export const SHADE = {
  id: 'shade',
  kind: 1,
  hp: 24,
  speed: 90,
  radius: 10,
  contactDamage: 10,
  contactCooldownMs: 500,
  respawnMs: 8000,
  cost: 2,
  firstNight: 1,
  fireDamage: 5,
  behavior: 'chase',
} satisfies Enemy;

export const SWARMLING = {
  id: 'swarmling',
  kind: 2,
  hp: 6,
  speed: 110,
  radius: 8,
  contactDamage: 4,
  contactCooldownMs: 400,
  respawnMs: 8000,
  cost: 1,
  firstNight: 1,
  fireDamage: 0,
  behavior: 'chase',
} satisfies Enemy;

export const CINDER = {
  id: 'cinder',
  kind: 3,
  hp: 14,
  speed: 85,
  radius: 9,
  contactDamage: 4,
  contactCooldownMs: 500,
  respawnMs: 8000,
  cost: 2,
  firstNight: 3,
  fireDamage: 20,
  behavior: 'charger',
  detonateRadiusPx: 48,
} satisfies Enemy;

export const SPITTER = {
  id: 'spitter',
  kind: 4,
  hp: 18,
  speed: 50,
  radius: 9,
  contactDamage: 4,
  contactCooldownMs: 500,
  respawnMs: 8000,
  cost: 3,
  firstNight: 2,
  fireDamage: 0,
  behavior: 'ranged',
  attackRangePx: 280,
  attackCooldownMs: 2000,
  projectileDamage: 8,
  projectileSpeed: 220,
  projectileRadius: 4,
} satisfies Enemy;

export const BRUTE = {
  id: 'brute',
  kind: 5,
  hp: 90,
  speed: 40,
  radius: 14,
  contactDamage: 22,
  contactCooldownMs: 700,
  respawnMs: 8000,
  cost: 5,
  firstNight: 4,
  fireDamage: 15,
  behavior: 'chase',
} satisfies Enemy;

/** Every enemy in the run, in kind order. */
export const ENEMIES_DATA = [SHADE, SWARMLING, CINDER, SPITTER, BRUTE] as const;
