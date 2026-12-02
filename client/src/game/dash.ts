/**
 * Client-owned dash (FR-5): 320 px/s for 160 ms with a 1400 ms cooldown.
 * Direction is the held movement direction, or the aim when no key is held.
 * Collisions apply, so a wall can stop the dash early.
 */
import { DASH_COOLDOWN_MS, DASH_DURATION_MS, DASH_SPEED, type Vec2 } from '@emberfall/shared';

import { moveWithCollision, type CollisionArena } from './collision';
import type { Direction } from './movement';

export interface DashState {
  readonly active: boolean;
  readonly elapsedMs: number;
  readonly lastStartedAtMs: number;
  readonly direction: Direction;
}

export const IDLE_DASH: DashState = Object.freeze({
  active: false,
  elapsedMs: 0,
  lastStartedAtMs: Number.NEGATIVE_INFINITY,
  direction: { x: 0, y: 0 },
});

/** Starts a dash when off cooldown and not already dashing; otherwise no-op. */
export function beginDash(
  state: DashState,
  nowMs: number,
  movement: Direction,
  aimRad: number,
  cooldownMs: number = DASH_COOLDOWN_MS,
): DashState {
  if (state.active || nowMs < state.lastStartedAtMs + cooldownMs) {
    return state;
  }

  const held = movement.x !== 0 || movement.y !== 0;
  return {
    active: true,
    elapsedMs: 0,
    lastStartedAtMs: nowMs,
    direction: held ? movement : { x: Math.cos(aimRad), y: Math.sin(aimRad) },
  };
}

export interface DashStep {
  readonly state: DashState;
  readonly position: Vec2;
}

/**
 * Advances an active dash, resolving obstacles. When the wall leaves no forward
 * progress the dash ends at the previous position instead of jittering.
 */
export function stepDash(
  state: DashState,
  from: Vec2,
  dtMs: number,
  radius: number,
  arena: CollisionArena,
): DashStep {
  if (!state.active) {
    return { state, position: from };
  }

  const stepMs = Math.min(Math.max(dtMs, 0), 50);
  const elapsedMs = Math.min(state.elapsedMs + stepMs, DASH_DURATION_MS);
  const distancePx = (DASH_SPEED * (elapsedMs - state.elapsedMs)) / 1000;
  const to = {
    x: from.x + state.direction.x * distancePx,
    y: from.y + state.direction.y * distancePx,
  };
  const resolved = moveWithCollision(from, to, radius, arena);
  const progress =
    (resolved.x - from.x) * state.direction.x + (resolved.y - from.y) * state.direction.y;
  const blocked = distancePx > 0 && progress <= 0;
  const position = blocked ? from : resolved;
  const done = blocked || elapsedMs >= DASH_DURATION_MS;

  return {
    state: {
      active: !done,
      elapsedMs: done ? 0 : elapsedMs,
      lastStartedAtMs: state.lastStartedAtMs,
      direction: state.direction,
    },
    position,
  };
}

/** Milliseconds until the next dash is allowed; 0 means ready. */
export function dashCooldownRemainingMs(
  state: DashState,
  nowMs: number,
  cooldownMs: number = DASH_COOLDOWN_MS,
): number {
  const readyAt = state.lastStartedAtMs + cooldownMs;
  return Math.max(0, readyAt - nowMs);
}
