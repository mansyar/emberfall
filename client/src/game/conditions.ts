/**
 * What the light does to this frame's numbers (FR-9). Pure: the game passes the
 * snapshot radius and the local loadout stats in, and applies the result.
 *
 * `stats` carries the active weapon's damage and cadence, so the same light
 * modifiers apply to every weapon: inside the fire's circle it fires 10%
 * faster; outside it, Night Eyes trades damage and speed. Regeneration only
 * ticks inside, after a quiet pause.
 */
import { LIGHT } from '@emberfall/content';
import type { PlayerStats } from '@emberfall/shared';

export interface ResolvedConditions {
  readonly damage: number;
  readonly fireRatePerSecond: number;
  readonly moveSpeed: number;
  readonly lightRadiusPx: number;
  readonly dashCooldownMs: number;
}

export function resolveConditions(
  stats: PlayerStats,
  insideLight: boolean,
  lightRadiusPx: number,
): ResolvedConditions {
  return {
    damage: insideLight ? stats.damage : stats.damage * stats.outsideLightDamageMultiplier,
    fireRatePerSecond: insideLight
      ? stats.fireRatePerSecond * (1 + LIGHT.fireRateBonusPct)
      : stats.fireRatePerSecond,
    moveSpeed: insideLight ? stats.moveSpeed : stats.moveSpeed * stats.outsideLightSpeedMultiplier,
    lightRadiusPx,
    dashCooldownMs: stats.dashCooldownMs,
  };
}

/**
 * HP per second at this instant: zero outside the light, and zero for
 * `LIGHT.regenDelayMs` after the last contact. Downed and ended are the
 * caller's gates because they are room state, not light state.
 */
export function regenRatePerSecond(
  stats: PlayerStats,
  insideLight: boolean,
  nowMs: number,
  lastDamageAtMs: number,
): number {
  if (!insideLight) {
    return 0;
  }
  if (nowMs - lastDamageAtMs < LIGHT.regenDelayMs) {
    return 0;
  }
  return LIGHT.regenPerSecond + stats.regenInsidePerSecond;
}
