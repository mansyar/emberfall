import { describe, expect, it } from 'vitest';
import {
  CAMPSITE,
  CARDS,
  CONTENT,
  EMBER,
  ENEMIES,
  LIGHT,
  NIGHTS,
  REVIVE,
  RUN,
  STOKE,
  WEAPONS,
  loadContent,
  validateContent,
} from '@emberfall/content';
import {
  MIN_SPAWN_FIRE_DISTANCE_PX,
  weaponWith,
  arenaWith,
  nightsWith,
} from './content-fixtures.ts';

describe('content definitions', () => {
  it('defines the run, light, and ember tuning', () => {
    expect(RUN).toEqual({
      nights: 10,
      dawnDurationMs: 20000,
      dawnFireHeal: 15,
      reviveHpPercent: 0.5,
    });
    expect(LIGHT).toEqual({
      baseRadiusPx: 160,
      shrinkPerNightPx: 5,
      regenPerSecond: 2,
      regenDelayMs: 3000,
      fireRateBonusPct: 0.1,
    });
    expect(EMBER).toEqual({
      pityKills: 5,
      pityKillsLowFire: 3,
      lowFirePercent: 0.5,
      swarmlingKillWeight: 0.5,
      pickupRadiusPx: 24,
      depositRadiusPx: 40,
      healPerEmber: 5,
      carryCap: 3,
    });
  });

  it('defines the stoke tuning and exposes it on CONTENT', () => {
    const expected = {
      maxCharge: 100,
      chargeMs: 3000,
      rangePx: 40,
      rangeTolerancePx: 8,
      clearsShadeCharge: 34,
      clearsBruteCharge: 67,
      emberHealPerCleared: 5,
    };
    expect(STOKE).toEqual(expected);
    expect(CONTENT.stoke).toEqual(expected);
  });

  it('rejects inverted stoke tier thresholds', () => {
    expect(() =>
      validateContent({
        ...CONTENT,
        stoke: { ...STOKE, clearsShadeCharge: 70, clearsBruteCharge: 34 },
      }),
    ).toThrow();
    expect(() =>
      validateContent({ ...CONTENT, stoke: { ...STOKE, clearsBruteCharge: 101 } }),
    ).toThrow();
  });

  it('carries ten ordered nights with the locked durations and pulse points', () => {
    expect(NIGHTS).toHaveLength(10);
    expect(NIGHTS.map((night) => night.night)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(NIGHTS.map((night) => night.durationMs)).toEqual([
      45000, 50000, 55000, 60000, 70000, 60000, 80000, 60000, 65000, 70000,
    ]);
    expect(NIGHTS.map((night) => night.pulsePoints)).toEqual([0, 4, 5, 6, 8, 9, 11, 12, 14, 16]);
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
    expect(CONTENT.weapons).toEqual(WEAPONS);
    expect(CONTENT.enemies).toEqual(ENEMIES);
    expect(CONTENT.cards).toEqual(CARDS);
    expect(CONTENT.nights).toEqual(NIGHTS);
    expect(CONTENT.run).toEqual(RUN);
    expect(CONTENT.light).toEqual(LIGHT);
    expect(CONTENT.ember).toEqual(EMBER);
    expect(CONTENT.revive).toEqual(REVIVE);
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

  it('rejects a missing spawn list at load time', () => {
    expect(() => loadContent(arenaWith({ spawnPoints: undefined }))).toThrow(
      /Invalid Emberfall content/,
    );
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

  it('rejects a night table that is missing or has an extra night', () => {
    expect(() => validateContent(nightsWith(NIGHTS.slice(0, 9)))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() =>
      validateContent(nightsWith([...NIGHTS, { night: 11, durationMs: 60000, pulsePoints: 20 }])),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a night table out of order', () => {
    const nights = NIGHTS.map((night) => ({ ...night, night: 1 }));

    expect(() => validateContent(nightsWith(nights))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a run whose night count does not match the table', () => {
    expect(() => validateContent({ ...CONTENT, run: { ...RUN, nights: 9 } })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an unknown arena field', () => {
    expect(() => validateContent(arenaWith({ lava: true }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a bundle without the revive section', () => {
    const withoutRevive: Record<string, unknown> = { ...CONTENT };
    delete withoutRevive.revive;

    expect(() => validateContent(withoutRevive)).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a revive range that is not positive', () => {
    expect(() => validateContent({ ...CONTENT, revive: { ...REVIVE, rangePx: -1 } })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a revive channel table missing a party size', () => {
    expect(() =>
      validateContent({
        ...CONTENT,
        revive: { ...REVIVE, channelMsByParty: { two: 1500, three: 1250 } },
      }),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a revive decay above one', () => {
    expect(() =>
      validateContent({ ...CONTENT, revive: { ...REVIVE, releaseDecayPerSecond: 1.5 } }),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an unknown revive field', () => {
    expect(() => validateContent({ ...CONTENT, revive: { ...REVIVE, lava: true } })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('reports the failing path in the error message', () => {
    expect(() => validateContent(weaponWith({ damage: -1 }))).toThrow(/weapons/);
  });
});
