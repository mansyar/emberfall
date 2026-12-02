/**
 * Shared, framework-free collision and dash math.
 *
 * The client and the server resolve the same arena with this module, so a
 * dashing player and a walking Shade stop at the same obstacle surface. Keep
 * this file free of DOM, Bun, and simulation state: pure functions only.
 */

/** A point or velocity in arena pixels. */
export type Vec2 = { readonly x: number; readonly y: number };

/** An axis-aligned rectangle in arena pixels. */
export type Rect = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** Dash speed (GDD §5.3). */
export const DASH_SPEED = 320;

/** How long a dash lasts. */
export const DASH_DURATION_MS = 160;

/** Minimum time between dash starts. */
export const DASH_COOLDOWN_MS = 1400;

/** Travel covered by one dash: 320 px/s for 0.16 s. */
export const DASH_DISTANCE_PX = (DASH_SPEED * DASH_DURATION_MS) / 1000;

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/**
 * Keeps a circle wholly inside the arena. A circle wider than the arena is
 * centred rather than pushed to an impossible edge.
 */
export function clampCircleToArena(
  position: Vec2,
  radius: number,
  width: number,
  height: number,
): Vec2 {
  const minX = radius;
  const maxX = width - radius;
  const minY = radius;
  const maxY = height - radius;

  return {
    x: maxX < minX ? width / 2 : clamp(position.x, minX, maxX),
    y: maxY < minY ? height / 2 : clamp(position.y, minY, maxY),
  };
}

function closestPointInRect(position: Vec2, rect: Rect): Vec2 {
  return {
    x: clamp(position.x, rect.x, rect.x + rect.width),
    y: clamp(position.y, rect.y, rect.y + rect.height),
  };
}

/** True when the circle touches or overlaps the rectangle. */
export function circleIntersectsRect(position: Vec2, radius: number, rect: Rect): boolean {
  const closest = closestPointInRect(position, rect);
  const dx = position.x - closest.x;
  const dy = position.y - closest.y;
  return dx * dx + dy * dy <= radius * radius;
}

/** Strict overlap used to detect a position that resolution could not clear. */
function overlapsRectStrictly(position: Vec2, radius: number, rect: Rect): boolean {
  const closest = closestPointInRect(position, rect);
  const dx = position.x - closest.x;
  const dy = position.y - closest.y;
  return dx * dx + dy * dy < radius * radius - 1e-6;
}

/**
 * Pushes a circle out of a rectangle along the smallest penetration. Corners
 * use the radial normal, which keeps repeated resolutions stable.
 */
export function resolveCircleRect(position: Vec2, radius: number, rect: Rect): Vec2 {
  const closest = closestPointInRect(position, rect);
  const dx = position.x - closest.x;
  const dy = position.y - closest.y;
  const distanceSquared = dx * dx + dy * dy;

  if (distanceSquared > radius * radius) {
    return position;
  }

  if (distanceSquared > 0) {
    const distance = Math.sqrt(distanceSquared);
    const push = (radius - distance) / distance;
    return { x: position.x + dx * push, y: position.y + dy * push };
  }

  // The centre sits inside the rectangle: leave through the nearest face.
  const left = position.x - rect.x;
  const right = rect.x + rect.width - position.x;
  const top = position.y - rect.y;
  const bottom = rect.y + rect.height - position.y;
  const smallest = Math.min(left, right, top, bottom);

  if (smallest === left) {
    return { x: rect.x - radius, y: position.y };
  }
  if (smallest === right) {
    return { x: rect.x + rect.width + radius, y: position.y };
  }
  if (smallest === top) {
    return { x: position.x, y: rect.y - radius };
  }
  return { x: position.x, y: rect.y + rect.height + radius };
}

/**
 * Clamps to the arena and resolves every overlapping obstacle. If the resolved
 * position is still wedged inside geometry, the move is rejected and the
 * previous position is kept; a body never ends up inside a wall.
 */
export function resolveCircleObstacles(
  position: Vec2,
  previous: Vec2,
  radius: number,
  obstacles: readonly Rect[],
  width: number,
  height: number,
): Vec2 {
  let resolved = clampCircleToArena(position, radius, width, height);

  for (const obstacle of obstacles) {
    if (circleIntersectsRect(resolved, radius, obstacle)) {
      resolved = resolveCircleRect(resolved, radius, obstacle);
    }
  }

  resolved = clampCircleToArena(resolved, radius, width, height);

  const wedged = obstacles.some((obstacle) => overlapsRectStrictly(resolved, radius, obstacle));
  return wedged ? clampCircleToArena(previous, radius, width, height) : resolved;
}

/**
 * Slab test for a projectile path. A zero-length segment counts as a hit only
 * when its point is inside the rectangle.
 */
export function segmentIntersectsRect(from: Vec2, to: Vec2, rect: Rect): boolean {
  const directionX = to.x - from.x;
  const directionY = to.y - from.y;
  let entry = 0;
  let exit = 1;

  const axes: readonly [number, number, number, number][] = [
    [from.x, directionX, rect.x, rect.x + rect.width],
    [from.y, directionY, rect.y, rect.y + rect.height],
  ];

  for (const [origin, direction, min, max] of axes) {
    if (direction === 0) {
      if (origin < min || origin > max) {
        return false;
      }
      continue;
    }

    const first = (min - origin) / direction;
    const second = (max - origin) / direction;
    entry = Math.max(entry, Math.min(first, second));
    exit = Math.min(exit, Math.max(first, second));

    if (entry > exit) {
      return false;
    }
  }

  return true;
}

/** Velocity for a dash along `aim`, in pixels per second. */
export function dashVelocity(aim: number): Vec2 {
  return { x: Math.cos(aim) * DASH_SPEED, y: Math.sin(aim) * DASH_SPEED };
}

/** True when the cooldown has elapsed since the last dash started. */
export function canDash(lastDashAtMs: number, nowMs: number): boolean {
  return nowMs - lastDashAtMs >= DASH_COOLDOWN_MS;
}

/** When a dash that started at `startedAtMs` stops. */
export function dashEndsAt(startedAtMs: number): number {
  return startedAtMs + DASH_DURATION_MS;
}
