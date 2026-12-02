import { describe, expect, it } from 'vitest';

import { shakeOffset } from '../../client/src/game/feedback.ts';

describe('client hit feedback', () => {
  it('is strongest at the start and decays to nothing', () => {
    const start = shakeOffset(1000, 1000, 120, 2, false);
    const half = shakeOffset(1060, 1000, 120, 2, false);
    const end = shakeOffset(1120, 1000, 120, 2, false);

    expect(start).toEqual({ x: 0, y: 2 });
    expect(Math.abs(half.y)).toBeLessThanOrEqual(1);
    expect(end).toEqual({ x: 0, y: 0 });
  });

  it('honours prefers-reduced-motion', () => {
    expect(shakeOffset(1060, 1000, 120, 2, true)).toEqual({ x: 0, y: 0 });
  });

  it('stays still before the shake starts and after it ends', () => {
    expect(shakeOffset(900, 1000, 120, 2, false)).toEqual({ x: 0, y: 0 });
    expect(shakeOffset(2000, 1000, 120, 2, false)).toEqual({ x: 0, y: 0 });
  });
});
