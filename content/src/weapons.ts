import type { Weapon } from './schemas.ts';

/** The starting sidearm (GDD §12). */
export const PISTOL = {
  id: 'pistol',
  damage: 8,
  fireRatePerSecond: 3,
  projectileSpeed: 600,
  range: 520,
  projectileRadius: 3,
} satisfies Weapon;
