/**
 * Fire-light geometry. The fire is the only safe place after dark: it heals and
 * speeds reloads inside its radius, and that radius shrinks each night.
 */
import type { Vec2 } from './geometry';

/** The light never shrinks below this radius, in pixels. */
export const MIN_LIGHT_RADIUS_PX = 40;

/**
 * The fire's light radius on a given night (1-based). Night 1 is the base radius
 * and every later night removes `shrinkPerNightPx`, floored at
 * `MIN_LIGHT_RADIUS_PX`.
 */
export function lightRadiusForNight(base: number, shrinkPerNight: number, night: number): number {
  return Math.max(MIN_LIGHT_RADIUS_PX, base - shrinkPerNight * (night - 1));
}

/** True when `position` is inside the lit circle, boundary included. */
export function isInsideLight(position: Vec2, fire: Vec2, radius: number): boolean {
  return Math.hypot(position.x - fire.x, position.y - fire.y) <= radius;
}
