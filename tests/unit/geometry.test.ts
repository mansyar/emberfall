import { describe, expect, it } from 'vitest';

import {
  DASH_COOLDOWN_MS,
  DASH_DISTANCE_PX,
  DASH_DURATION_MS,
  DASH_SPEED,
  canDash,
  clampCircleToArena,
  circleIntersectsRect,
  dashEndsAt,
  dashVelocity,
  resolveCircleObstacles,
  resolveCircleRect,
  segmentIntersectsRect,
  type Rect,
} from '@emberfall/shared';

const square: Rect = { x: 0, y: 0, width: 100, height: 100 };

describe('clampCircleToArena', () => {
  it('leaves a circle inside the arena untouched', () => {
    expect(clampCircleToArena({ x: 50, y: 60 }, 10, 200, 200)).toEqual({ x: 50, y: 60 });
  });

  it('clamps a circle against the top-left corner', () => {
    expect(clampCircleToArena({ x: -20, y: 5 }, 10, 200, 200)).toEqual({ x: 10, y: 10 });
  });

  it('clamps a circle against the bottom-right corner', () => {
    expect(clampCircleToArena({ x: 500, y: 500 }, 10, 200, 200)).toEqual({ x: 190, y: 190 });
  });

  it('centres a circle wider than the arena', () => {
    expect(clampCircleToArena({ x: 1, y: 1 }, 20, 10, 10)).toEqual({ x: 5, y: 5 });
  });
});

describe('circleIntersectsRect', () => {
  it('detects a circle overlapping a rectangle', () => {
    expect(circleIntersectsRect({ x: 95, y: 50 }, 10, square)).toBe(true);
  });

  it('rejects a circle clear of a rectangle', () => {
    expect(circleIntersectsRect({ x: 150, y: 50 }, 10, square)).toBe(false);
  });

  it('counts a touching edge as an intersection', () => {
    expect(circleIntersectsRect({ x: 110, y: 50 }, 10, square)).toBe(true);
  });

  it('detects a circle centred inside a rectangle', () => {
    expect(circleIntersectsRect({ x: 50, y: 50 }, 1, square)).toBe(true);
  });
});

describe('resolveCircleRect', () => {
  it('returns the position untouched when there is no overlap', () => {
    expect(resolveCircleRect({ x: 200, y: 50 }, 10, square)).toEqual({ x: 200, y: 50 });
  });

  it('pushes a circle back along the shallowest axis on a corner', () => {
    const resolved = resolveCircleRect({ x: 102, y: 102 }, 5, {
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });

    expect(resolved.x).toBeGreaterThan(102);
    expect(resolved.y).toBeGreaterThan(102);
    expect(Math.hypot(resolved.x - 100, resolved.y - 100)).toBeCloseTo(5, 5);
  });

  it('pushes a circle inside a rectangle out through the nearest edge', () => {
    expect(resolveCircleRect({ x: 5, y: 50 }, 10, square)).toEqual({ x: -10, y: 50 });
    expect(resolveCircleRect({ x: 95, y: 50 }, 10, square)).toEqual({ x: 110, y: 50 });
    expect(resolveCircleRect({ x: 50, y: 5 }, 10, square)).toEqual({ x: 50, y: -10 });
    expect(resolveCircleRect({ x: 50, y: 95 }, 10, square)).toEqual({ x: 50, y: 110 });
  });
});

describe('resolveCircleObstacles', () => {
  it('clamps a free position to the arena bounds', () => {
    expect(resolveCircleObstacles({ x: -5, y: 250 }, { x: 50, y: 50 }, 10, [], 200, 200)).toEqual({
      x: 10,
      y: 190,
    });
  });

  it('stops a circle that walks into an obstacle', () => {
    const obstacles: readonly Rect[] = [{ x: 50, y: 0, width: 20, height: 200 }];

    const resolved = resolveCircleObstacles(
      { x: 60, y: 100 },
      { x: 40, y: 100 },
      10,
      obstacles,
      200,
      200,
    );

    expect(resolved.x).toBe(40);
    expect(resolved.y).toBe(100);
  });

  it('resolves every overlapping obstacle in turn', () => {
    const first: Rect = { x: 50, y: 0, width: 20, height: 200 };
    const second: Rect = { x: 40, y: 0, width: 20, height: 200 };

    const resolved = resolveCircleObstacles(
      { x: 60, y: 100 },
      { x: 100, y: 100 },
      10,
      [first, second],
      300,
      200,
    );

    expect(resolved).toEqual({ x: 30, y: 100 });
  });

  it('falls back to the previous position when obstacles leave no room', () => {
    const obstacles: readonly Rect[] = [
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 150, y: 0, width: 100, height: 100 },
    ];

    const resolved = resolveCircleObstacles(
      { x: 120, y: 50 },
      { x: 0, y: 100 },
      40,
      obstacles,
      400,
      200,
    );

    expect(resolved).toEqual({ x: 40, y: 100 });
  });
});

describe('segmentIntersectsRect', () => {
  it('detects a segment crossing a rectangle', () => {
    expect(segmentIntersectsRect({ x: -10, y: 50 }, { x: 110, y: 50 }, square)).toBe(true);
  });

  it('rejects a segment passing beside a rectangle', () => {
    expect(segmentIntersectsRect({ x: -10, y: 150 }, { x: 110, y: 150 }, square)).toBe(false);
  });

  it('detects a segment that starts inside a rectangle', () => {
    expect(segmentIntersectsRect({ x: 50, y: 50 }, { x: 150, y: 50 }, square)).toBe(true);
  });

  it('treats a zero-length segment inside the rectangle as a hit', () => {
    expect(segmentIntersectsRect({ x: 50, y: 50 }, { x: 50, y: 50 }, square)).toBe(true);
  });

  it('treats a zero-length segment outside the rectangle as a miss', () => {
    expect(segmentIntersectsRect({ x: 200, y: 50 }, { x: 200, y: 50 }, square)).toBe(false);
  });

  it('detects a segment that just touches the edge', () => {
    expect(segmentIntersectsRect({ x: 110, y: 50 }, { x: 100, y: 50 }, square)).toBe(true);
  });

  it('detects a diagonal segment through a corner', () => {
    expect(segmentIntersectsRect({ x: -10, y: -10 }, { x: 10, y: 10 }, square)).toBe(true);
  });

  it('works when the segment is given backwards', () => {
    expect(segmentIntersectsRect({ x: 110, y: 50 }, { x: -10, y: 50 }, square)).toBe(true);
  });
});

describe('dash math', () => {
  it('travelling at the dash speed for the dash duration gives the stated distance', () => {
    expect(DASH_SPEED).toBe(320);
    expect(DASH_DURATION_MS).toBe(160);
    expect(DASH_DISTANCE_PX).toBeCloseTo((DASH_SPEED * DASH_DURATION_MS) / 1000, 10);
  });

  it('points the dash velocity along the aim angle', () => {
    const right = dashVelocity(0);
    const down = dashVelocity(Math.PI / 2);

    expect(right.x).toBeCloseTo(DASH_SPEED, 5);
    expect(right.y).toBeCloseTo(0, 5);
    expect(down.x).toBeCloseTo(0, 5);
    expect(down.y).toBeCloseTo(DASH_SPEED, 5);
  });

  it('allows a dash only after the cooldown has elapsed', () => {
    expect(canDash(0, 0)).toBe(false);
    expect(canDash(0, DASH_COOLDOWN_MS - 1)).toBe(false);
    expect(canDash(0, DASH_COOLDOWN_MS)).toBe(true);
  });

  it('reports when a dash started now would end', () => {
    expect(dashEndsAt(1000)).toBe(1000 + DASH_DURATION_MS);
  });
});
