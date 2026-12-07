import { NEEDLE } from '@emberfall/content';
import { describe, expect, it } from 'vitest';

import {
  advanceProjectile,
  projectileEnvironment,
  type Projectile,
  type ProjectileEnvironment,
  type ProjectileTarget,
  type ProjectileWeaponParams,
} from '../../client/src/game/projectiles.ts';

const pistol: ProjectileWeaponParams = {
  weaponId: 'ember_pistol',
  speedPxPerSec: 600,
  rangePx: 520,
  radiusPx: 3,
  damage: 8,
  pierce: 0,
};

function shot(overrides: Partial<Projectile> = {}): Projectile {
  return {
    uid: 1,
    seq: 1,
    x: 0,
    y: 0,
    aim: 0,
    travelledPx: 0,
    hits: [],
    weapon: pistol,
    ...overrides,
  };
}

function target(id: number, x: number, y = 0, radiusPx = 10): ProjectileTarget {
  return { id, x, y, radiusPx };
}

function environment(overrides: Partial<ProjectileEnvironment> = {}): ProjectileEnvironment {
  return {
    obstacles: [],
    targets: [],
    radiusPx: 3,
    speedPxPerSec: 600,
    rangePx: 520,
    pierce: 0,
    ...overrides,
  };
}

describe('piercing shots', () => {
  it('pierce 1 hits two bodies once each and stops at the third', () => {
    const step = advanceProjectile(
      shot(),
      1000,
      environment({
        pierce: 1,
        targets: [target(2, 40), target(3, 60), target(4, 80)],
      }),
    );

    expect(step.hitEnemyIds).toEqual([2, 3]);
    expect(step.projectile).toBeNull();
    expect(step.blockedByWall).toBe(false);
  });

  it('keeps prior hits across frames and never reports a body twice', () => {
    const first = advanceProjectile(
      shot(),
      100,
      environment({ pierce: 3, targets: [target(2, 40), target(3, 100)] }),
    );
    expect(first.hitEnemyIds).toEqual([2]);
    expect(first.projectile?.hits).toEqual([2]);

    const second = advanceProjectile(
      first.projectile ?? shot(),
      100,
      environment({ pierce: 3, targets: [target(2, 40), target(3, 100)] }),
    );
    expect(second.hitEnemyIds).toEqual([3]);
    expect(second.projectile?.hits).toEqual([2, 3]);
  });

  it('a wall stops the shot even with pierce to spare', () => {
    const step = advanceProjectile(
      shot(),
      1000,
      environment({
        pierce: 5,
        obstacles: [{ x: 95, y: -20, width: 10, height: 40 }],
        targets: [target(2, 40), target(3, 200)],
      }),
    );

    expect(step.hitEnemyIds).toEqual([2]);
    expect(step.projectile).toBeNull();
    expect(step.blockedByWall).toBe(true);
  });

  it('uses each target radius, so a wide Brute is easier to clip', () => {
    const missed = advanceProjectile(
      shot(),
      100,
      environment({ pierce: 1, targets: [target(2, 40, 16, 10)] }),
    );
    expect(missed.hitEnemyIds).toEqual([]);

    const clipped = advanceProjectile(
      shot(),
      100,
      environment({ pierce: 1, targets: [target(2, 40, 16, 14)] }),
    );
    expect(clipped.hitEnemyIds).toEqual([2]);
    expect(clipped.projectile).not.toBeNull();
  });

  it('the Needle Bow carries its own pierce and range into a long step', () => {
    const needle: ProjectileWeaponParams = {
      weaponId: NEEDLE.id,
      speedPxPerSec: NEEDLE.projectileSpeed,
      rangePx: NEEDLE.range,
      radiusPx: NEEDLE.projectileRadius,
      damage: NEEDLE.damage,
      pierce: NEEDLE.basePierce,
    };
    const step = advanceProjectile(
      shot({ weapon: needle }),
      1000,
      projectileEnvironment(needle, [], [target(2, 40), target(3, 160), target(4, 300)]),
    );

    expect(step.hitEnemyIds).toEqual([2, 3, 4]);
    expect(step.projectile).toBeNull();

    const unobstructed = advanceProjectile(
      shot({ weapon: needle }),
      1000,
      projectileEnvironment(needle, [], []),
    );
    expect(unobstructed.projectile).toBeNull();
  });
});
