/**
 * Local pistol projectiles (FR-5, FR-6).
 *
 * The client owns projectile motion; the server owns enemy HP, so a hit is a
 * report. Steps are capped at 8 px so a fast bullet cannot tunnel through a
 * wall or a body between frames. `pierce` is the number of extra bodies a shot
 * may pass through before it stops; each body is reported at most once.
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
  /** Enemy ids already struck; a piercing shot never reports a body twice. */
  readonly hits: readonly number[];
}

export interface ProjectileTarget {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

export interface ProjectileEnvironment {
  readonly obstacles: readonly Rect[];
  readonly targets: readonly ProjectileTarget[];
  readonly radiusPx: number;
  readonly speedPxPerSec: number;
  readonly rangePx: number;
  /** Extra bodies the shot may pass through; 0 stops at the first hit. */
  readonly pierce: number;
}

export interface ProjectileStep {
  /** The surviving projectile, or null when it hit its limit, expired, or was blocked. */
  readonly projectile: Projectile | null;
  /** Every body newly reached this step, nearest first, each reported once. */
  readonly hitEnemyIds: readonly number[];
  readonly blockedByWall: boolean;
}

/**
 * Advances one projectile by `dtMs`. Obstacles are checked before enemy bodies,
 * so an enemy standing in a wall cannot be hit through it.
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
  const hits = [...projectile.hits];
  const newHits: number[] = [];
  const maxHits = Math.max(0, Math.floor(environment.pierce)) + 1;

  while (remainingPx > 0) {
    const rangeLeft = environment.rangePx - travelledPx;
    if (rangeLeft <= 0) {
      return { projectile: null, hitEnemyIds: newHits, blockedByWall: false };
    }

    const step = Math.min(PROJECTILE_MAX_SUBSTEP_PX, remainingPx, rangeLeft);
    const nextX = x + dirX * step;
    const nextY = y + dirY * step;

    if (
      environment.obstacles.some((obstacle) =>
        circleIntersectsRect({ x: nextX, y: nextY }, environment.radiusPx, obstacle),
      )
    ) {
      return { projectile: null, hitEnemyIds: newHits, blockedByWall: true };
    }

    const reached = environment.targets
      .filter(
        (target) =>
          !hits.includes(target.id) &&
          Math.hypot(target.x - nextX, target.y - nextY) <= target.radiusPx + environment.radiusPx,
      )
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    for (const target of reached) {
      if (hits.length >= maxHits) {
        break;
      }
      hits.push(target.id);
      newHits.push(target.id);
    }
    if (hits.length >= maxHits) {
      return { projectile: null, hitEnemyIds: newHits, blockedByWall: false };
    }

    x = nextX;
    y = nextY;
    travelledPx += step;
    remainingPx -= step;
  }

  if (travelledPx >= environment.rangePx - 1e-9) {
    return { projectile: null, hitEnemyIds: newHits, blockedByWall: false };
  }

  return {
    projectile: { ...projectile, x, y, travelledPx, hits },
    hitEnemyIds: newHits,
    blockedByWall: false,
  };
}
