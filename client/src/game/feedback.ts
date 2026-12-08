/**
 * Hit feedback math: the stage shake decays linearly over its duration, and
 * reduced-motion users get no shake at all.
 */
import type { Vec2 } from '@emberfall/shared';

export const ZERO_OFFSET: Vec2 = Object.freeze({ x: 0, y: 0 });

/** A direct hit's final damage plus the crit flag the presentation layer reads. */
export interface HitFeedback {
  readonly damage: number;
  readonly crit: boolean;
}

/**
 * Ember Sight rolls once per direct hit. Burn DoT never calls this, so its
 * damage can never be multiplied by a crit.
 */
export function critFeedback(
  roll: number,
  chance: number,
  baseDamage: number,
  multiplier: number,
): HitFeedback {
  const crit = Number.isFinite(roll) && chance > 0 && roll >= 0 && roll < chance;
  return { damage: crit ? baseDamage * multiplier : baseDamage, crit };
}

export function shakeOffset(
  nowMs: number,
  startedAtMs: number,
  durationMs: number,
  amplitudePx: number,
  reducedMotion: boolean,
): Vec2 {
  if (reducedMotion || durationMs <= 0) {
    return ZERO_OFFSET;
  }

  const elapsedMs = nowMs - startedAtMs;
  if (elapsedMs < 0 || elapsedMs >= durationMs) {
    return ZERO_OFFSET;
  }

  const strength = 1 - elapsedMs / durationMs;
  return {
    x: Math.sin(elapsedMs * 0.9) * amplitudePx * strength,
    y: Math.cos(elapsedMs * 1.3) * amplitudePx * strength,
  };
}
