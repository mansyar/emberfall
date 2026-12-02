import { describe, expect, it } from 'vitest';

import { createRng, deriveSeed, pickIndex, shuffle } from '@emberfall/shared';

function roll(seed: number, count: number): readonly number[] {
  const random = createRng(seed);
  return Array.from({ length: count }, () => random());
}

describe('deriveSeed', () => {
  it('is stable for the same seed and parts', () => {
    expect(deriveSeed(1234, 'K7QP', 3, 'offer')).toBe(deriveSeed(1234, 'K7QP', 3, 'offer'));
  });

  it('separates nearby inputs', () => {
    expect(deriveSeed(1234, 'K7QP', 3, 'offer')).not.toBe(deriveSeed(1234, 'K7QP', 4, 'offer'));
    expect(deriveSeed(1234, 'K7QP', 3, 'offer')).not.toBe(deriveSeed(1235, 'K7QP', 3, 'offer'));
  });

  it('keeps part order significant', () => {
    expect(deriveSeed(1, 'a', 'b')).not.toBe(deriveSeed(1, 'b', 'a'));
  });

  it('stays an unsigned 32-bit integer', () => {
    const seed = deriveSeed(0xffffffff, 'night', 10, 'dawn');

    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(0xffffffff);
  });

  it('drives an identical sequence from the same room seed', () => {
    const first = roll(deriveSeed(99, 'ROOM', 'offers'), 8);
    const second = roll(deriveSeed(99, 'ROOM', 'offers'), 8);
    const other = roll(deriveSeed(99, 'ROOM', 'spawns'), 8);

    expect(first).toEqual(second);
    expect(first).not.toEqual(other);
  });
});

describe('pickIndex', () => {
  it('returns -1 for an empty collection', () => {
    expect(pickIndex(() => 0.5, 0)).toBe(-1);
    expect(pickIndex(() => 0.5, -3)).toBe(-1);
  });

  it('maps the random range onto the index range', () => {
    expect(pickIndex(() => 0, 3)).toBe(0);
    expect(pickIndex(() => 0.999999, 3)).toBe(2);
    expect(pickIndex(() => 1, 3)).toBe(2);
  });
});

describe('shuffle', () => {
  const items = ['a', 'b', 'c', 'd', 'e'] as const;

  it('returns a permutation without mutating the input', () => {
    const shuffled = shuffle(items, createRng(7));

    expect([...shuffled].sort()).toEqual([...items].sort());
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('is deterministic for the same seed', () => {
    expect(shuffle(items, createRng(42))).toEqual(shuffle(items, createRng(42)));
  });

  it('handles empty and single-item collections', () => {
    expect(shuffle([], createRng(1))).toEqual([]);
    expect(shuffle(['only'], createRng(1))).toEqual(['only']);
  });
});
