import type { PulseWeapon, Weapon } from './schemas.ts';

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

/** A short flame cone that ignites everything it touches. */
export const FLAME_WAND = {
  kind: 'cone',
  id: 'flamewand',
  wireId: 4,
  name: 'Flame Wand',
  damage: 3,
  fireRatePerSecond: 6,
  range: 180,
  coneAngleDeg: 50,
  magazineSize: 40,
  reloadMs: 1200,
  burnDamagePerSecond: 3,
  burnDurationMs: 3000,
} satisfies Weapon;

/** A fast bolt that leaps between nearby bodies. */
export const CHAIN_SPARK = {
  kind: 'chain',
  id: 'spark',
  wireId: 5,
  name: 'Chain Spark',
  damage: 10,
  fireRatePerSecond: 2,
  projectileSpeed: 680,
  range: 520,
  projectileRadius: 3,
  magazineSize: 10,
  reloadMs: 1200,
  pellets: 1,
  spreadDeg: 0,
  basePierce: 0,
  baseChainCount: 2,
  chainRangePx: 160,
} satisfies Weapon;

/** A slow cooldown bell that slows enemies and heals allies inside its ring. */
export const DAWN_BELL = {
  kind: 'pulse',
  id: 'bell',
  wireId: 6,
  name: 'Dawn Bell',
  damage: 12,
  fireRatePerSecond: 1 / 6,
  range: 160,
  pulseRadiusPx: 160,
  healAmount: 12,
  slowPct: 0.4,
  bossSlowPct: 0.2,
  slowDurationMs: 3000,
  magazineSize: 0,
  reloadMs: 0,
} satisfies PulseWeapon;

/** The shipped weapon catalog, in wire-id order. */
export const WEAPONS: readonly Weapon[] = [
  EMBER_PISTOL,
  SCATTER,
  NEEDLE,
  FLAME_WAND,
  CHAIN_SPARK,
  DAWN_BELL,
];
