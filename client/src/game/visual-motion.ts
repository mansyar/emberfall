/**
 * Rendered-velocity smoothing for avatars and enemies. Pure with respect to
 * simulation state: it consumes snapshot positions and produces motion states
 * for the presentation clock, so it can be unit-tested without a Pixi app.
 */
import {
  createMotionState,
  motionOffsetForId,
  stepMotion,
  type MotionPose,
} from '../render/motion';

import type { LocalMotionTracker, VisualMotion } from './visuals-types';

/** New tracker seeded at a snapshot position; no velocity until the next frame. */
export function createVisualMotion(id: string, x: number, y: number, nowMs: number): VisualMotion {
  return {
    state: createMotionState(motionOffsetForId(id)),
    lastX: x,
    lastY: y,
    lastAtMs: nowMs,
    vx: 0,
    vy: 0,
  };
}

/** 0.25 smoothed velocity; a >80 px jump is a teleport, not movement. */
export function smoothVisualMotion(
  motion: VisualMotion,
  x: number,
  y: number,
  nowMs: number,
): void {
  const dtMs = nowMs - motion.lastAtMs;
  const dx = x - motion.lastX;
  const dy = y - motion.lastY;
  if (dtMs <= 0 || dtMs > 500 || Math.hypot(dx, dy) > 80) {
    motion.vx = 0;
    motion.vy = 0;
  } else {
    const rawVx = (dx / dtMs) * 1000;
    const rawVy = (dy / dtMs) * 1000;
    motion.vx += (rawVx - motion.vx) * 0.25;
    motion.vy += (rawVy - motion.vy) * 0.25;
  }
  motion.lastX = x;
  motion.lastY = y;
  motion.lastAtMs = nowMs;
}

/** Advances a smoothed actor for this frame. */
export function stepVisualMotion(
  motion: VisualMotion,
  nowMs: number,
  reducedMotion: boolean,
): MotionPose {
  return stepMotion(motion.state, nowMs, motion.vx, motion.vy, reducedMotion);
}

/** Local velocity comes from the actual rendered movement delta, not smoothing. */
export function createLocalMotionTracker(id: string): LocalMotionTracker {
  return {
    state: createMotionState(motionOffsetForId(id)),
    lastX: 0,
    lastY: 0,
    lastAtMs: 0,
  };
}

export function stepLocalMotion(
  tracker: LocalMotionTracker,
  nowMs: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  reducedMotion: boolean,
): MotionPose {
  const dtMs = tracker.lastAtMs === 0 ? 0 : nowMs - tracker.lastAtMs;
  let velocityX = vx;
  let velocityY = vy;
  if (dtMs > 0 && dtMs <= 500) {
    velocityX = ((x - tracker.lastX) / dtMs) * 1000;
    velocityY = ((y - tracker.lastY) / dtMs) * 1000;
  }
  const result = stepMotion(tracker.state, nowMs, velocityX, velocityY, reducedMotion);
  tracker.lastX = x;
  tracker.lastY = y;
  tracker.lastAtMs = nowMs;
  return result;
}
