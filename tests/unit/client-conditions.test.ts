import { describe, expect, it } from 'vitest';

import type { PlayerStats } from '@emberfall/shared';
import { resolveConditions } from '../../client/src/game/conditions.ts';

const stats: PlayerStats = {
  maxHp: 120,
  moveSpeed: 150,
  damage: 10,
  fireRatePerSecond: 4,
  pierce: 0,
  regenInsidePerSecond: 1,
  lightRadiusFlat: 18,
  dashCooldownMs: 980,
  outsideLightDamageMultiplier: 1.25,
  outsideLightSpeedMultiplier: 0.9,
  weaponId: 'ember_pistol',
  weaponWireId: 1,
  magazineSize: 12,
  reloadMs: 1200,
  pellets: 1,
  spreadDeg: 0,
  range: 520,
  projectileSpeed: 600,
  projectileRadius: 3,
};

describe('light conditions', () => {
  it('fires 10% faster inside the light and keeps damage and speed', () => {
    const inside = resolveConditions(stats, true, 178);
    expect(inside.fireRatePerSecond).toBeCloseTo(4.4);
    expect(inside.damage).toBe(10);
    expect(inside.moveSpeed).toBe(150);
  });

  it('trades damage and speed outside the light with Night Eyes', () => {
    const outside = resolveConditions(stats, false, 160);
    expect(outside.damage).toBeCloseTo(12.5);
    expect(outside.moveSpeed).toBeCloseTo(135);
    expect(outside.fireRatePerSecond).toBe(4);
  });

  it('reports the light radius the caller resolved from the snapshot', () => {
    expect(resolveConditions(stats, true, 160 + stats.lightRadiusFlat).lightRadiusPx).toBe(178);
    expect(resolveConditions(stats, true, 160).lightRadiusPx).toBe(160);
  });

  it('uses the loadout dash cooldown unchanged', () => {
    expect(resolveConditions(stats, true, 160).dashCooldownMs).toBe(980);
  });
});
