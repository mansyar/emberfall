/**
 * Hit feedback math: the stage shake decays linearly over its duration, and
 * reduced-motion users get no shake at all.
 */
import type { Vec2 } from '@emberfall/shared';

export const ZERO_OFFSET: Vec2 = Object.freeze({ x: 0, y: 0 });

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
