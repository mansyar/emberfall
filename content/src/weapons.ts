import type { Weapon } from './schemas.ts';

/** The starting sidearm: twelve rounds, a slow reload, and modest damage. */
export const EMBER_PISTOL = {
  kind: 'projectile',
  id: 'ember_pistol',
  wireId: 1,
  name: 'Ember Pistol',
  damage: 8,
  fireRatePerSecond: 3,
  projectileSpeed: 600,
  range: 520,
  projectileRadius: 3,
  magazineSize: 12,
  reloadMs: 1200,
  pellets: 1,
  spreadDeg: 0,
  basePierce: 0,
} satisfies Weapon;

/** Six pellets in a close cone for point-blank clearing. */
export const SCATTER = {
  kind: 'projectile',
  id: 'scatter',
  wireId: 2,
  name: 'Scattergun',
  damage: 5,
  fireRatePerSecond: 1.2,
  projectileSpeed: 560,
  range: 260,
  projectileRadius: 2.5,
  magazineSize: 6,
  reloadMs: 1200,
  pellets: 6,
  spreadDeg: 30,
  basePierce: 0,
} satisfies Weapon;

/** One fast bolt that passes through two extra bodies. */
export const NEEDLE = {
  kind: 'projectile',
  id: 'needle',
  wireId: 3,
  name: 'Needle Bow',
  damage: 18,
  fireRatePerSecond: 1.5,
  projectileSpeed: 820,
  range: 680,
  projectileRadius: 3,
  magazineSize: 8,
  reloadMs: 1200,
  pellets: 1,
  spreadDeg: 0,
  basePierce: 2,
} satisfies Weapon;

/** The shipped weapon catalog, in wire-id order. */
export const WEAPONS: readonly Weapon[] = [EMBER_PISTOL, SCATTER, NEEDLE];
