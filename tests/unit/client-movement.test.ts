import { describe, expect, it } from 'vitest';

import {
  EDGE_INSET_PX,
  MOVE_SPEED_PX_PER_SEC,
  PLAYER_RADIUS_PX,
  PLAYER_VISUAL_RADIUS_PX,
  PLAYFIELD_HEIGHT_PX,
  PLAYFIELD_WIDTH_PX,
} from '../../client/src/game/constants.ts';
import { moveWithCollision } from '../../client/src/game/collision.ts';
import { stepMovement, type MovementInput } from '../../client/src/game/movement.ts';
import { moveSpeedFor } from '../../client/src/game/control.ts';

const IDLE: MovementInput = { up: false, down: false, left: false, right: false };

function atCenter(): { x: number; y: number; vx: number; vy: number } {
  return { x: PLAYFIELD_WIDTH_PX / 2, y: PLAYFIELD_HEIGHT_PX / 2, vx: 0, vy: 0 };
}

describe('client movement', () => {
  it('moves 7.5 px in a 50 ms step at 150 px/s', () => {
    const next = stepMovement(atCenter(), { ...IDLE, right: true }, 50);

    expect(next.x).toBeCloseTo(PLAYFIELD_WIDTH_PX / 2 + 7.5);
    expect(next.y).toBeCloseTo(PLAYFIELD_HEIGHT_PX / 2);
    expect(next.vx).toBe(MOVE_SPEED_PX_PER_SEC);
    expect(next.vy).toBe(0);
  });

  it('steps a wisp at 60 px/s, 40% of the standing speed', () => {
    const wispSpeed = moveSpeedFor(MOVE_SPEED_PX_PER_SEC, true);
    const next = stepMovement(atCenter(), { ...IDLE, right: true }, 50, wispSpeed);

    expect(wispSpeed).toBeCloseTo(60);
    expect(next.x).toBeCloseTo(PLAYFIELD_WIDTH_PX / 2 + 3);
    expect(next.vx).toBeCloseTo(60);
  });

  it('normalizes a diagonal so it is no faster than a straight line', () => {
    const next = stepMovement(atCenter(), { ...IDLE, right: true, down: true }, 50);
    const travelled = Math.hypot(next.x - PLAYFIELD_WIDTH_PX / 2, next.y - PLAYFIELD_HEIGHT_PX / 2);

    expect(travelled).toBeCloseTo(7.5);
    expect(next.vx).toBeCloseTo(MOVE_SPEED_PX_PER_SEC / Math.SQRT2);
    expect(next.vy).toBeCloseTo(MOVE_SPEED_PX_PER_SEC / Math.SQRT2);
  });

  it('clamps a long frame to 50 ms so an avatar cannot teleport', () => {
    const longFrame = stepMovement(atCenter(), { ...IDLE, right: true }, 1000);
    const clampedFrame = stepMovement(atCenter(), { ...IDLE, right: true }, 50);

    expect(longFrame).toEqual(clampedFrame);
    expect(longFrame.x - PLAYFIELD_WIDTH_PX / 2).toBeCloseTo(7.5);
  });

  it('does not move without input and reports zero velocity', () => {
    const start = atCenter();
    const next = stepMovement(start, IDLE, 50);

    expect(next).toEqual({ ...start, vx: 0, vy: 0 });
  });

  it('cancels opposite horizontal keys', () => {
    const next = stepMovement(atCenter(), { ...IDLE, left: true, right: true }, 50);

    expect(next.x).toBe(PLAYFIELD_WIDTH_PX / 2);
    expect(next.vx).toBe(0);
  });

  it('moves up the screen for the up key', () => {
    const next = stepMovement(atCenter(), { ...IDLE, up: true }, 50);

    expect(next.y).toBeCloseTo(PLAYFIELD_HEIGHT_PX / 2 - 7.5);
    expect(next.vy).toBe(-MOVE_SPEED_PX_PER_SEC);
  });

  it('stops at the right inset', () => {
    const start = { x: PLAYFIELD_WIDTH_PX - EDGE_INSET_PX, y: 360, vx: 0, vy: 0 };
    const next = stepMovement(start, { ...IDLE, right: true }, 50);

    expect(next.x).toBe(PLAYFIELD_WIDTH_PX - EDGE_INSET_PX);
  });

  it('stops at the left and top inset', () => {
    const next = stepMovement({ x: 0, y: 0, vx: 0, vy: 0 }, { ...IDLE, left: true, up: true }, 50);

    expect(next.x).toBe(EDGE_INSET_PX);
    expect(next.y).toBe(EDGE_INSET_PX);
  });

  it('clamps to the bottom inset', () => {
    const start = { x: 640, y: PLAYFIELD_HEIGHT_PX, vx: 0, vy: 0 };
    const next = stepMovement(start, { ...IDLE, down: true }, 50);

    expect(next.y).toBe(PLAYFIELD_HEIGHT_PX - EDGE_INSET_PX);
  });

  it('never moves backwards on a negative frame time', () => {
    const start = atCenter();
    const next = stepMovement(start, { ...IDLE, right: true }, -16);

    expect(next.x).toBe(start.x);
    expect(next.y).toBe(start.y);
  });

  it('keeps collision at the 6 px radius, not the larger visual radius', () => {
    const arena = { width: 200, height: 200, obstacles: [] };

    const resolved = moveWithCollision(
      { x: 100, y: 100 },
      { x: -50, y: 100 },
      PLAYER_RADIUS_PX,
      arena,
    );

    expect(PLAYER_RADIUS_PX).toBe(6);
    expect(PLAYER_VISUAL_RADIUS_PX).toBe(10);
    expect(resolved.x).toBe(PLAYER_RADIUS_PX);
  });
});
