import { describe, expect, it } from 'vitest';

import { CAMPSITE, CONTENT, PISTOL, SHADE, loadContent, validateContent } from '@emberfall/content';

const MIN_SPAWN_FIRE_DISTANCE_PX = 220;

function weaponWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, weapons: [{ ...PISTOL, ...overrides }] };
}

function enemyWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, enemies: [{ ...SHADE, ...overrides }] };
}

function arenaWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, arena: { ...CAMPSITE, ...overrides } };
}

describe('content definitions', () => {
  it('defines the pistol with the locked tuning values', () => {
    expect(PISTOL).toEqual({
      id: 'pistol',
      damage: 8,
      fireRatePerSecond: 3,
      projectileSpeed: 600,
      range: 520,
      projectileRadius: 3,
    });
  });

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
    });
  });

  it('defines a 1280x720 campsite with a 100 HP fire', () => {
    expect(CAMPSITE.width).toBe(1280);
    expect(CAMPSITE.height).toBe(720);
    expect(CAMPSITE.fire).toEqual({ x: 640, y: 380, hp: 100 });
  });

  it('keeps five to seven obstacles inside the arena', () => {
    expect(CAMPSITE.obstacles.length).toBeGreaterThanOrEqual(5);
    expect(CAMPSITE.obstacles.length).toBeLessThanOrEqual(7);

    for (const obstacle of CAMPSITE.obstacles) {
      expect(obstacle.width).toBeGreaterThan(0);
      expect(obstacle.height).toBeGreaterThan(0);
      expect(obstacle.x).toBeGreaterThanOrEqual(0);
      expect(obstacle.y).toBeGreaterThanOrEqual(0);
      expect(obstacle.x + obstacle.width).toBeLessThanOrEqual(CAMPSITE.width);
      expect(obstacle.y + obstacle.height).toBeLessThanOrEqual(CAMPSITE.height);
    }
  });

  it('places eight spawn points on the arena edge, clear of obstacles and the fire', () => {
    expect(CAMPSITE.spawnPoints).toHaveLength(8);

    for (const spawn of CAMPSITE.spawnPoints) {
      const distance = Math.hypot(spawn.x - CAMPSITE.fire.x, spawn.y - CAMPSITE.fire.y);
      expect(distance).toBeGreaterThanOrEqual(MIN_SPAWN_FIRE_DISTANCE_PX);

      for (const obstacle of CAMPSITE.obstacles) {
        const inside =
          spawn.x > obstacle.x &&
          spawn.x < obstacle.x + obstacle.width &&
          spawn.y > obstacle.y &&
          spawn.y < obstacle.y + obstacle.height;
        expect(inside).toBe(false);
      }
    }
  });

  it('exposes the validated content bundle', () => {
    expect(CONTENT.weapons).toEqual([PISTOL]);
    expect(CONTENT.enemies).toEqual([SHADE]);
    expect(CONTENT.arena).toEqual(CAMPSITE);
  });

  it('round-trips the shipped content through the validator', () => {
    expect(validateContent(CONTENT)).toEqual(CONTENT);
  });
});

describe('content validation', () => {
  it('loads the shipped bundle after validation', () => {
    expect(loadContent(CONTENT)).toEqual(CONTENT);
  });

  it('rejects a zero-damage weapon at load time', () => {
    expect(() => loadContent(weaponWith({ damage: 0 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a missing spawn list at load time', () => {
    expect(() => loadContent(arenaWith({ spawnPoints: undefined }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a negative weapon damage', () => {
    expect(() => validateContent(weaponWith({ damage: -1 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a zero fire rate', () => {
    expect(() => validateContent(weaponWith({ fireRatePerSecond: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a negative enemy speed', () => {
    expect(() => validateContent(enemyWith({ speed: -90 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an empty weapon list', () => {
    expect(() => validateContent({ ...CONTENT, weapons: [] })).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an empty enemy list', () => {
    expect(() => validateContent({ ...CONTENT, enemies: [] })).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an empty obstacle list', () => {
    expect(() => validateContent(arenaWith({ obstacles: [] }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an empty spawn list', () => {
    expect(() => validateContent(arenaWith({ spawnPoints: [] }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an obstacle outside the arena', () => {
    const obstacles = [{ x: 1200, y: 0, width: 200, height: 100 }, ...CAMPSITE.obstacles.slice(1)];

    expect(() => validateContent(arenaWith({ obstacles }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a zero-size obstacle', () => {
    const obstacles = [{ x: 10, y: 10, width: 0, height: 10 }, ...CAMPSITE.obstacles.slice(1)];

    expect(() => validateContent(arenaWith({ obstacles }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a spawn point inside an obstacle', () => {
    const obstacles = [
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 1100, y: 0, width: 100, height: 100 },
      { x: 0, y: 620, width: 100, height: 100 },
      { x: 1100, y: 620, width: 100, height: 100 },
      { x: 590, y: 0, width: 100, height: 40 },
    ];

    expect(() => validateContent(arenaWith({ obstacles }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a spawn point too close to the fire', () => {
    const spawnPoints = CAMPSITE.spawnPoints.map(() => ({
      x: CAMPSITE.fire.x,
      y: CAMPSITE.fire.y,
    }));

    expect(() => validateContent(arenaWith({ spawnPoints }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a fire outside the arena', () => {
    expect(() =>
      validateContent(arenaWith({ fire: { x: 2000, y: CAMPSITE.fire.y, hp: CAMPSITE.fire.hp } })),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate weapon ids', () => {
    expect(() =>
      validateContent({ ...CONTENT, weapons: [PISTOL, { ...PISTOL, damage: 9 }] }),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate enemy ids', () => {
    expect(() => validateContent({ ...CONTENT, enemies: [SHADE, { ...SHADE, hp: 30 }] })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an unknown arena field', () => {
    expect(() => validateContent(arenaWith({ lava: true }))).toThrow(/Invalid Emberfall content/);
  });

  it('reports the failing path in the error message', () => {
    expect(() => validateContent(weaponWith({ damage: -1 }))).toThrow(/weapons/);
  });
});
