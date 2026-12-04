import { describe, expect, it } from 'vitest';

import { aimRadFromPointer } from '../../client/src/game/game.ts';
import {
  CAMERA_DEAD_ZONE_PX,
  CAMERA_MAX_ZOOM,
  CAMERA_MIN_ZOOM,
  CAMERA_SMOOTHING_MS,
  DEFAULT_CAMERA_ZOOM,
  FollowCamera,
  cameraTarget,
  clampCameraOffset,
  readCameraMode,
  stepCameraOffset,
  type CameraPoint,
} from '../../client/src/render/camera.ts';

const VIEW = { width: 1280, height: 720 };
const ARENA = { width: 1280, height: 720 };
const VISIBLE_WIDTH = VIEW.width / DEFAULT_CAMERA_ZOOM;
const VISIBLE_HEIGHT = VIEW.height / DEFAULT_CAMERA_ZOOM;

/** The offset that puts a target at the view centre at the default zoom. */
function centredOn(point: CameraPoint): CameraPoint {
  return {
    x: point.x - VISIBLE_WIDTH / 2,
    y: point.y - VISIBLE_HEIGHT / 2,
  };
}

describe('camera constants', () => {
  it('settles the spec ranges at 1.75 zoom, 48 px dead zone, 90 ms smoothing', () => {
    expect(DEFAULT_CAMERA_ZOOM).toBe(1.75);
    expect(CAMERA_DEAD_ZONE_PX).toBe(48);
    expect(CAMERA_SMOOTHING_MS).toBe(90);
    expect(DEFAULT_CAMERA_ZOOM).toBeGreaterThanOrEqual(CAMERA_MIN_ZOOM);
    expect(DEFAULT_CAMERA_ZOOM).toBeLessThanOrEqual(CAMERA_MAX_ZOOM);
  });

  it('reads the fixed fallback from the query string', () => {
    expect(readCameraMode('')).toBe('follow');
    expect(readCameraMode('?camera=fixed')).toBe('fixed');
    expect(readCameraMode('?debug=1&camera=fixed&art=off')).toBe('fixed');
    expect(readCameraMode('?camera=follow')).toBe('follow');
    expect(readCameraMode('?camera=FIXED')).toBe('follow');
  });
});

describe('cameraTarget dead zone', () => {
  it('keeps the offset while the target stays inside the box', () => {
    const current = centredOn({ x: 640, y: 360 });
    const inside = {
      x: current.x + VISIBLE_WIDTH / 2 + CAMERA_DEAD_ZONE_PX - 1,
      y: current.y + VISIBLE_HEIGHT / 2 - CAMERA_DEAD_ZONE_PX + 1,
    };

    const next = cameraTarget(inside, current, VIEW, DEFAULT_CAMERA_ZOOM, CAMERA_DEAD_ZONE_PX);

    expect(next).toEqual(current);
  });

  it('scrolls just enough to put a target that left the box on its edge', () => {
    const current = centredOn({ x: 640, y: 360 });
    const target = { x: 640 + 200, y: 360 };

    const next = cameraTarget(target, current, VIEW, DEFAULT_CAMERA_ZOOM, CAMERA_DEAD_ZONE_PX);

    expect(next.x).toBeCloseTo(target.x - CAMERA_DEAD_ZONE_PX - VISIBLE_WIDTH / 2);
    expect(next.y).toBe(current.y);
  });

  it('scrolls back for a target above and left of the box', () => {
    const current = centredOn({ x: 640, y: 360 });
    const target = { x: 640 - 200, y: 360 - 160 };

    const next = cameraTarget(target, current, VIEW, DEFAULT_CAMERA_ZOOM, CAMERA_DEAD_ZONE_PX);

    expect(next.x).toBeCloseTo(target.x + CAMERA_DEAD_ZONE_PX - VISIBLE_WIDTH / 2);
    expect(next.y).toBeCloseTo(target.y + CAMERA_DEAD_ZONE_PX - VISIBLE_HEIGHT / 2);
  });
});

describe('stepCameraOffset smoothing', () => {
  it('approaches the target monotonically', () => {
    const start = { x: 0, y: 0 };
    const target = { x: 400, y: 300 };
    let offset = start;
    let previousDistance = Math.hypot(target.x, target.y);

    for (let step = 0; step < 10; step += 1) {
      offset = stepCameraOffset(offset, target, 16, CAMERA_SMOOTHING_MS);
      const distance = Math.hypot(target.x - offset.x, target.y - offset.y);
      expect(distance).toBeLessThan(previousDistance);
      expect(distance).toBeGreaterThan(0);
      previousDistance = distance;
    }
  });

  it('is frame-rate independent: one 32 ms step equals two 16 ms steps', () => {
    const start = { x: 0, y: 0 };
    const target = { x: 400, y: 300 };

    const single = stepCameraOffset(start, target, 32, CAMERA_SMOOTHING_MS);
    const first = stepCameraOffset(start, target, 16, CAMERA_SMOOTHING_MS);
    const double = stepCameraOffset(first, target, 16, CAMERA_SMOOTHING_MS);

    expect(double.x).toBeCloseTo(single.x, 10);
    expect(double.y).toBeCloseTo(single.y, 10);
  });

  it('snaps on a zero step or zero smoothing', () => {
    const target = { x: 400, y: 300 };

    expect(stepCameraOffset({ x: 0, y: 0 }, target, 0, CAMERA_SMOOTHING_MS)).toEqual(target);
    expect(stepCameraOffset({ x: 0, y: 0 }, target, 16, 0)).toEqual(target);
  });

  it('clamps a stalled frame so the camera cannot teleport', () => {
    const start = { x: 0, y: 0 };
    const target = { x: 400, y: 300 };

    expect(stepCameraOffset(start, target, 1000, CAMERA_SMOOTHING_MS)).toEqual(
      stepCameraOffset(start, target, 64, CAMERA_SMOOTHING_MS),
    );
  });
});

describe('clampCameraOffset', () => {
  it('keeps the visible rect inside the arena on all four edges', () => {
    const maxX = ARENA.width - VISIBLE_WIDTH;
    const maxY = ARENA.height - VISIBLE_HEIGHT;

    expect(clampCameraOffset({ x: -20, y: -20 }, VIEW, DEFAULT_CAMERA_ZOOM, ARENA)).toEqual({
      x: 0,
      y: 0,
    });

    const clamped = clampCameraOffset(
      { x: ARENA.width, y: ARENA.height },
      VIEW,
      DEFAULT_CAMERA_ZOOM,
      ARENA,
    );
    expect(clamped.x).toBeCloseTo(maxX);
    expect(clamped.y).toBeCloseTo(maxY);
  });

  it('leaves an offset inside the bounds untouched', () => {
    const inside = { x: 250, y: 120 };

    expect(clampCameraOffset(inside, VIEW, DEFAULT_CAMERA_ZOOM, ARENA)).toEqual(inside);
  });

  it('centres an axis whose arena is smaller than the view', () => {
    const small = { width: 400, height: 300 };

    const centred = clampCameraOffset({ x: 0, y: 0 }, VIEW, DEFAULT_CAMERA_ZOOM, small);

    expect(centred.x).toBeCloseTo((small.width - VISIBLE_WIDTH) / 2);
    expect(centred.y).toBeCloseTo((small.height - VISIBLE_HEIGHT) / 2);
  });
});

describe('FollowCamera', () => {
  it('follows and clamps in follow mode', () => {
    const camera = new FollowCamera('follow', VIEW);
    camera.snap({ x: 640, y: 360 }, ARENA);
    const before = camera.offset;

    camera.update({ x: 1200, y: 660 }, ARENA, 16, false);

    expect(camera.zoom).toBe(DEFAULT_CAMERA_ZOOM);
    expect(camera.offset.x).toBeGreaterThan(before.x);
    expect(camera.offset.x).toBeLessThanOrEqual(ARENA.width - VISIBLE_WIDTH + 1e-9);
    expect(camera.offset.y).toBeLessThanOrEqual(ARENA.height - VISIBLE_HEIGHT + 1e-9);
  });

  it('snaps instead of smoothing under reduced motion, still clamped', () => {
    const camera = new FollowCamera('follow', VIEW);
    camera.snap({ x: 640, y: 360 }, ARENA);
    const before = camera.offset;
    const target = { x: 1200, y: 660 };
    const desired = clampCameraOffset(
      cameraTarget(target, before, VIEW, DEFAULT_CAMERA_ZOOM, CAMERA_DEAD_ZONE_PX),
      VIEW,
      DEFAULT_CAMERA_ZOOM,
      ARENA,
    );

    camera.update(target, ARENA, 16, true);

    expect(camera.offset).toEqual(desired);
    expect(camera.offset.x).toBeLessThanOrEqual(ARENA.width - VISIBLE_WIDTH + 1e-9);
  });

  it('inverts the transform at zoom 1.75, with and without shake', () => {
    const camera = new FollowCamera('follow', VIEW);
    camera.snap({ x: 700, y: 400 }, ARENA);
    const offset = camera.offset;
    const world = { x: 800, y: 420 };
    const shake = { x: 2, y: -1 };
    const screen = {
      x: (world.x - offset.x) * camera.zoom + shake.x,
      y: (world.y - offset.y) * camera.zoom + shake.y,
    };

    const back = camera.screenToWorld(screen, shake);

    expect(back.x).toBeCloseTo(world.x);
    expect(back.y).toBeCloseTo(world.y);
  });

  it('composes the follow transform with screen shake', () => {
    const camera = new FollowCamera('follow', VIEW);
    camera.snap({ x: 640, y: 360 }, ARENA);
    const offset = camera.offset;
    const scaleSet: number[][] = [];
    const positionSet: number[][] = [];
    const container = {
      scale: { set: (x: number, y?: number) => scaleSet.push([x, y ?? x]) },
      position: { set: (x: number, y?: number) => positionSet.push([x, y ?? x]) },
    };

    camera.applyTo(container, { x: 3, y: 4 });

    expect(scaleSet).toEqual([[DEFAULT_CAMERA_ZOOM, DEFAULT_CAMERA_ZOOM]]);
    expect(positionSet).toEqual([
      [-offset.x * DEFAULT_CAMERA_ZOOM + 3, -offset.y * DEFAULT_CAMERA_ZOOM + 4],
    ]);
  });

  it('keeps fixed mode pixel-identical to the shipped view', () => {
    const camera = new FollowCamera(readCameraMode('?camera=fixed'), VIEW);
    const scaleSet: number[][] = [];
    const positionSet: number[][] = [];
    const container = {
      scale: { set: (x: number, y?: number) => scaleSet.push([x, y ?? x]) },
      position: { set: (x: number, y?: number) => positionSet.push([x, y ?? x]) },
    };

    camera.snap({ x: 1200, y: 660 }, ARENA);
    camera.update({ x: 1200, y: 660 }, ARENA, 16, false);
    camera.applyTo(container, { x: 2, y: -1 });

    expect(camera.zoom).toBe(1);
    expect(camera.offset).toEqual({ x: 0, y: 0 });
    expect(scaleSet).toEqual([[1, 1]]);
    expect(positionSet).toEqual([[2, -1]]);
  });

  it('uses the same arena bounds in both modes, changing presentation only', () => {
    const fixed = new FollowCamera('fixed', VIEW);
    const follow = new FollowCamera('follow', VIEW);

    fixed.snap({ x: 1200, y: 660 }, ARENA);
    follow.snap({ x: 1200, y: 660 }, ARENA);

    expect(fixed.offset).toEqual({ x: 0, y: 0 });
    expect(follow.offset.x).toBeGreaterThanOrEqual(0);
    expect(follow.offset.x).toBeLessThanOrEqual(ARENA.width - VISIBLE_WIDTH + 1e-9);
    expect(follow.offset.y).toBeLessThanOrEqual(ARENA.height - VISIBLE_HEIGHT + 1e-9);
  });

  it('clamps a requested zoom to the documented minimum', () => {
    expect(new FollowCamera('follow', VIEW, CAMERA_MIN_ZOOM / 2).zoom).toBe(CAMERA_MIN_ZOOM);
  });

  it('clamps a requested zoom to the documented maximum', () => {
    expect(new FollowCamera('follow', VIEW, CAMERA_MAX_ZOOM * 2).zoom).toBe(CAMERA_MAX_ZOOM);
  });

  it('keeps the default zoom and the fixed mode identity', () => {
    expect(new FollowCamera('follow', VIEW).zoom).toBe(DEFAULT_CAMERA_ZOOM);
    expect(new FollowCamera('fixed', VIEW, CAMERA_MAX_ZOOM).zoom).toBe(1);
  });
});

describe('aimRadFromPointer', () => {
  /** The design-space point that shows `world` on screen, shake included. */
  function screenPoint(
    camera: FollowCamera,
    world: CameraPoint,
    shake: CameraPoint = { x: 0, y: 0 },
  ): CameraPoint {
    return {
      x: (world.x - camera.offset.x) * camera.zoom + shake.x,
      y: (world.y - camera.offset.y) * camera.zoom + shake.y,
    };
  }

  it('aims at the world point under the pointer at the default zoom', () => {
    const camera = new FollowCamera('follow', VIEW);
    camera.snap({ x: 640, y: 360 }, ARENA);
    const local = { x: 640, y: 360 };
    const world = { x: 900, y: 300 };

    const aim = aimRadFromPointer(screenPoint(camera, world), camera, local, { x: 0, y: 0 });

    expect(aim ?? 0).toBeCloseTo(Math.atan2(world.y - local.y, world.x - local.x));
  });

  it('inverts the fixed mode exactly at zoom 1', () => {
    const camera = new FollowCamera('fixed', VIEW);
    const local = { x: 400, y: 300 };

    const aim = aimRadFromPointer({ x: 400, y: 100 }, camera, local, { x: 0, y: 0 });

    expect(aim ?? 0).toBeCloseTo(-Math.PI / 2);
  });

  it("cancels this frame's shake before aiming", () => {
    const camera = new FollowCamera('follow', VIEW);
    camera.snap({ x: 700, y: 400 }, ARENA);
    const local = { x: 700, y: 400 };
    const world = { x: 800, y: 420 };
    const shake = { x: 5, y: -3 };

    const aim = aimRadFromPointer(screenPoint(camera, world, shake), camera, local, shake);

    expect(aim ?? 0).toBeCloseTo(Math.atan2(world.y - local.y, world.x - local.x));
  });

  it('aims correctly from a clamped arena edge', () => {
    const camera = new FollowCamera('follow', VIEW);
    camera.snap({ x: ARENA.width, y: ARENA.height }, ARENA);
    expect(camera.offset.x).toBeCloseTo(ARENA.width - VISIBLE_WIDTH);
    expect(camera.offset.y).toBeCloseTo(ARENA.height - VISIBLE_HEIGHT);
    const local = { x: ARENA.width - 20, y: ARENA.height - 20 };
    const world = { x: ARENA.width - 1, y: ARENA.height - 40 };

    const aim = aimRadFromPointer(screenPoint(camera, world), camera, local, { x: 0, y: 0 });

    expect(aim ?? 0).toBeCloseTo(Math.atan2(world.y - local.y, world.x - local.x));
  });

  it('keeps the current aim when the pointer sits on the player', () => {
    const camera = new FollowCamera('follow', VIEW);
    camera.snap({ x: 640, y: 360 }, ARENA);
    const local = { x: 640, y: 360 };

    expect(aimRadFromPointer(screenPoint(camera, local), camera, local, { x: 0, y: 0 })).toBeNull();
  });
});
