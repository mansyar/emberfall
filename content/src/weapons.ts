import type { Weapon } from './schemas.ts';

/** The starting sidearm: twelve rounds, slow reload, modest damage. */
export const PISTOL = {
  id: 'pistol',
  damage: 8,
  fireRatePerSecond: 3,
  projectileSpeed: 600,
  range: 520,
  projectileRadius: 3,
  magazineSize: 12,
  reloadMs: 1200,
} satisfies Weapon;
