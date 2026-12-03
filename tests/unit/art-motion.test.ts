import { describe, expect, it } from 'vitest';

import {
  createMotionState,
  MOTION,
  motionOffsetForId,
  stepMotion,
} from '../../client/src/render/motion.ts';

const PERIOD = MOTION.stepPeriodMs;

describe('art motion language (C)', () => {
  it('alternates the 7 Hz step frame exactly on period boundaries', () => {
    const state = createMotionState(0);

    expect(stepMotion(state, 0, 100, 0, false).stepFrame).toBe(0);
    expect(stepMotion(state, PERIOD, 100, 0, false).stepFrame).toBe(1);
    expect(stepMotion(state, PERIOD * 2, 100, 0, false).stepFrame).toBe(0);
    expect(stepMotion(state, PERIOD * 3, 100, 0, false).stepFrame).toBe(1);
    expect(MOTION.stepHz).toBe(7);
  });

  it('applies a phase offset so a state can start on either frame', () => {
    const plain = createMotionState(0);
    const shifted = createMotionState(PERIOD);

    expect(stepMotion(plain, 0, 100, 0, false).stepFrame).toBe(0);
    expect(stepMotion(shifted, 0, 100, 0, false).stepFrame).toBe(1);
  });

  it('returns a stable pose object instead of allocating per call', () => {
    const state = createMotionState(0);
    const first = stepMotion(state, 0, 0, 0, false);

    expect(stepMotion(state, 10, 0, 0, false)).toBe(first);
  });

  it('bobs one pixel at idle quarter periods and zero at rest points', () => {
    const state = createMotionState(0);

    expect(stepMotion(state, 0, 0, 0, false).bobPx).toBeCloseTo(0);
    expect(stepMotion(state, MOTION.idleBobPeriodMs / 4, 0, 0, false).bobPx).toBeCloseTo(1);
    expect(stepMotion(state, MOTION.idleBobPeriodMs / 2, 0, 0, false).bobPx).toBeCloseTo(0);
    expect(stepMotion(state, (MOTION.idleBobPeriodMs * 3) / 4, 0, 0, false).bobPx).toBeCloseTo(-1);
  });

  it('has no idle bob while moving', () => {
    const state = createMotionState(0);
    const pose = stepMotion(state, MOTION.idleBobPeriodMs / 4, 100, 0, false);

    expect(pose.moving).toBe(true);
    expect(pose.bobPx).toBe(0);
  });

  it('leans with horizontal speed and clamps at 150 px/s', () => {
    const state = createMotionState(0);

    const right = stepMotion(state, 0, 150, 0, false).leanRad;
    const fast = stepMotion(state, 0, 300, 0, false).leanRad;
    const left = stepMotion(state, 0, -150, 0, false).leanRad;
    const rest = stepMotion(state, 0, 0, 0, false).leanRad;

    expect(right).toBeCloseTo(MOTION.leanMaxRad);
    expect(fast).toBeCloseTo(MOTION.leanMaxRad);
    expect(left).toBeCloseTo(-MOTION.leanMaxRad);
    expect(rest).toBe(0);
  });

  it('does not lean when the speed is only vertical', () => {
    const state = createMotionState(0);
    const pose = stepMotion(state, 0, 0, 150, false);

    expect(pose.moving).toBe(true);
    expect(pose.leanRad).toBe(0);
  });

  it('emits dust exactly once on a step transition above 60 px/s', () => {
    const state = createMotionState(0);

    expect(stepMotion(state, 0, 100, 0, false).dust).toBe(false);
    expect(stepMotion(state, PERIOD, 100, 0, false).dust).toBe(true);
    expect(stepMotion(state, PERIOD + 1, 100, 0, false).dust).toBe(false);
    expect(stepMotion(state, PERIOD * 2, 100, 0, false).dust).toBe(true);
    expect(stepMotion(state, PERIOD * 2 + 1, 100, 0, false).dust).toBe(false);
  });

  it('never emits dust below the 60 px/s threshold', () => {
    const state = createMotionState(0);

    expect(stepMotion(state, 0, 59, 0, false).dust).toBe(false);
    expect(stepMotion(state, PERIOD, 59, 0, false).dust).toBe(false);
    expect(stepMotion(state, PERIOD * 2, 59, 0, false).dust).toBe(false);
  });

  it('never emits dust while idle', () => {
    const state = createMotionState(0);

    expect(stepMotion(state, 0, 0, 0, false).dust).toBe(false);
    expect(stepMotion(state, PERIOD, 0, 0, false).dust).toBe(false);
  });

  it('removes every motion cue under reduced motion, including dust', () => {
    const state = createMotionState(0);
    const pose = stepMotion(state, PERIOD, 150, 0, true);

    expect(pose.moving).toBe(true);
    expect(pose.stepFrame).toBe(0);
    expect(pose.bobPx).toBe(0);
    expect(pose.leanRad).toBe(0);
    expect(pose.dust).toBe(false);
  });

  it('treats non-finite inputs as zero velocity and the previous time', () => {
    const state = createMotionState(0);
    const reference = stepMotion(state, 250, 0, 0, false).bobPx;
    const pose = stepMotion(state, Number.NaN, Number.NaN, Number.POSITIVE_INFINITY, false);

    expect(pose.moving).toBe(false);
    expect(pose.leanRad).toBe(0);
    expect(pose.bobPx).toBe(reference);
    expect(Number.isFinite(pose.bobPx)).toBe(true);
  });

  it('gives a stable in-range phase offset per id', () => {
    const first = motionOffsetForId('player-alpha');
    const second = motionOffsetForId('player-alpha');
    const third = motionOffsetForId('player-beta');

    expect(first).toBe(second);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(PERIOD);
    expect(third).toBeGreaterThanOrEqual(0);
    expect(third).toBeLessThan(PERIOD);
  });

  it('spreads ids across more than one phase', () => {
    const offsets = new Set(
      ['alpha', 'bravo', 'charlie', 'delta', 'echo'].map((id) => motionOffsetForId(id)),
    );

    expect(offsets.size).toBeGreaterThan(1);
  });
});
