import { describe, expect, it } from 'vitest';

import {
  BASE_DASH_COOLDOWN_MS,
  MIN_DASH_COOLDOWN_MS,
  computeStats,
  type CardDefinition,
  type Loadout,
} from '@emberfall/shared';

const base = {
  maxHp: 100,
  moveSpeed: 200,
  weapon: { damage: 8, fireRatePerSecond: 3 },
};

const cards: readonly CardDefinition[] = [
  { id: 'sharpened_embers', tag: 1, maxStacks: 3, modifiers: { damagePct: 0.2 } },
  { id: 'quick_hands', tag: 1, maxStacks: 3, modifiers: { fireRatePct: 0.15 } },
  { id: 'thicker_cloak', tag: 3, maxStacks: 3, modifiers: { maxHpFlat: 20 } },
  { id: 'through_and_through', tag: 2, maxStacks: 2, modifiers: { pierceFlat: 1 } },
  { id: 'slow_warmth', tag: 3, maxStacks: 2, modifiers: { regenInsidePerSecond: 1 } },
  {
    id: 'wider_hearth',
    tag: 3,
    maxStacks: 2,
    modifiers: { lightRadiusFlat: 18, regenInsidePerSecond: 1 },
  },
  { id: 'quick_step', tag: 4, maxStacks: 2, modifiers: { dashCooldownPct: -0.3 } },
  {
    id: 'night_eyes',
    tag: 4,
    maxStacks: 2,
    modifiers: { outsideLightDamagePct: 0.1, outsideLightSpeedPct: 0.05 },
  },
];

describe('computeStats', () => {
  it('is the identity for an empty loadout', () => {
    expect(computeStats(base, {}, cards)).toEqual({
      maxHp: 100,
      moveSpeed: 200,
      damage: 8,
      fireRatePerSecond: 3,
      pierce: 0,
      regenInsidePerSecond: 0,
      lightRadiusFlat: 0,
      dashCooldownMs: BASE_DASH_COOLDOWN_MS,
      outsideLightDamageMultiplier: 1,
      outsideLightSpeedMultiplier: 1,
    });
  });

  it('adds the same card within a stat', () => {
    const stats = computeStats(base, { sharpened_embers: 3 }, cards);

    expect(stats.damage).toBeCloseTo(8 * 1.6);
    expect(stats.fireRatePerSecond).toBe(3);
  });

  it('applies the summed percentage once to the base', () => {
    const once = computeStats(base, { sharpened_embers: 2 }, cards);
    const compounded = 8 * 1.2 * 1.2;

    expect(once.damage).toBeCloseTo(8 * 1.4);
    expect(once.damage).not.toBeCloseTo(compounded);
  });

  it('sums flat bonuses across cards and stacks', () => {
    const stats = computeStats(base, { thicker_cloak: 1, slow_warmth: 1, wider_hearth: 2 }, cards);

    expect(stats.maxHp).toBe(120);
    expect(stats.regenInsidePerSecond).toBe(3);
    expect(stats.lightRadiusFlat).toBe(36);
  });

  it('stacks pierce and fire rate additively', () => {
    const stats = computeStats(base, { through_and_through: 2, quick_hands: 3 }, cards);

    expect(stats.pierce).toBe(2);
    expect(stats.fireRatePerSecond).toBeCloseTo(3 * 1.45);
  });

  it('applies outside-light multipliers', () => {
    const stats = computeStats(base, { night_eyes: 2 }, cards);

    expect(stats.outsideLightDamageMultiplier).toBeCloseTo(1.2);
    expect(stats.outsideLightSpeedMultiplier).toBeCloseTo(1.1);
  });

  it('lowers the dash cooldown and clamps it at the floor', () => {
    const reduced = computeStats(base, { quick_step: 2 }, cards);
    const floored = computeStats(base, { quick_step: 2 }, [
      { id: 'quick_step', tag: 4, maxStacks: 2, modifiers: { dashCooldownPct: -1 } },
    ]);

    expect(reduced.dashCooldownMs).toBe(560);
    expect(floored.dashCooldownMs).toBe(MIN_DASH_COOLDOWN_MS);
  });

  it('never raises the dash cooldown above the base', () => {
    const stats = computeStats(base, { slow_hands: 1 }, [
      { id: 'slow_hands', tag: 4, maxStacks: 1, modifiers: { dashCooldownPct: 0.5 } },
    ]);

    expect(stats.dashCooldownMs).toBe(BASE_DASH_COOLDOWN_MS);
  });

  it('clamps stacks to the card maximum', () => {
    const atMax = computeStats(base, { sharpened_embers: 3 }, cards);
    const overMax = computeStats(base, { sharpened_embers: 9 }, cards);

    expect(overMax).toEqual(atMax);
  });

  it('ignores unknown cards and non-positive stacks', () => {
    const loadout: Loadout = { mystery_card: 5, sharpened_embers: 0 };

    expect(computeStats(base, loadout, cards)).toEqual(computeStats(base, {}, cards));
  });
});
