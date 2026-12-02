import { describe, expect, it } from 'vitest';

import { moveWithCollision, type CollisionArena } from '../../client/src/game/collision.ts';

const RADIUS = 6;

function arena(obstacles: CollisionArena['obstacles']): CollisionArena {
  return { width: 400, height: 400, obstacles };
}

describe('client arena collision', () => {
  it('stops a walk that would end inside a wall', () => {
    const wall = arena([{ x: 100, y: 100, width: 100, height: 100 }]);

    const ended = moveWithCollision({ x: 60, y: 150 }, { x: 120, y: 150 }, RADIUS, wall);

    expect(ended.x).toBeCloseTo(100 - RADIUS);
    expect(ended.y).toBeCloseTo(150);
  });

  it('slides diagonal pressure along a wall instead of stopping dead', () => {
    const wall = arena([{ x: 100, y: 0, width: 200, height: 100 }]);

    const ended = moveWithCollision({ x: 150, y: 120 }, { x: 166, y: 104 }, RADIUS, wall);

    // The horizontal component is kept; the vertical one is pushed clear.
    expect(ended.x).toBeCloseTo(166);
    expect(ended.y).toBeCloseTo(100 + RADIUS);
  });

  it('keeps the avatar inside the arena bounds', () => {
    const empty = arena([]);

    const ended = moveWithCollision({ x: 200, y: 200 }, { x: -50, y: 5000 }, RADIUS, empty);

    expect(ended.x).toBeCloseTo(RADIUS);
    expect(ended.y).toBeCloseTo(400 - RADIUS);
  });
});
