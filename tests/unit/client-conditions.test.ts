import { CARDS, NEEDLE, SCATTER } from '@emberfall/content';
import { computeStats, type PlayerStats } from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import { resolveConditions } from '../../client/src/game/conditions.ts';

const base = { maxHp: 120, moveSpeed: 150 };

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
  weaponKind: 'projectile',
  coneAngleDeg: 0,
  chainJumps: 0,
  chainRangePx: 0,
  burnDamagePerSecond: 0,
  burnDurationMs: 0,
  burnSpreadCount: 0,
  extraDawnChoices: 0,
  critChance: 0,
  critMultiplier: 1,
  reviveSpeedPct: 0,
  reviveShieldPct: 0,
  reviveShieldMs: 0,
  auraRegenPerSecond: 0,
  auraRadiusPx: 0,
  selfRegenAnywherePerSecond: 0,
  pulseRadiusPx: 0,
  healAmount: 0,
  slowPct: 0,
  bossSlowPct: 0,
  slowDurationMs: 0,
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

  it('keeps the Scattergun cone and small magazine in the resolved stats', () => {
    const scatter = computeStats({ ...base, weapon: SCATTER }, {}, CARDS);
    const conditions = resolveConditions(scatter, true, 160);

    expect(scatter.weaponId).toBe('scatter');
    expect(scatter.weaponWireId).toBe(2);
    expect(scatter.pellets).toBe(6);
    expect(scatter.spreadDeg).toBe(30);
    expect(scatter.magazineSize).toBe(6);
    expect(scatter.range).toBe(260);
    expect(conditions.fireRatePerSecond).toBeCloseTo(1.32);
  });

  it('keeps the Needle Bow pierce and long reach in the resolved stats', () => {
    const needle = computeStats({ ...base, weapon: NEEDLE }, {}, CARDS);
    const conditions = resolveConditions(needle, false, 160);

    expect(needle.weaponId).toBe('needle');
    expect(needle.pierce).toBe(2);
    expect(needle.projectileSpeed).toBe(820);
    expect(needle.range).toBe(680);
    expect(needle.pellets).toBe(1);
    expect(needle.outsideLightDamageMultiplier).toBe(1);
    expect(conditions.damage).toBe(needle.damage);
  });
});
