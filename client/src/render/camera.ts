/**
 * Follow camera for the fixed design playfield.
 *
 * The camera owns a world-space offset (the visible rect's top-left corner) and
 * a zoom. Rendering maps a world point to the screen with
 * `screen = (world - offset) * zoom + shake`; pointer input inverts that same
 * transform so a shot still lands under the crosshair.
 *
 * Everything here is pure and DOM-free (the container parameter is structural),
 * so the math runs under Vitest on Node.
 */

/** Default follow zoom; the spec's window is 1.6-2.0. */
export const DEFAULT_CAMERA_ZOOM = 1.75;
/** Half-extent of the world-space box the target may move inside freely. */
export const CAMERA_DEAD_ZONE_PX = 48;
/** Exponential smoothing time constant; larger is lazier. */
export const CAMERA_SMOOTHING_MS = 90;
/** Lower bound of the allowed follow zoom. */
export const CAMERA_MIN_ZOOM = 1.6;
/** Upper bound of the allowed follow zoom. */
export const CAMERA_MAX_ZOOM = 2.0;

/** Keep a requested follow zoom inside the documented window. */
function clampZoom(zoom: number): number {
  return Math.min(CAMERA_MAX_ZOOM, Math.max(CAMERA_MIN_ZOOM, zoom));
}

/** A long frame must not teleport the camera; clamp the step at 64 ms. */
const MAX_CAMERA_STEP_MS = 64;

export type CameraMode = 'follow' | 'fixed';

export interface CameraPoint {
  readonly x: number;
  readonly y: number;
}

/** The viewport in design/screen pixels. */
export interface CameraView {
  readonly width: number;
  readonly height: number;
}

/** The slice of an arena the camera clamps to; content arenas satisfy it. */
export interface CameraArena {
  readonly width: number;
  readonly height: number;
}

/** The Pixi-ish surface `applyTo` needs; kept structural so Node can test it. */
export interface CameraContainer {
  readonly scale: { set(x: number, y?: number): void };
  readonly position: { set(x: number, y?: number): void };
}

const ZERO: CameraPoint = { x: 0, y: 0 };

/**
 * The offset the camera wants next: no scroll while the target stays inside the
 * dead-zone box around the current view centre, otherwise scroll just enough to
 * bring the target back to the box edge on each axis.
 */
export function cameraTarget(
  target: CameraPoint,
  currentOffset: CameraPoint,
  view: CameraView,
  zoom: number,
  deadZonePx: number,
): CameraPoint {
  const halfWidth = view.width / zoom / 2;
  const halfHeight = view.height / zoom / 2;
  const centreX = currentOffset.x + halfWidth;
  const centreY = currentOffset.y + halfHeight;
  const zone = Math.max(0, deadZonePx);

  let x = currentOffset.x;
  let y = currentOffset.y;
  if (target.x < centreX - zone) {
    x = target.x + zone - halfWidth;
  } else if (target.x > centreX + zone) {
    x = target.x - zone - halfWidth;
  }
  if (target.y < centreY - zone) {
    y = target.y + zone - halfHeight;
  } else if (target.y > centreY + zone) {
    y = target.y - zone - halfHeight;
  }
  return { x, y };
}

function clampAxis(value: number, visible: number, arenaSize: number): number {
  if (arenaSize <= visible) {
    // The arena is smaller than the view: centre it instead of revealing a gap.
    return (arenaSize - visible) / 2;
  }
  return Math.min(arenaSize - visible, Math.max(0, value));
}

/**
 * Keep the visible rect inside `[0, arena.width] x [0, arena.height]`. An axis
 * whose arena is narrower than the view is centred on that axis.
 */
export function clampCameraOffset(
  offset: CameraPoint,
  view: CameraView,
  zoom: number,
  arena: CameraArena,
): CameraPoint {
  const visibleWidth = view.width / zoom;
  const visibleHeight = view.height / zoom;
  return {
    x: clampAxis(offset.x, visibleWidth, arena.width),
    y: clampAxis(offset.y, visibleHeight, arena.height),
  };
}

/**
 * Frame-rate-independent exponential approach. `smoothingMs <= 0` or a
 * non-positive step snaps to the desired offset; a stalled frame is clamped so
 * the camera cannot jump across the arena after a hidden tab.
 */
export function stepCameraOffset(
  current: CameraPoint,
  desired: CameraPoint,
  dtMs: number,
  smoothingMs: number,
): CameraPoint {
  if (smoothingMs <= 0 || !Number.isFinite(dtMs) || dtMs <= 0) {
    return { x: desired.x, y: desired.y };
  }
  const stepMs = Math.min(dtMs, MAX_CAMERA_STEP_MS);
  const alpha = 1 - Math.exp(-stepMs / smoothingMs);
  return {
    x: current.x + (desired.x - current.x) * alpha,
    y: current.y + (desired.y - current.y) * alpha,
  };
}

/** Read the camera toggle from a location search string; fixed is opt-in. */
export function readCameraMode(search: string): CameraMode {
  return new URLSearchParams(search).get('camera') === 'fixed' ? 'fixed' : 'follow';
}

/**
 * Stateful wrapper around the pure math. `fixed` is the shipped view exactly:
 * zoom 1, offset 0, no follow. `follow` starts uninitialised at offset 0; the
 * game snaps once before the first frame so the opening view is not a pan.
 */
export class FollowCamera {
  private readonly cameraMode: CameraMode;
  private readonly view: CameraView;
  private currentOffset: CameraPoint = ZERO;
  private readonly currentZoom: number;

  constructor(mode: CameraMode = 'follow', view: CameraView, zoom: number = DEFAULT_CAMERA_ZOOM) {
    this.cameraMode = mode;
    // Fixed mode is the shipped 1:1 view; follow mode can only sit inside the
    // documented zoom window, so the invariant holds by construction.
    this.currentZoom = mode === 'fixed' ? 1 : clampZoom(zoom);
    this.view = view;
  }

  get mode(): CameraMode {
    return this.cameraMode;
  }

  get offset(): CameraPoint {
    return this.currentOffset;
  }

  get zoom(): number {
    return this.currentZoom;
  }

  /** Jump straight to the clamped target; used once at start and on reduced motion. */
  snap(target: CameraPoint, arena: CameraArena): void {
    if (this.cameraMode === 'fixed') {
      this.currentOffset = ZERO;
      return;
    }
    const desired = cameraTarget(
      target,
      this.currentOffset,
      this.view,
      this.currentZoom,
      CAMERA_DEAD_ZONE_PX,
    );
    this.currentOffset = clampCameraOffset(desired, this.view, this.currentZoom, arena);
  }

  /** Advance one frame; reduced motion snaps instead of smoothing. */
  update(target: CameraPoint, arena: CameraArena, dtMs: number, reducedMotion: boolean): void {
    if (this.cameraMode === 'fixed') {
      this.currentOffset = ZERO;
      return;
    }
    const desired = clampCameraOffset(
      cameraTarget(target, this.currentOffset, this.view, this.currentZoom, CAMERA_DEAD_ZONE_PX),
      this.view,
      this.currentZoom,
      arena,
    );
    this.currentOffset = reducedMotion
      ? desired
      : stepCameraOffset(this.currentOffset, desired, dtMs, CAMERA_SMOOTHING_MS);
  }

  /** Invert `screen = (world - offset) * zoom + shake` for pointer aim. */
  screenToWorld(point: CameraPoint, shake: CameraPoint = ZERO): CameraPoint {
    return {
      x: (point.x - shake.x) / this.currentZoom + this.currentOffset.x,
      y: (point.y - shake.y) / this.currentZoom + this.currentOffset.y,
    };
  }

  /** Apply the transform plus the caller's screen shake to a world container. */
  applyTo(container: CameraContainer, shake: CameraPoint = ZERO): void {
    container.scale.set(this.currentZoom);
    container.position.set(
      -this.currentOffset.x * this.currentZoom + shake.x,
      -this.currentOffset.y * this.currentZoom + shake.y,
    );
  }
}
