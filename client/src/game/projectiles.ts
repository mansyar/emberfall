/**
 * Local weapon projectiles (FR-5, FR-6).
 *
 * The client owns projectile motion; the server owns enemy HP, so a hit is a
 * report. Steps are capped at 8 px so a fast bullet cannot tunnel through a
 * wall or a body between frames. `pierce` is the number of extra bodies a shot
 * may pass through before it stops; each body is reported at most once. Every
 * projectile carries its own weapon parameters so a mid-flight swap cannot
 * change a bolt already in the air.
 */
import { circleIntersectsRect, type Rect } from '@emberfall/shared';

export const PROJECTILE_MAX_SUBSTEP_PX = 8;

/** Weapon values captured at fire time and carried by every pellet. */
export interface ProjectileWeaponParams {
  readonly weaponId: string;
  readonly speedPxPerSec: number;
  readonly rangePx: number;
  readonly radiusPx: number;
  readonly damage: number;
  readonly pierce: number;
  /** Captured at fire time so a loadout swap mid-flight cannot change a crit. */
  readonly critChance?: number;
  readonly critMultiplier?: number;
}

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
  /** Never re-read from the live loadout: a mid-flight swap cannot change it. */
  readonly weapon: ProjectileWeaponParams;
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

/** Stepping sees only the projectile's own weapon, never the live loadout. */
export function projectileEnvironment(
  weapon: ProjectileWeaponParams,
  obstacles: readonly Rect[],
  targets: readonly ProjectileTarget[],
): ProjectileEnvironment {
  return {
    obstacles,
    targets,
    radiusPx: weapon.radiusPx,
    speedPxPerSec: weapon.speedPxPerSec,
    rangePx: weapon.rangePx,
    pierce: weapon.pierce,
  };
}

/**
 * Evenly fans `pellets` shots across `spreadDeg`, centred on `aimRad`. One
 * pellet always flies straight at the aim point; the fan is inclusive at both
 * ends so the Scattergun's six pellets land on -15..+15 degrees.
 */
export function pelletAngles(
  aimRad: number,
  pellets: number,
  spreadDeg: number,
): readonly number[] {
  const count = Math.max(1, Math.floor(pellets));
  if (count === 1) {
    return [aimRad];
  }
  const spreadRad = (Math.max(0, spreadDeg) * Math.PI) / 180;
  const startRad = aimRad - spreadRad / 2;
  const stepRad = spreadRad / (count - 1);
  return Array.from({ length: count }, (_, index) => startRad + stepRad * index);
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
