import { describe, expect, it } from 'vitest';

import {
  FLOW_UNREACHABLE,
  GRID_SIZE,
  buildFlowField,
  sampleDirection,
} from '../../server/src/sim/flow-field.ts';

/** Index of the cell containing a point. */
function cellOf(width: number, x: number, y: number): number {
  const columns = Math.ceil(width / GRID_SIZE);
  return Math.floor(y / GRID_SIZE) * columns + Math.floor(x / GRID_SIZE);
}

describe('buildFlowField', () => {
  it('assigns every cell a finite distance in an open arena', () => {
    const field = buildFlowField([], 320, 320, { x: 160, y: 160 });

    expect(field).toHaveLength(20 * 20);
    for (const distance of field) {
      expect(distance).not.toBe(FLOW_UNREACHABLE);
    }
    expect(field[cellOf(320, 160, 160)]).toBe(0);
  });

  it('routes the distance field around a wall instead of through it', () => {
    const wall = { x: 144, y: 0, width: 32, height: 240 };
    const field = buildFlowField([wall], 320, 320, { x: 16, y: 16 });

    const straightLineCells = 17;
    const around = field[cellOf(320, 288, 16)] ?? FLOW_UNREACHABLE;

    expect(around).not.toBe(FLOW_UNREACHABLE);
    expect(around).toBeGreaterThan(straightLineCells * 2);
    // The wall itself stays blocked.
    expect(field[cellOf(320, 152, 80)]).toBe(FLOW_UNREACHABLE);
  });

  it('snaps a target inside geometry to the nearest walkable cell', () => {
    const wall = { x: 144, y: 0, width: 32, height: 240 };
    const field = buildFlowField([wall], 320, 320, { x: 160, y: 80 });

    // The target cell and the wall are blocked; the right-hand neighbour is 0.
    expect(field[cellOf(320, 160, 80)]).toBe(FLOW_UNREACHABLE);
    expect(field[cellOf(320, 184, 88)]).toBe(0);
  });

  it('leaves every cell unreachable when the arena is fully blocked', () => {
    const field = buildFlowField([{ x: 0, y: 0, width: 1280, height: 720 }], 1280, 720, {
      x: 640,
      y: 380,
    });

    for (const distance of field) {
      expect(distance).toBe(FLOW_UNREACHABLE);
    }
  });
});

describe('sampleDirection', () => {
  it('points straight at the target in an open field', () => {
    const field = buildFlowField([], 320, 320, { x: 160, y: 160 });

    const direction = sampleDirection(field, 320, 320, { x: 100, y: 160 });

    expect(direction.x).toBeCloseTo(1, 5);
    expect(direction.y).toBeCloseTo(0, 5);
  });

  it('points around a wall rather than into it', () => {
    const wall = { x: 144, y: 64, width: 32, height: 160 };
    const field = buildFlowField([wall], 320, 320, { x: 16, y: 160 });

    const direction = sampleDirection(field, 320, 320, { x: 200, y: 160 });

    // The wall blocks the direct path, so the gradient leaves along its end.
    expect(direction.y).toBeGreaterThan(0.5);
    expect(direction.x).toBeLessThanOrEqual(0);
  });

  it('returns zero on an unreachable or blocked cell', () => {
    const wall = { x: 144, y: 0, width: 32, height: 240 };
    const field = buildFlowField([wall], 320, 320, { x: 16, y: 16 });

    expect(sampleDirection(field, 320, 320, { x: 152, y: 80 })).toEqual({ x: 0, y: 0 });
    expect(sampleDirection(field, 320, 320, { x: 288, y: 16 })).not.toEqual({ x: 0, y: 0 });
  });

  it('keeps arena-edge cells walkable', () => {
    const field = buildFlowField([], 1280, 720, { x: 640, y: 380 });

    const direction = sampleDirection(field, 1280, 720, { x: 0, y: 0 });
    const length = Math.hypot(direction.x, direction.y);

    expect(length).toBeCloseTo(1, 5);
  });
});
