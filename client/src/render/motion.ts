/**
 * The locked motion language (GDD §18, FR-6): a 7 Hz two-frame step, a 1 px idle
 * bob, a movement lean, and a down-beat dust cue. Pure math with no Pixi import
 * so the timing can be unit-tested and the game loop only applies the pose.
 */

export const MOTION = Object.freeze({
  stepHz: 7,
  stepPeriodMs: 1000 / 7,
  idleBobPeriodMs: 1200,
  bobAmplitudePx: 1,
  leanMaxRad: (4 * Math.PI) / 180,
  movingSpeedThresholdPxPerSec: 20,
  dustSpeedThresholdPxPerSec: 60,
});

export interface MotionPose {
  stepFrame: 0 | 1;
  bobPx: number;
  leanRad: number;
  moving: boolean;
  dust: boolean;
}

export interface MotionState {
  readonly offsetMs: number;
  lastStepFrame: number;
  lastUpdatedAtMs: number;
  readonly pose: MotionPose;
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Stable phase offset for one actor id, in `[0, stepPeriodMs)`. Remote players
 * share one clock but offsets keep them from marching in lockstep.
 */
export function motionOffsetForId(id: string): number {
  return fnv1a(id) % MOTION.stepPeriodMs;
}

export function createMotionState(offsetMs = 0): MotionState {
  return {
    offsetMs: Number.isFinite(offsetMs) ? offsetMs : 0,
    lastStepFrame: -1,
    lastUpdatedAtMs: 0,
    pose: { stepFrame: 0, bobPx: 0, leanRad: 0, moving: false, dust: false },
  };
}

/**
 * Advance one actor's pose. Mutates `state` and returns its stable pose object;
 * no allocation happens per call. Non-finite time reuses the previous time and
 * non-finite velocity is treated as zero.
 */
export function stepMotion(
  state: MotionState,
  nowMs: number,
  vx: number,
  vy: number,
  reducedMotion: boolean,
): MotionPose {
  const timeMs = Number.isFinite(nowMs)
    ? nowMs
    : Number.isFinite(state.lastUpdatedAtMs)
      ? state.lastUpdatedAtMs
      : 0;
  state.lastUpdatedAtMs = timeMs;

  const velocityX = Number.isFinite(vx) ? vx : 0;
  const velocityY = Number.isFinite(vy) ? vy : 0;
  const speed = Math.hypot(velocityX, velocityY);
  const moving = speed > MOTION.movingSpeedThresholdPxPerSec;

  const clockMs = timeMs + state.offsetMs;
  const stepIndex = Math.floor(clockMs / MOTION.stepPeriodMs);
  const rawFrame = ((stepIndex % 2) + 2) % 2;
  const stepFrame: 0 | 1 = reducedMotion || !moving ? 0 : rawFrame === 1 ? 1 : 0;

  const previousFrame = state.lastStepFrame;
  state.lastStepFrame = stepFrame;

  const pose = state.pose;
  pose.stepFrame = stepFrame;
  pose.moving = moving;

  if (reducedMotion) {
    pose.bobPx = 0;
    pose.leanRad = 0;
    pose.dust = false;
    return pose;
  }

  pose.bobPx = moving
    ? 0
    : Math.sin((2 * Math.PI * clockMs) / MOTION.idleBobPeriodMs) * MOTION.bobAmplitudePx;

  const leanRatio = Math.min(Math.max(velocityX / 150, -1), 1);
  pose.leanRad = moving ? leanRatio * MOTION.leanMaxRad : 0;

  pose.dust =
    moving &&
    speed > MOTION.dustSpeedThresholdPxPerSec &&
    previousFrame >= 0 &&
    stepFrame !== previousFrame;

  return pose;
}
