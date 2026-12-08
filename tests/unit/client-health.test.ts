import { describe, expect, it } from 'vitest';

import { LIGHT } from '@emberfall/content';
import type { PlayerStats } from '@emberfall/shared';
import { regenRatePerSecond } from '../../client/src/game/conditions.ts';
import {
  adoptServerHealth,
  applyContact,
  applyDamage,
  FULL_HEALTH,
  isContactHit,
  reviveAt,
  stepRegen,
} from '../../client/src/game/health.ts';

const contact = { x: 100, y: 100, radius: 10, damage: 10 };

const stats: PlayerStats = {
  maxHp: 120,
  moveSpeed: 150,
  damage: 10,
  fireRatePerSecond: 4,
  pierce: 0,
  regenInsidePerSecond: 1,
  lightRadiusFlat: 0,
  dashCooldownMs: 1400,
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

describe('client health', () => {
  it('lands contact only when the bodies touch', () => {
    expect(isContactHit({ x: 116, y: 100 }, contact, 6)).toBe(true);
    expect(isContactHit({ x: 116.01, y: 100 }, contact, 6)).toBe(false);
  });

  it('subtracts damage and downs at zero', () => {
    const hurt = applyDamage(FULL_HEALTH, 30);
    expect(hurt).toEqual({ hp: 70, downed: false });

    const downed = applyDamage({ hp: 10, downed: false }, 25);
    expect(downed).toEqual({ hp: 0, downed: true });

    expect(applyDamage(downed, 10)).toBe(downed);
  });

  it('reaches zero after ten 10-damage contacts and stays downed', () => {
    let state = FULL_HEALTH;
    for (let step = 0; step < 10; step += 1) {
      state = applyContact(state, { x: 112, y: 100 }, contact, 6);
    }

    expect(state).toEqual({ hp: 0, downed: true });
    expect(applyContact(state, { x: 100, y: 100 }, contact, 6)).toBe(state);
  });

  it('ignores a contact that is out of reach', () => {
    expect(applyContact(FULL_HEALTH, { x: 130, y: 100 }, contact, 6)).toBe(FULL_HEALTH);
    expect(applyContact(FULL_HEALTH, { x: 112, y: 100 }, contact, 6).hp).toBe(90);
  });

  it('ratchets HP down from snapshots during the night, never up', () => {
    const hurt = { hp: 40, downed: false };
    expect(adoptServerHealth(hurt, 100, false, 100, false)).toBe(hurt);
    expect(adoptServerHealth(hurt, 35, false, 100, false)).toEqual({ hp: 35, downed: false });
    expect(adoptServerHealth({ hp: 70, downed: false }, 90, false, 100, false).hp).toBe(70);
  });

  it('adopts a downed snapshot and never resurrects during the night', () => {
    const downed = adoptServerHealth(FULL_HEALTH, 100, true, 100, false);
    expect(downed).toEqual({ hp: 100, downed: true });
    expect(adoptServerHealth(downed, 100, false, 100, false)).toBe(downed);
  });

  it('adopts the server HP and clears downed on a dawn revive, clamped to max HP', () => {
    const downed = { hp: 0, downed: true };
    expect(adoptServerHealth(downed, 60, false, 120, true)).toEqual({ hp: 60, downed: false });
    expect(adoptServerHealth(downed, 200, false, 120, true)).toEqual({ hp: 120, downed: false });
    expect(adoptServerHealth(downed, 0, false, 120, true)).toEqual({ hp: 0, downed: true });
  });

  it('force-revives at the granted HP, clearing downed and never returning zero', () => {
    const downed = { hp: 0, downed: true };
    expect(reviveAt(downed, 60, 120)).toEqual({ hp: 60, downed: false });
    expect(reviveAt(downed, 200, 120)).toEqual({ hp: 120, downed: false });
    expect(reviveAt(downed, 0, 120)).toEqual({ hp: 1, downed: false });
    expect(reviveAt(downed, -5, 120)).toEqual({ hp: 1, downed: false });
  });

  it('uses the base cap for malformed force-up inputs', () => {
    const downed = { hp: 0, downed: true };
    expect(reviveAt(downed, Number.NaN, 120).hp).toBe(120);
    expect(reviveAt(downed, Number.POSITIVE_INFINITY, 120).hp).toBe(120);
    expect(reviveAt(downed, 60, Number.NaN)).toEqual({ hp: 60, downed: false });
  });

  it('leaves an already-revived avatar unchanged at the same HP', () => {
    const healthy = { hp: 60, downed: false };
    expect(reviveAt(healthy, 60, 120)).toBe(healthy);
    expect(reviveAt(healthy, 90, 120)).toEqual({ hp: 90, downed: false });
  });

  it('regenerates only inside the light and only after the delay', () => {
    expect(regenRatePerSecond(stats, false, 10_000, 0)).toBe(0);
    expect(regenRatePerSecond(stats, true, LIGHT.regenDelayMs - 1, 0)).toBe(0);
    expect(regenRatePerSecond(stats, true, LIGHT.regenDelayMs, 0)).toBe(
      LIGHT.regenPerSecond + stats.regenInsidePerSecond,
    );
  });

  it('caps regeneration at max HP and never revives a downed avatar', () => {
    const healed = stepRegen({ hp: 119, downed: false }, 3, 1000, 120);
    expect(healed.hp).toBe(120);

    const downed = { hp: 0, downed: true };
    expect(stepRegen(downed, 3, 1000, 120)).toBe(downed);
  });
});
