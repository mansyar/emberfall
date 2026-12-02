import { describe, expect, it } from 'vitest';

import {
  advanceProjectile,
  type Projectile,
  type ProjectileEnvironment,
} from '../../client/src/game/projectiles.ts';

function shot(overrides: Partial<Projectile> = {}): Projectile {
  return { uid: 1, seq: 1, x: 0, y: 0, aim: 0, travelledPx: 0, hits: [], ...overrides };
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
});
