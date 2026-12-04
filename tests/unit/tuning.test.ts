import { describe, expect, it } from 'vitest';

import { REVIVE, SIM, STOKE } from '@emberfall/content';

import {
  CARRIED_POINTS_CAP,
  CINDER_FUSE_MS,
  CINDER_FUSE_RANGE_PX,
  ENEMY_HP_PER_NIGHT,
  ENEMY_HP_PER_PLAYER,
  FIELD_INTERVAL_MS,
  FIRE_DAMAGE_RANGE_PX,
  MAX_CONTACT_EVENTS,
  NIGHT_ONE_SWARMLINGS,
  NIGHT_PULSE_MS,
  PROJECTILE_LIFETIME_MS,
  PULSE_POINTS_PER_PLAYER,
  SPAWN_MIN_PLAYER_DISTANCE_PX,
} from '../../server/src/sim/world.ts';

describe('content-owned sim tuning (F6)', () => {
  it('keeps the sim aliases equal to the content block', () => {
    expect(FIELD_INTERVAL_MS).toBe(SIM.fieldIntervalMs);
    expect(NIGHT_PULSE_MS).toBe(SIM.nightPulseMs);
    expect(CARRIED_POINTS_CAP).toBe(SIM.carriedPointsCap);
    expect(SPAWN_MIN_PLAYER_DISTANCE_PX).toBe(SIM.spawnMinPlayerDistancePx);
    expect(FIRE_DAMAGE_RANGE_PX).toBe(SIM.fireDamageRangePx);
    expect(CINDER_FUSE_RANGE_PX).toBe(SIM.cinderFuseRangePx);
    expect(CINDER_FUSE_MS).toBe(SIM.cinderFuseMs);
    expect(PROJECTILE_LIFETIME_MS).toBe(SIM.projectileLifetimeMs);
    expect(MAX_CONTACT_EVENTS).toBe(SIM.maxContactEvents);
    expect(ENEMY_HP_PER_NIGHT).toBe(SIM.enemyHpPerNight);
    expect(ENEMY_HP_PER_PLAYER).toBe(SIM.enemyHpPerPlayer);
    expect(PULSE_POINTS_PER_PLAYER).toBe(SIM.pulsePointsPerPlayer);
    expect(NIGHT_ONE_SWARMLINGS).toBe(SIM.nightOneSwarmlings);
  });

  it('preserves the shipped values', () => {
    expect(SIM).toEqual({
      fieldIntervalMs: 200,
      nightPulseMs: 5000,
      carriedPointsCap: 20,
      spawnMinPlayerDistancePx: 220,
      fireDamageRangePx: 24,
      cinderFuseRangePx: 20,
      cinderFuseMs: 1200,
      projectileLifetimeMs: 3000,
      maxContactEvents: 64,
      enemyHpPerNight: 0.185,
      enemyHpPerPlayer: 0.5,
      pulsePointsPerPlayer: 0.25,
      nightOneSwarmlings: 5,
    });
  });
});

describe('revive tuning', () => {
  it('preserves the shipped revive values', () => {
    expect(REVIVE).toEqual({
      bleedoutMs: 20000,
      lightDrainFactor: 0.5,
      rangePx: 24,
      rangeTolerancePx: 8,
      channelMsByParty: { two: 1500, three: 1250, four: 1000 },
      releaseDecayPerSecond: 0.75,
      lastEmberDamagePct: 0.25,
      lastEmberSpeedPct: 0.5,
      wispSpeedPct: 0.4,
      wispLightRadiusPx: 20,
      pingCooldownMs: 2000,
      pingTtlMs: 3000,
    });
  });
});

describe('stoke tuning', () => {
  it('preserves the shipped stoke values', () => {
    expect(STOKE).toEqual({
      maxCharge: 100,
      chargeMs: 3000,
      rangePx: 40,
      rangeTolerancePx: 8,
      clearsShadeCharge: 34,
      clearsBruteCharge: 67,
      emberHealPerCleared: 5,
    });
  });

  it('reaches the 100-point cap after 3,000 ms of charging', () => {
    expect((STOKE.maxCharge / STOKE.chargeMs) * 1000).toBeCloseTo(100 / 3, 6);
    expect(STOKE.clearsShadeCharge).toBeLessThan(STOKE.clearsBruteCharge);
    expect(STOKE.clearsBruteCharge).toBeLessThan(STOKE.maxCharge);
    expect(STOKE.emberHealPerCleared).toBe(5);
  });
});
