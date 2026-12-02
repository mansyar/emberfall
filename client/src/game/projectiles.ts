/**
 * Local pistol projectiles (FR-5, FR-6).
 *
 * The client owns projectile motion; the server owns enemy HP, so a hit is a
 * report. Steps are capped at 8 px so a fast bullet cannot tunnel through a
 * wall or a Shade body between frames.
 */
import { circleIntersectsRect, type Rect } from '@emberfall/shared';

export const PROJECTILE_MAX_SUBSTEP_PX = 8;

export interface Projectile {
  /** Client-local id used to key the visual. */
  readonly uid: number;
  /** Shot sequence sent to the server; a hit report repeats it. */
  readonly seq: number;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  readonly travelledPx: number;
}

export interface ProjectileTarget {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

export interface ProjectileEnvironment {
  readonly obstacles: readonly Rect[];
  readonly targets: readonly ProjectileTarget[];
  readonly targetRadiusPx: number;
  readonly radiusPx: number;
  readonly speedPxPerSec: number;
  readonly rangePx: number;
}

export interface ProjectileStep {
  /** The surviving projectile, or null when it hit, expired, or was blocked. */
  readonly projectile: Projectile | null;
  /** The first enemy body reached this step, reported exactly once. */
  readonly hitEnemyId: number | null;
  readonly blockedByWall: boolean;
}

/**
 * Advances one projectile by `dtMs`. Obstacles are checked before enemy bodies,
 * so a Shade standing in a wall cannot be hit through it.
 */
export function advanceProjectile(
  projectile: Projectile,
  dtMs: number,
  environment: ProjectileEnvironment,
): ProjectileStep {
  let x = projectile.x;
  let y = projectile.y;
  let travelledPx = projectile.travelledPx;
  let remainingPx = (environment.speedPxPerSec * Math.max(dtMs, 0)) / 1000;
  const dirX = Math.cos(projectile.aim);
  const dirY = Math.sin(projectile.aim);

  while (remainingPx > 0) {
    const rangeLeft = environment.rangePx - travelledPx;
    if (rangeLeft <= 0) {
      return { projectile: null, hitEnemyId: null, blockedByWall: false };
    }

    const step = Math.min(PROJECTILE_MAX_SUBSTEP_PX, remainingPx, rangeLeft);
    const nextX = x + dirX * step;
    const nextY = y + dirY * step;

    if (
      environment.obstacles.some((obstacle) =>
        circleIntersectsRect({ x: nextX, y: nextY }, environment.radiusPx, obstacle),
      )
    ) {
      return { projectile: null, hitEnemyId: null, blockedByWall: true };
    }

    const hit = environment.targets.find(
      (target) =>
        Math.hypot(target.x - nextX, target.y - nextY) <=
        environment.targetRadiusPx + environment.radiusPx,
    );
    if (hit !== undefined) {
      return { projectile: null, hitEnemyId: hit.id, blockedByWall: false };
    }

    x = nextX;
    y = nextY;
    travelledPx += step;
    remainingPx -= step;
  }

  if (travelledPx >= environment.rangePx - 1e-9) {
    return { projectile: null, hitEnemyId: null, blockedByWall: false };
  }

  return {
    projectile: { ...projectile, x, y, travelledPx },
    hitEnemyId: null,
    blockedByWall: false,
  };
}
