import { describe, expect, it } from 'vitest';

import { createRng, seedFromString } from '@emberfall/shared';

function sequence(seed: number, count = 100): number[] {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng());
}

describe('createRng', () => {
  it('produces the same 100-value sequence for the same seed', () => {
    expect(sequence(7)).toEqual(sequence(7));
  });

  it('produces a different sequence for a different seed', () => {
    expect(sequence(7)).not.toEqual(sequence(8));
  });

  it('returns finite values in [0, 1)', () => {
    for (const value of sequence(123)) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('treats negative seeds as their uint32 bit pattern', () => {
    expect(sequence(-1)).toEqual(sequence(0xffffffff));
  });
});

describe('seedFromString', () => {
  it('is stable across calls', () => {
    expect(seedFromString('ABCD')).toBe(seedFromString('ABCD'));
  });

  it('separates different room codes', () => {
    expect(seedFromString('ABCD')).not.toBe(seedFromString('ABCE'));
  });

  it('returns a uint32', () => {
    const seed = seedFromString('ABCD');

    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(0xffffffff);
  });
});
