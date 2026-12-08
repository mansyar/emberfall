import { describe, expect, it } from 'vitest';
import { CONTENT, ENEMIES, SHADE, enemyByKind, validateContent } from '@emberfall/content';
import { enemyWith } from './content-fixtures.ts';

describe('content definitions', () => {
  it('defines the shade with the locked tuning values', () => {
    expect(SHADE).toEqual({
      id: 'shade',
      kind: 1,
      hp: 24,
      speed: 90,
      radius: 10,
      contactDamage: 10,
      contactCooldownMs: 500,
      respawnMs: 8000,
      cost: 2,
      firstNight: 1,
      fireDamage: 5,
      behavior: 'chase',
    });
  });

  it('carries five enemies with unique kinds and first nights', () => {
    expect(ENEMIES).toHaveLength(5);
    expect(new Set(ENEMIES.map((enemy) => enemy.kind)).size).toBe(5);
    expect(enemyByKind(2)?.id).toBe('swarmling');
    expect(enemyByKind(3)?.behavior).toBe('charger');
    expect(enemyByKind(4)?.behavior).toBe('ranged');
    expect(enemyByKind(5)?.hp).toBe(90);
    expect(enemyByKind(99)).toBeUndefined();
  });
});

describe('content validation', () => {
  it('rejects a negative enemy speed', () => {
    expect(() => validateContent(enemyWith({ speed: -90 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a first night outside 1..10', () => {
    expect(() => validateContent(enemyWith({ firstNight: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(enemyWith({ firstNight: 11 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a ranged enemy missing its projectile fields', () => {
    expect(() => validateContent(enemyWith({ behavior: 'ranged' }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() =>
      validateContent(
        enemyWith({
          behavior: 'ranged',
          attackRangePx: 280,
          attackCooldownMs: 2000,
          projectileDamage: 8,
          projectileSpeed: 220,
        }),
      ),
    ).toThrow(/projectileRadius/);
  });

  it('rejects a charger missing its detonation or fire damage', () => {
    expect(() => validateContent(enemyWith({ behavior: 'charger' }))).toThrow(/detonateRadiusPx/);
    expect(() =>
      validateContent(enemyWith({ behavior: 'charger', detonateRadiusPx: 48, fireDamage: 0 })),
    ).toThrow(/fireDamage/);
  });

  it('rejects an empty enemy list', () => {
    expect(() => validateContent({ ...CONTENT, enemies: [] })).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate enemy ids', () => {
    expect(() => validateContent({ ...CONTENT, enemies: [SHADE, { ...SHADE, hp: 30 }] })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects duplicate enemy kinds', () => {
    const enemies = ENEMIES.map((enemy) => ({ ...enemy, kind: 1 }));

    expect(() => validateContent({ ...CONTENT, enemies })).toThrow(/Invalid Emberfall content/);
  });
});
