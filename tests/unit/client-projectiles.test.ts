import { describe, expect, it } from 'vitest';

import {
  advanceProjectile,
  pelletAngles,
  projectileEnvironment,
  type Projectile,
  type ProjectileEnvironment,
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

describe('client projectiles', () => {
  it('travels 600 px/s over 100 ms', () => {
    const step = advanceProjectile(shot(), 100, environment());

    expect(step.projectile).not.toBeNull();
    expect(step.projectile?.x).toBeCloseTo(60);
    expect(step.projectile?.y).toBeCloseTo(0);
    expect(step.projectile?.travelledPx).toBeCloseTo(60);
  });

  it('stops at a wall without reporting a hit', () => {
    const step = advanceProjectile(
      shot(),
      100,
      environment({ obstacles: [{ x: 30, y: -20, width: 10, height: 40 }] }),
    );

    expect(step.projectile).toBeNull();
    expect(step.hitEnemyIds).toEqual([]);
    expect(step.blockedByWall).toBe(true);
  });

  it('reports only the first enemy hit and stops the projectile', () => {
    const step = advanceProjectile(
      shot(),
      100,
      environment({
        targets: [
          { id: 2, x: 40, y: 0, radiusPx: 10 },
          { id: 3, x: 60, y: 0, radiusPx: 10 },
        ],
      }),
    );

    expect(step.projectile).toBeNull();
    expect(step.hitEnemyIds).toEqual([2]);
    expect(step.blockedByWall).toBe(false);
  });

  it('expires at 520 px of travel', () => {
    const step = advanceProjectile(shot(), 1000, environment());

    expect(step.projectile).toBeNull();
    expect(step.hitEnemyIds).toEqual([]);
    expect(step.blockedByWall).toBe(false);
  });

  it('cannot tunnel through a body across a long step', () => {
    const step = advanceProjectile(
      shot(),
      1000,
      environment({ targets: [{ id: 5, x: 300, y: 0, radiusPx: 10 }] }),
    );

    expect(step.hitEnemyIds).toEqual([5]);
    expect(step.projectile).toBeNull();
  });

  it('cannot tunnel through a thin wall across a long step', () => {
    const step = advanceProjectile(
      shot(),
      1000,
      environment({ obstacles: [{ x: 300, y: -20, width: 4, height: 40 }] }),
    );

    expect(step.projectile).toBeNull();
    expect(step.blockedByWall).toBe(true);
    expect(step.hitEnemyIds).toEqual([]);
  });

  it('fires a single pellet straight at the aim', () => {
    expect(pelletAngles(1.25, 1, 30)).toEqual([1.25]);
  });

  it('fans six pellets evenly across the spread, centred on the aim', () => {
    const angles = pelletAngles(0, 6, 30);
    expect(angles).toHaveLength(6);
    expect(angles[0]).toBeCloseTo(-Math.PI / 12);
    expect(angles[5]).toBeCloseTo(Math.PI / 12);
    expect(angles[2]).toBeCloseTo(-Math.PI / 60);
    expect(angles[3]).toBeCloseTo(Math.PI / 60);
    const gaps = angles.slice(1).map((angle, index) => angle - (angles[index] ?? 0));
    for (const gap of gaps) {
      expect(gap).toBeCloseTo(Math.PI / 30);
    }
  });

  it('steps with the projectile weapon, not the live loadout', () => {
    const scatter: ProjectileWeaponParams = {
      weaponId: 'scatter',
      speedPxPerSec: 560,
      rangePx: 260,
      radiusPx: 2.5,
      damage: 5,
      pierce: 0,
    };
    const step = advanceProjectile(
      shot({ aim: 0, weapon: scatter }),
      100,
      projectileEnvironment(scatter, [], [{ id: 4, x: 120, y: 0, radiusPx: 10 }]),
    );
    expect(step.projectile?.x).toBeCloseTo(56);
    expect(step.projectile?.weapon.weaponId).toBe('scatter');
    expect(step.hitEnemyIds).toEqual([]);

    const expired = advanceProjectile(
      shot({ aim: 0, weapon: scatter }),
      1000,
      projectileEnvironment(scatter, [], []),
    );
    expect(expired.projectile).toBeNull();
  });
});
