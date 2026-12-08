import { describe, expect, it } from 'vitest';
import {
  CONTENT,
  CHAIN_SPARK,
  DAWN_BELL,
  DEFAULT_WEAPON_ID,
  EMBER_PISTOL,
  FLAME_WAND,
  NEEDLE,
  PISTOL,
  SCATTER,
  WEAPONS,
  loadContent,
  validateContent,
  weaponById,
  weaponByWireId,
} from '@emberfall/content';
import {
  weaponWith,
  coneWeaponWith,
  chainWeaponWith,
  pulseWeaponWith,
} from './content-fixtures.ts';

describe('content definitions', () => {
  it('defines the Ember Pistol with the locked tuning values', () => {
    expect(EMBER_PISTOL).toEqual({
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
    });
  });

  it('defines the Scattergun with the locked tuning values', () => {
    expect(SCATTER).toEqual({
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
    });
  });

  it('defines the Needle Bow with the locked tuning values', () => {
    expect(NEEDLE).toEqual({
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
    });
  });

  it('defines the Flame Wand with the locked cone tuning values', () => {
    expect(FLAME_WAND).toEqual({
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
    });
  });

  it('defines the Chain Spark with the locked chain tuning values', () => {
    expect(CHAIN_SPARK).toEqual({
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
    });
  });

  it('defines Dawn Bell with the locked pulse tuning values', () => {
    expect(DAWN_BELL).toEqual({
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
    });
  });

  // AC-1: the catalog stays valid with six unique weapons and wire ids.
  it('ships six weapons with unique ids and wire ids', () => {
    expect(WEAPONS).toEqual([EMBER_PISTOL, SCATTER, NEEDLE, FLAME_WAND, CHAIN_SPARK, DAWN_BELL]);
    expect(new Set(WEAPONS.map((weapon) => weapon.id)).size).toBe(6);
    expect(WEAPONS.map((weapon) => weapon.wireId)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('looks weapons up by id and wire id, and defaults to the Ember Pistol', () => {
    expect(DEFAULT_WEAPON_ID).toBe('ember_pistol');
    expect(weaponById(DEFAULT_WEAPON_ID)).toEqual(EMBER_PISTOL);
    expect(weaponById('scatter')?.name).toBe('Scattergun');
    expect(weaponByWireId(2)).toEqual(SCATTER);
    expect(weaponByWireId(3)?.id).toBe('needle');
    expect(weaponById('flamewand')).toEqual(FLAME_WAND);
    expect(weaponByWireId(4)).toEqual(FLAME_WAND);
    expect(weaponById('spark')).toEqual(CHAIN_SPARK);
    expect(weaponByWireId(5)).toEqual(CHAIN_SPARK);
    expect(weaponById('bell')).toEqual(DAWN_BELL);
    expect(weaponByWireId(6)).toEqual(DAWN_BELL);
    expect(weaponById('missing')).toBeUndefined();
    expect(weaponByWireId(99)).toBeUndefined();
  });

  it('keeps PISTOL as an alias of the Ember Pistol for existing callers', () => {
    expect(PISTOL).toBe(EMBER_PISTOL);
    expect(PISTOL.id).toBe('ember_pistol');
  });
});

describe('content validation', () => {
  it('rejects a zero-damage weapon at load time', () => {
    expect(() => loadContent(weaponWith({ damage: 0 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a negative weapon damage', () => {
    expect(() => validateContent(weaponWith({ damage: -1 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a zero fire rate', () => {
    expect(() => validateContent(weaponWith({ fireRatePerSecond: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an empty weapon list', () => {
    expect(() => validateContent({ ...CONTENT, weapons: [] })).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate weapon ids', () => {
    expect(() =>
      validateContent({ ...CONTENT, weapons: [PISTOL, { ...PISTOL, damage: 9 }] }),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate weapon wire ids', () => {
    expect(() =>
      validateContent({ ...CONTENT, weapons: [EMBER_PISTOL, { ...SCATTER, wireId: 1 }] }),
    ).toThrow(/wire ids/);
  });

  it('rejects a weapon wire id outside 1..255', () => {
    expect(() => validateContent(weaponWith({ wireId: 0 }))).toThrow(/Invalid Emberfall content/);
    expect(() => validateContent(weaponWith({ wireId: 256 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a weapon with no pellets', () => {
    expect(() => validateContent(weaponWith({ pellets: 0 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a weapon with negative spread or pierce', () => {
    expect(() => validateContent(weaponWith({ spreadDeg: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(weaponWith({ basePierce: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a weapon kind other than projectile, cone, chain, or pulse', () => {
    expect(() => validateContent(weaponWith({ kind: 'beam' }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('accepts the pulse weapon and rejects invalid pulse tuning', () => {
    expect(validateContent(pulseWeaponWith({}))).toBeDefined();
    expect(() => validateContent(pulseWeaponWith({ pulseRadiusPx: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ healAmount: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ slowPct: 1.5 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ bossSlowPct: -0.1 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ slowDurationMs: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ magazineSize: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('accepts a cone angle from 1 through 360 and rejects anything else', () => {
    expect(validateContent(coneWeaponWith({ coneAngleDeg: 360 }))).toBeDefined();
    expect(() => validateContent(coneWeaponWith({ coneAngleDeg: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(coneWeaponWith({ coneAngleDeg: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(coneWeaponWith({ coneAngleDeg: 361 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a cone weapon with non-positive burn values', () => {
    expect(() => validateContent(coneWeaponWith({ burnDamagePerSecond: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(coneWeaponWith({ burnDurationMs: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a chain weapon with a non-positive range or an invalid jump count', () => {
    expect(() => validateContent(chainWeaponWith({ chainRangePx: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(chainWeaponWith({ chainRangePx: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(chainWeaponWith({ baseChainCount: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(chainWeaponWith({ baseChainCount: 1.5 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects duplicate wire ids across projectile, cone, chain, and pulse weapons', () => {
    expect(() =>
      validateContent({ ...CONTENT, weapons: [EMBER_PISTOL, { ...FLAME_WAND, wireId: 1 }] }),
    ).toThrow(/wire ids/);
    expect(() =>
      validateContent({ ...CONTENT, weapons: [EMBER_PISTOL, { ...CHAIN_SPARK, wireId: 1 }] }),
    ).toThrow(/wire ids/);
    expect(() =>
      validateContent({ ...CONTENT, weapons: [EMBER_PISTOL, { ...DAWN_BELL, wireId: 1 }] }),
    ).toThrow(/wire ids/);
  });
});
