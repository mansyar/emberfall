import type { Enemy } from './schemas.ts';

/** Night-one chaser (GDD §10): slow, low HP, dangerous in a pack. */
export const SHADE = {
  id: 'shade',
  kind: 1,
  hp: 24,
  speed: 90,
  radius: 10,
  contactDamage: 10,
  contactCooldownMs: 500,
  respawnMs: 8000,
} satisfies Enemy;
