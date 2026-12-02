/**
 * Arena collision for the client-owned avatar (AC-4).
 *
 * Walking and dashing both go through {@link moveWithCollision}, which delegates
 * to the shared resolver so a wall stops the avatar and diagonal pressure slides
 * along it while the arena bounds still clamp the result.
 */
import { resolveCircleObstacles, type Rect, type Vec2 } from '@emberfall/shared';

/** The slice of an arena the resolver needs; content arenas satisfy it. */
export interface CollisionArena {
  readonly width: number;
  readonly height: number;
  readonly obstacles: readonly Rect[];
}

/**
 * Moves a circle from `from` toward `to`, resolving obstacles and clamping to
 * the arena. A move that cannot be resolved keeps `from` instead of a wedge.
 */
export function moveWithCollision(
  from: Vec2,
  to: Vec2,
  radius: number,
  arena: CollisionArena,
): Vec2 {
  return resolveCircleObstacles(to, from, radius, arena.obstacles, arena.width, arena.height);
}
