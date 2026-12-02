/**
 * Movement math for the client-owned avatar (GDD §16: each client owns its own
 * avatar). Pure: no DOM, no Pixi, no clock. The caller passes the frame time.
 */
import {
  EDGE_INSET_PX,
  MAX_STEP_MS,
  MOVE_SPEED_PX_PER_SEC,
  PLAYFIELD_HEIGHT_PX,
  PLAYFIELD_WIDTH_PX,
} from './constants';

export interface MovementInput {
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

export interface MovementState {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
}

export interface Direction {
  readonly x: number;
  readonly y: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Turns held keys into a unit direction; diagonals are normalized. */
export function directionFromInput(input: MovementInput): Direction {
  const x = Number(input.right) - Number(input.left);
  const y = Number(input.down) - Number(input.up);
  if (x === 0 && y === 0) {
    return { x: 0, y: 0 };
  }

  const length = Math.hypot(x, y);
  return { x: x / length, y: y / length };
}

/** Keeps a point inside the arena by the player inset. */
export function clampToPlayfield(x: number, y: number): { x: number; y: number } {
  return {
    x: clamp(x, EDGE_INSET_PX, PLAYFIELD_WIDTH_PX - EDGE_INSET_PX),
    y: clamp(y, EDGE_INSET_PX, PLAYFIELD_HEIGHT_PX - EDGE_INSET_PX),
  };
}

/**
 * Advances one avatar by `dtMs`. A long or negative frame is clamped so the
 * position can never jump across the arena or move backwards.
 */
export function stepMovement(
  state: MovementState,
  input: MovementInput,
  dtMs: number,
  speedPxPerSec: number = MOVE_SPEED_PX_PER_SEC,
): MovementState {
  const durationMs = clamp(dtMs, 0, MAX_STEP_MS);
  const direction = directionFromInput(input);
  const vx = direction.x * speedPxPerSec;
  const vy = direction.y * speedPxPerSec;
  const next = clampToPlayfield(
    state.x + (vx * durationMs) / 1000,
    state.y + (vy * durationMs) / 1000,
  );

  return { x: next.x, y: next.y, vx, vy };
}
