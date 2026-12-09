/**
 * Client-side read of snapshot hazards for movement feel (FR-8/FR-9).
 *
 * The server stays authoritative for hazard damage and the ice itself; this
 * module only decides how the local avatar *feels* while standing on an open
 * thin-ice patch (slippery momentum) or carrying the debris slow. Rendered
 * telegraphs live in `render/hazards.ts`.
 */
import { clamp, type SnapshotHazard } from '@emberfall/shared';

import { MAX_STEP_MS } from './constants';
import {
  clampToPlayfield,
  directionFromInput,
  stepMovement,
  type MovementInput,
  type MovementState,
} from './movement';

/** Total debris telegraph duration in ms, mirroring the server cycle. */
export const DEBRIS_TELEGRAPH_MS = 1500;

/** Total thin-ice crack duration in ms, mirroring the server cycle. */
export const THIN_ICE_CRACK_MS = 1500;

/** Total thin-ice open duration in ms, mirroring the server cycle. */
export const THIN_ICE_OPEN_MS = 3000;

/** Debris-slow movement factor while the snapshot `slowed` flag is set (0.5×). */
export const DEBRIS_SLOW_FACTOR = 0.5;

/** Ice responsiveness: velocity blends toward the desired velocity over this. */
const SLIP_TIME_CONSTANT_MS = 220;

function isFinitePosition(position: { x: number; y: number }): boolean {
  return Number.isFinite(position.x) && Number.isFinite(position.y);
}

/**
 * True while the position is inside an **open** thin-ice patch (centre
 * distance < radius). Crack-phase patches and debris telegraphs never make
 * the avatar slippery.
 */
export function isOnOpenThinIce(
  position: { x: number; y: number },
  hazards: readonly SnapshotHazard[],
): boolean {
  if (!isFinitePosition(position)) {
    return false;
  }
  return hazards.some(
    (hazard) =>
      hazard.kind === 'thinIce' &&
      hazard.phase === 'open' &&
      Number.isFinite(hazard.xPx) &&
      Number.isFinite(hazard.yPx) &&
      Number.isFinite(hazard.radiusPx) &&
      hazard.radiusPx > 0 &&
      Math.hypot(position.x - hazard.xPx, position.y - hazard.yPx) < hazard.radiusPx,
  );
}

/**
 * One movement step with hazard feel applied. Outside an open patch (and
 * during crack/telegraph) this is exactly `stepMovement`, except that the
 * debris slow scales the speed by {@link DEBRIS_SLOW_FACTOR}. On open ice
 * the velocity blends toward the desired velocity with inertia instead of
 * snapping to it, so momentum carries the avatar in the attempted direction
 * and stopping takes distance.
 */
export function stepHazardMovement(
  state: MovementState,
  input: MovementInput,
  dtMs: number,
  speedPxPerSec: number,
  hazards: readonly SnapshotHazard[],
  slowed: boolean,
): MovementState {
  const effectiveSpeedPxPerSec = slowed ? speedPxPerSec * DEBRIS_SLOW_FACTOR : speedPxPerSec;
  if (!isOnOpenThinIce(state, hazards)) {
    return stepMovement(state, input, dtMs, effectiveSpeedPxPerSec);
  }

  const durationMs = clamp(dtMs, 0, MAX_STEP_MS);
  const direction = directionFromInput(input);
  const desiredVx = direction.x * effectiveSpeedPxPerSec;
  const desiredVy = direction.y * effectiveSpeedPxPerSec;
  const response = 1 - Math.exp(-durationMs / SLIP_TIME_CONSTANT_MS);
  const vx = state.vx + (desiredVx - state.vx) * response;
  const vy = state.vy + (desiredVy - state.vy) * response;
  const next = clampToPlayfield(
    state.x + (vx * durationMs) / 1000,
    state.y + (vy * durationMs) / 1000,
  );

  return { x: next.x, y: next.y, vx, vy };
}
