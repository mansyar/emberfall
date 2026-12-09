import {
  DEFAULT_DIFFICULTY_PRESET,
  isDifficultyPreset,
  type DifficultyPreset,
} from '@emberfall/shared';

import type {
  EmberSettings,
  LightSettings,
  ReviveSettings,
  RunSettings,
  StokeSettings,
} from './schemas.ts';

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

/** Simulation tuning (NFR-7): pure numbers the server reads, never formulas. */
export interface SimSettings {
  /** How often every target's flow field is rebuilt. */
  readonly fieldIntervalMs: number;
  /** Pressure pulses spend the night's threat points on this cadence. */
  readonly nightPulseMs: number;
  /** A night's pulse points carry at most this many into the next pulse. */
  readonly carriedPointsCap: number;
  /** A fresh spawn never appears closer than this to a living player. */
  readonly spawnMinPlayerDistancePx: number;
  /** An enemy this close to the fire gnaws it. */
  readonly fireDamageRangePx: number;
  /** A Cinder this close to the fire lights its fuse. */
  readonly cinderFuseRangePx: number;
  /** How long a lit Cinder waits before detonating. */
  readonly cinderFuseMs: number;
  /** A Spitter glob expires after this long in flight. */
  readonly projectileLifetimeMs: number;
  /** Contact hitboxes a single tick may carry. */
  readonly maxContactEvents: number;
  /** Enemy HP gains this fraction of its base per night beyond the first. */
  readonly enemyHpPerNight: number;
  /** Enemy HP gains this fraction per player beyond the first. */
  readonly enemyHpPerPlayer: number;
  /** Pulse points gain this fraction per player beyond the first. */
  readonly pulsePointsPerPlayer: number;
  /** Night one's scripted opening: a Shade plus this many Swarmlings. */
  readonly nightOneSwarmlings: number;
}

export const SIM: SimSettings = {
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

/** Dawn-flare stoke tuning: three seconds of channeling fills the 100-point cap. */
export const STOKE: StokeSettings = {
  maxCharge: 100,
  chargeMs: 3000,
  rangePx: 40,
  rangeTolerancePx: 8,
  clearsShadeCharge: 34,
  clearsBruteCharge: 67,
  emberHealPerCleared: 5,
};

/** Down, bleedout, revive, and Help-ping tuning. */
export const REVIVE: ReviveSettings = {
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
};

/** One difficulty preset's tuning row (GDD §14.3). Boss HP is never preset-scaled. */
export interface PresetSettings {
  /** Fire HP at run start and the cap dawn/ember healing runs to. */
  readonly fireHp: number;
  /** Light radius lost per night, in pixels. */
  readonly lightShrinkPerNightPx: number;
  /** Revive channel rate multiplier; Ember channels 20% faster. */
  readonly reviveRateMultiplier: number;
  /** Non-boss enemy HP and spawn-count scaling multiplier. */
  readonly scalingMultiplier: number;
}

/**
 * The preset table (GDD §14.3). Blaze is the pre-track tuning exactly: the
 * campsite fire's 100 HP, `LIGHT`'s 5 px shrink, baseline revive, and ×1.0
 * scaling. Spawn-count scaling applies to each pulse's fresh points; points
 * carried over were already scaled when earned.
 */
export const PRESETS: Readonly<Record<DifficultyPreset, PresetSettings>> = {
  ember: {
    fireHp: 150,
    lightShrinkPerNightPx: 3,
    reviveRateMultiplier: 1.2,
    scalingMultiplier: 0.85,
  },
  blaze: {
    fireHp: 100,
    lightShrinkPerNightPx: 5,
    reviveRateMultiplier: 1,
    scalingMultiplier: 1,
  },
  inferno: {
    fireHp: 75,
    lightShrinkPerNightPx: 8,
    reviveRateMultiplier: 1,
    scalingMultiplier: 1.2,
  },
};

/** The preset a create with no preset (or an absent locked preset) resolves to. */
export const DEFAULT_PRESET: DifficultyPreset = DEFAULT_DIFFICULTY_PRESET;

/** Tuning for a preset, defaulting an absent value to Blaze and rejecting unknowns. */
export function presetSettings(preset: DifficultyPreset | undefined): PresetSettings {
  const resolved = preset ?? DEFAULT_PRESET;
  if (!isDifficultyPreset(resolved)) {
    throw new Error(
      `Unknown difficulty preset ${String(resolved)}; expected ember, blaze, or inferno`,
    );
  }
  return PRESETS[resolved];
}
