import { describe, expect, it } from 'vitest';

import {
  CHAIN_SPARK,
  DAWN_BELL,
  EMBER_PISTOL,
  FLAME_WAND,
  NEEDLE,
  SCATTER,
} from '@emberfall/content';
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
  weapon: EMBER_PISTOL,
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
  {
    id: 'kindling',
    tag: 1,
    maxStacks: 2,
    modifiers: { burnDamagePerSecond: 3, burnDurationMs: 3000 },
  },
  { id: 'wildfire', tag: 1, maxStacks: 1, modifiers: { burnSpreadCount: 1 } },
  { id: 'w_bell', tag: 3, maxStacks: 1, replacesWeaponId: 'bell', modifiers: {} },
  { id: 'deep_pockets', tag: 0, maxStacks: 2, modifiers: { magazinePct: 0.5 } },
  {
    id: 'split_shot',
    tag: 2,
    maxStacks: 2,
    modifiers: { extraProjectiles: 1, damagePct: -0.1 },
  },
  {
    id: 'ember_sight',
    tag: 2,
    maxStacks: 3,
    modifiers: { critChancePct: 0.1, critDamagePct: 0.5 },
  },
  {
    id: 'kind_hands',
    tag: 3,
    maxStacks: 1,
    modifiers: { reviveSpeedPct: 0.4, reviveShieldPct: 0.25, reviveShieldMs: 5000 },
  },
  {
    id: 'shared_warmth',
    tag: 3,
    maxStacks: 1,
    modifiers: {
      auraRegenPerSecond: 1,
      auraRadiusPx: 80,
      selfRegenAnywherePerSecond: 1,
    },
  },
  {
    id: 'ember_pact',
    tag: 4,
    maxStacks: 1,
    modifiers: { outsideLightDamagePct: 0.25, maxHpFlat: -10 },
  },
  { id: 'second_dawn', tag: 4, maxStacks: 1, modifiers: { extraDawnChoices: 1 } },
];

describe('computeStats', () => {
  it('is the identity for an empty loadout', () => {
    expect(computeStats(base, {}, cards)).toEqual({
      maxHp: 100,
      moveSpeed: 200,
      weaponId: 'ember_pistol',
      weaponWireId: 1,
      damage: 8,
      fireRatePerSecond: 3,
      pierce: 0,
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
      regenInsidePerSecond: 0,
      lightRadiusFlat: 0,
      dashCooldownMs: BASE_DASH_COOLDOWN_MS,
      outsideLightDamageMultiplier: 1,
      outsideLightSpeedMultiplier: 1,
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

  it('defaults to the Ember Pistol when no weapon is supplied', () => {
    const stats = computeStats({ maxHp: 100, moveSpeed: 200 }, {}, cards);

    expect(stats.weaponId).toBe('ember_pistol');
    expect(stats.weaponWireId).toBe(1);
    expect(stats.damage).toBe(8);
    expect(stats.magazineSize).toBe(12);
  });

  it('resolves every projectile stat from the active weapon', () => {
    const stats = computeStats({ ...base, weapon: SCATTER }, {}, cards);

    expect(stats).toMatchObject({
      weaponId: 'scatter',
      weaponWireId: 2,
      damage: 5,
      fireRatePerSecond: 1.2,
      pierce: 0,
      magazineSize: 6,
      reloadMs: 1200,
      pellets: 6,
      spreadDeg: 30,
      range: 260,
      projectileSpeed: 560,
      projectileRadius: 2.5,
    });
  });

  it('adds the weapon base pierce to pierce card stacks', () => {
    // AC-3: Needle Bow with one Through and Through reaches three bodies.
    const stats = computeStats({ ...base, weapon: NEEDLE }, { through_and_through: 1 }, cards);

    expect(stats.pierce).toBe(3);
  });

  it('applies passive damage stacks to the active weapon', () => {
    // AC-3: Scattergun with one Sharpened Embers deals six damage.
    const stats = computeStats({ ...base, weapon: SCATTER }, { sharpened_embers: 1 }, cards);

    expect(stats.damage).toBe(6);
  });

  it('keeps passive stacks when the active weapon changes', () => {
    const loadout: Loadout = { through_and_through: 1 };
    const scatter = computeStats({ ...base, weapon: SCATTER }, loadout, cards);
    const needle = computeStats({ ...base, weapon: NEEDLE }, loadout, cards);

    expect(needle.weaponId).toBe('needle');
    expect(needle.pierce).toBe(3);
    expect(scatter.pierce).toBe(1);
    expect(needle.maxHp).toBe(scatter.maxHp);
    expect(needle.lightRadiusFlat).toBe(scatter.lightRadiusFlat);
  });

  it('scales Flame Wand burn DPS with Kindling stacks and Sharpened Embers', () => {
    // AC-3: 3 innate + 2 x 3 Kindling, all scaled by +20% damage.
    const stats = computeStats(
      { ...base, weapon: FLAME_WAND },
      { kindling: 2, sharpened_embers: 1 },
      cards,
    );

    expect(stats.weaponKind).toBe('cone');
    expect(stats.coneAngleDeg).toBe(50);
    expect(stats.burnDamagePerSecond).toBeCloseTo(10.8);
    expect(stats.burnDurationMs).toBe(3000);
  });

  it('adds a Wildfire stack to burn spread without changing burn DPS', () => {
    const stats = computeStats({ ...base, weapon: FLAME_WAND }, { wildfire: 1 }, cards);

    expect(stats.burnSpreadCount).toBe(1);
    expect(stats.burnDamagePerSecond).toBe(3);
  });

  it('adds pierce to Chain Spark jumps but not to projectile weapons', () => {
    // AC-3: 2 innate chains + 2 Through and Through stacks reach five bodies.
    const chain = computeStats({ ...base, weapon: CHAIN_SPARK }, { through_and_through: 2 }, cards);
    const projectile = computeStats({ ...base, weapon: NEEDLE }, { through_and_through: 2 }, cards);

    expect(chain.weaponKind).toBe('chain');
    expect(chain.chainJumps).toBe(4);
    expect(chain.chainRangePx).toBe(160);
    expect(projectile.chainJumps).toBe(0);
    expect(projectile.chainRangePx).toBe(0);
  });

  it('uses the default burn duration when only cards provide burn', () => {
    const stats = computeStats(base, { kindling: 2 }, cards);

    expect(stats.burnDamagePerSecond).toBeCloseTo(6);
    expect(stats.burnDurationMs).toBe(3000);
    expect(computeStats(base, {}, cards).burnDurationMs).toBe(0);
  });
});

describe('new loadout cards', () => {
  // AC-2: Deep Pockets scales the magazine additively and clamps to stacks.
  it('scales magazine size by Deep Pockets stacks', () => {
    const one = computeStats(base, { deep_pockets: 1 }, cards);
    const two = computeStats(base, { deep_pockets: 2 }, cards);

    expect(one.magazineSize).toBe(18);
    expect(two.magazineSize).toBe(24);
    expect(computeStats(base, { deep_pockets: 9 }, cards).magazineSize).toBe(24);
  });

  it('never drops the magazine below one round', () => {
    const stats = computeStats(base, { deep_pockets: 1 }, [
      { id: 'deep_pockets', tag: 0, maxStacks: 2, modifiers: { magazinePct: -0.99 } },
    ]);

    expect(stats.magazineSize).toBe(1);
  });

  // AC-2: Split Shot scales differently for each weapon archetype.
  it('adds pellets and spread to zero-spread projectile weapons', () => {
    const one = computeStats(base, { split_shot: 1 }, cards);
    const two = computeStats(base, { split_shot: 2 }, cards);

    expect(one.pellets).toBe(2);
    expect(one.spreadDeg).toBe(8);
    expect(two.pellets).toBe(3);
    expect(two.spreadDeg).toBe(16);
    expect(two.damage).toBeCloseTo(8 * 0.8);
  });

  it('keeps an existing spread and adds pellets to a multi-pellet weapon', () => {
    const stats = computeStats({ ...base, weapon: SCATTER }, { split_shot: 1 }, cards);

    expect(stats.pellets).toBe(7);
    expect(stats.spreadDeg).toBe(30);
  });

  it('adds pellets to chain weapons and widens cone weapons', () => {
    const chain = computeStats({ ...base, weapon: CHAIN_SPARK }, { split_shot: 1 }, cards);
    const cone = computeStats({ ...base, weapon: FLAME_WAND }, { split_shot: 2 }, cards);

    expect(chain.weaponKind).toBe('chain');
    expect(chain.pellets).toBe(2);
    expect(chain.spreadDeg).toBe(8);
    expect(cone.weaponKind).toBe('cone');
    expect(cone.coneAngleDeg).toBe(80);
    expect(cone.pellets).toBe(0);
  });

  it('grows the pulse radius and leaves the pulse magazine empty', () => {
    const one = computeStats({ ...base, weapon: DAWN_BELL }, { split_shot: 1 }, cards);
    const two = computeStats({ ...base, weapon: DAWN_BELL }, { split_shot: 2 }, cards);

    expect(one.weaponKind).toBe('pulse');
    expect(one.pulseRadiusPx).toBeCloseTo(192);
    expect(two.pulseRadiusPx).toBeCloseTo(224);
    expect(one.magazineSize).toBe(0);
    expect(computeStats(base, { deep_pockets: 2 }, cards).magazineSize).toBe(24);
  });

  // AC-2: Ember Sight crit math stacks additively and clamps at 100%.
  it('resolves Ember Sight crit chance and multiplier', () => {
    const one = computeStats(base, { ember_sight: 1 }, cards);
    const three = computeStats(base, { ember_sight: 3 }, cards);
    const capped = computeStats(base, { ember_sight: 1 }, [
      { id: 'ember_sight', tag: 2, maxStacks: 3, modifiers: { critChancePct: 2 } },
    ]);

    expect(one.critChance).toBeCloseTo(0.1);
    expect(one.critMultiplier).toBeCloseTo(1.5);
    expect(three.critChance).toBeCloseTo(0.3);
    expect(three.critMultiplier).toBeCloseTo(2.5);
    expect(capped.critChance).toBe(1);
  });

  it('applies Kind Hands revive speed and shield', () => {
    const stats = computeStats(base, { kind_hands: 1 }, cards);

    expect(stats.reviveSpeedPct).toBeCloseTo(0.4);
    expect(stats.reviveShieldPct).toBeCloseTo(0.25);
    expect(stats.reviveShieldMs).toBe(5000);
  });

  it('applies Shared Warmth aura and self regeneration', () => {
    const stats = computeStats(base, { shared_warmth: 1 }, cards);

    expect(stats.auraRegenPerSecond).toBe(1);
    expect(stats.auraRadiusPx).toBe(80);
    expect(stats.selfRegenAnywherePerSecond).toBe(1);
  });

  it('adds a dawn choice from Second Dawn', () => {
    expect(computeStats(base, { second_dawn: 1 }, cards).extraDawnChoices).toBe(1);
  });

  // FR-9: Ember Pact trades max HP for outside-light damage, floored at 10.
  it('lowers max HP by Ember Pact but clamps it at ten', () => {
    const stats = computeStats(base, { ember_pact: 1 }, cards);
    const clamped = computeStats({ maxHp: 5, moveSpeed: 200 }, { ember_pact: 1 }, cards);

    expect(stats.maxHp).toBe(90);
    expect(stats.outsideLightDamageMultiplier).toBeCloseTo(1.25);
    expect(clamped.maxHp).toBe(10);
  });

  it('keeps damage non-negative under heavy negative modifiers', () => {
    const stats = computeStats(base, { split_shot: 2 }, [
      { id: 'split_shot', tag: 2, maxStacks: 2, modifiers: { damagePct: -5 } },
    ]);

    expect(stats.damage).toBe(0);
  });

  // AC-2: the w_bell card resolves the full Dawn Bell pulse profile.
  it('resolves the Dawn Bell pulse profile', () => {
    const stats = computeStats({ ...base, weapon: DAWN_BELL }, { w_bell: 1 }, cards);

    expect(stats).toMatchObject({
      weaponId: 'bell',
      weaponWireId: 6,
      weaponKind: 'pulse',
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
    });
  });
});
