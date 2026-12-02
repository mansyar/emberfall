import type { EmberSettings, LightSettings, RunSettings } from './schemas.ts';

/** Run-wide tuning: how long a run is and how dawn heals. */
export const RUN: RunSettings = {
  nights: 10,
  dawnDurationMs: 20000,
  dawnFireHeal: 15,
  reviveHpPercent: 0.5,
};

/** Fire-light tuning: 160 px on night one, 5 px tighter each night. */
export const LIGHT: LightSettings = {
  baseRadiusPx: 160,
  shrinkPerNightPx: 5,
  regenPerSecond: 2,
  regenDelayMs: 3000,
  fireRateBonusPct: 0.1,
};

/** Ember drops, pickup, and deposit tuning. */
export const EMBER: EmberSettings = {
  pityKills: 5,
  pityKillsLowFire: 3,
  lowFirePercent: 0.5,
  swarmlingKillWeight: 0.5,
  pickupRadiusPx: 24,
  depositRadiusPx: 40,
  healPerEmber: 5,
  carryCap: 3,
};
