import { describe, expect, it } from 'vitest';

import { PISTOL, SHADE } from '@emberfall/content';
import { createRng } from '@emberfall/shared';

import {
  HIT_RATE_LIMIT,
  HIT_RATE_WINDOW_MS,
  SHOT_ORIGIN_TOLERANCE_PX,
  acceptHit,
  clampShotOrigin,
  createWorld,
  ensurePlayer,
  registerShot,
  type EnemyState,
  type WorldState,
} from '../../server/src/sim/world.ts';

const SHOOTER = 'shooter';
const SHADE_ID = 1;

function worldWithShade(overrides: Partial<EnemyState> = {}): {
  world: WorldState;
  enemy: EnemyState;
} {
  const world = createWorld(createRng(1));
  ensurePlayer(world, SHOOTER);
  const enemy: EnemyState = {
    id: SHADE_ID,
    kind: SHADE.kind,
    x: 100,
    y: 300,
    hp: SHADE.hp,
    maxHp: SHADE.hp,
    behavior: SHADE.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    ...overrides,
  };
  world.enemies = [enemy];
  return { world, enemy };
}

function hitAt(
  world: WorldState,
  enemy: EnemyState,
  nowMs: number,
  damage = PISTOL.damage,
  from = { x: enemy.x, y: enemy.y },
) {
  return acceptHit(world, SHOOTER, enemy.id, damage, from, nowMs);
}

describe('registerShot', () => {
  it('accepts a strictly increasing sequence, including a first shot above one', () => {
    const world = createWorld(createRng(1));

    expect(registerShot(world, 'p1', 42)).toBe(true);
    expect(registerShot(world, 'p1', 43)).toBe(true);
    expect(registerShot(world, 'p1', 90)).toBe(true);
    expect(world.shotSeq.get('p1')).toBe(90);
  });

  it('rejects equal, lower, and non-positive or non-integer sequences', () => {
    const world = createWorld(createRng(1));

    expect(registerShot(world, 'p1', 4)).toBe(true);
    expect(registerShot(world, 'p1', 4)).toBe(false);
    expect(registerShot(world, 'p1', 3)).toBe(false);
    expect(registerShot(world, 'p1', 0)).toBe(false);
    expect(registerShot(world, 'p1', -1)).toBe(false);
    expect(registerShot(world, 'p1', 1.5)).toBe(false);
    expect(registerShot(world, 'p1', Number.NaN)).toBe(false);

    expect(world.shotSeq.get('p1')).toBe(4);
    expect(registerShot(world, 'p1', 5)).toBe(true);
  });

  it('tracks sequence numbers per player', () => {
    const world = createWorld(createRng(1));

    expect(registerShot(world, 'p1', 10)).toBe(true);
    expect(registerShot(world, 'p2', 1)).toBe(true);
    expect(registerShot(world, 'p2', 2)).toBe(true);
    expect(world.shotSeq.get('p1')).toBe(10);
    expect(world.shotSeq.get('p2')).toBe(2);
  });
});

describe('clampShotOrigin', () => {
  const avatar = { x: 100, y: 100 };

  it('keeps an origin inside the tolerance', () => {
    const inside = { x: avatar.x + 40, y: avatar.y };

    expect(clampShotOrigin(inside, avatar)).toEqual(inside);
    expect(SHOT_ORIGIN_TOLERANCE_PX).toBe(64);
  });

  it('falls back to the avatar just outside the tolerance', () => {
    expect(clampShotOrigin({ x: avatar.x + 65, y: avatar.y }, avatar)).toEqual(avatar);
  });

  it('falls back to the avatar for a non-finite coordinate', () => {
    expect(clampShotOrigin({ x: Number.NaN, y: avatar.y }, avatar)).toEqual(avatar);
    expect(clampShotOrigin({ x: avatar.x, y: Number.POSITIVE_INFINITY }, avatar)).toEqual(avatar);
  });
});

describe('acceptHit', () => {
  it('applies pistol damage until the Shade dies and counts the kill once', () => {
    const { world, enemy } = worldWithShade();

    const first = hitAt(world, enemy, 0);
    expect(first).toEqual({
      accepted: true,
      enemyHp: SHADE.hp - PISTOL.damage,
      killed: false,
    });

    const second = hitAt(world, enemy, 100);
    expect(second).toEqual({
      accepted: true,
      enemyHp: SHADE.hp - 2 * PISTOL.damage,
      killed: false,
    });

    const third = hitAt(world, enemy, 200);
    expect(third).toEqual({ accepted: true, enemyHp: 0, killed: true });

    expect(world.enemies).toHaveLength(0);
    expect(world.players.get(SHOOTER)?.kills).toBe(1);

    const fourth = hitAt(world, enemy, 300);
    expect(fourth).toEqual({ accepted: false, reason: 'no_enemy', enemyHp: 0 });
    expect(world.players.get(SHOOTER)?.kills).toBe(1);
  });

  it('rejects damage above the pistol cap without touching HP', () => {
    const { world, enemy } = worldWithShade();

    const outcome = hitAt(world, enemy, 0, PISTOL.damage + 1);

    expect(outcome).toEqual({ accepted: false, reason: 'damage', enemyHp: SHADE.hp });
    expect(enemy.hp).toBe(SHADE.hp);
    expect(world.hitTimes.get(SHOOTER)).toEqual([]);
  });

  it('rejects zero and non-finite damage without touching HP', () => {
    const { world, enemy } = worldWithShade();

    expect(hitAt(world, enemy, 0, 0)).toEqual({
      accepted: false,
      reason: 'damage',
      enemyHp: SHADE.hp,
    });
    expect(hitAt(world, enemy, 10, Number.NaN)).toEqual({
      accepted: false,
      reason: 'damage',
      enemyHp: SHADE.hp,
    });
    expect(enemy.hp).toBe(SHADE.hp);
  });

  it('rejects an enemy just outside pistol range and accepts the edge', () => {
    const { world, enemy } = worldWithShade({ x: 0, y: 0 });
    const limit = PISTOL.range + PISTOL.projectileRadius + SHADE.radius;

    const far = acceptHit(world, SHOOTER, enemy.id, PISTOL.damage, { x: limit + 1, y: 0 }, 0);
    expect(far).toEqual({ accepted: false, reason: 'range', enemyHp: SHADE.hp });
    expect(enemy.hp).toBe(SHADE.hp);

    const edge = acceptHit(world, SHOOTER, enemy.id, PISTOL.damage, { x: limit, y: 0 }, 50);
    expect(edge).toEqual({
      accepted: true,
      enemyHp: SHADE.hp - PISTOL.damage,
      killed: false,
    });
  });

  it('accepts five hits in a rolling second and rejects the rest', () => {
    const { world, enemy } = worldWithShade({ hp: 100 });

    const accepted: number[] = [];
    let rejected = 0;
    for (let report = 0; report < 9; report += 1) {
      const outcome = hitAt(world, enemy, report * 50);
      if (outcome.accepted) {
        accepted.push(outcome.enemyHp);
      } else {
        expect(outcome.reason).toBe('rate');
        rejected += 1;
      }
    }

    expect(accepted).toHaveLength(HIT_RATE_LIMIT);
    expect(rejected).toBe(4);
    expect(enemy.hp).toBe(100 - HIT_RATE_LIMIT * PISTOL.damage);
    expect(world.hitTimes.get(SHOOTER)).toHaveLength(HIT_RATE_LIMIT);
  });

  it('lets the oldest accepted hit fall out of the rolling window', () => {
    const { world, enemy } = worldWithShade({ hp: 100 });

    for (let report = 0; report < HIT_RATE_LIMIT; report += 1) {
      expect(hitAt(world, enemy, report * 50).accepted).toBe(true);
    }
    expect(hitAt(world, enemy, HIT_RATE_WINDOW_MS - 1).accepted).toBe(false);

    expect(hitAt(world, enemy, HIT_RATE_WINDOW_MS).accepted).toBe(true);
    expect(world.hitTimes.get(SHOOTER)).toHaveLength(HIT_RATE_LIMIT);
  });

  it('rejects a downed shooter and an unknown shooter', () => {
    const { world, enemy } = worldWithShade();
    const shooter = ensurePlayer(world, SHOOTER);
    shooter.hp = 0;
    shooter.downed = true;

    expect(hitAt(world, enemy, 0)).toEqual({
      accepted: false,
      reason: 'downed',
      enemyHp: SHADE.hp,
    });
    expect(
      acceptHit(world, 'ghost', enemy.id, PISTOL.damage, { x: enemy.x, y: enemy.y }, 10),
    ).toEqual({ accepted: false, reason: 'downed', enemyHp: SHADE.hp });
    expect(enemy.hp).toBe(SHADE.hp);
  });

  it('reports zero enemy HP for an unknown enemy', () => {
    const { world } = worldWithShade();

    expect(acceptHit(world, SHOOTER, 999, PISTOL.damage, { x: 100, y: 300 }, 0)).toEqual({
      accepted: false,
      reason: 'no_enemy',
      enemyHp: 0,
    });
  });
});

describe('shot-origin range', () => {
  it('measures from the accepted shot origin instead of the avatar', () => {
    const { world, enemy } = worldWithShade();
    const avatar = { x: enemy.x + 600, y: enemy.y };

    expect(registerShot(world, SHOOTER, 1, { x: enemy.x - 100, y: enemy.y })).toBe(true);

    expect(acceptHit(world, SHOOTER, enemy.id, PISTOL.damage, avatar, 0, 1)).toEqual({
      accepted: true,
      enemyHp: SHADE.hp - PISTOL.damage,
      killed: false,
    });
  });

  it('falls back to the avatar when no shot was recorded', () => {
    const { world, enemy } = worldWithShade();
    const avatar = { x: enemy.x + 600, y: enemy.y };

    expect(acceptHit(world, SHOOTER, enemy.id, PISTOL.damage, avatar, 0, 1)).toEqual({
      accepted: false,
      reason: 'range',
      enemyHp: SHADE.hp,
    });
  });

  it('falls back to the avatar when the hit sequence has no shot', () => {
    const { world, enemy } = worldWithShade();
    const avatar = { x: enemy.x + 600, y: enemy.y };

    expect(registerShot(world, SHOOTER, 5, { x: enemy.x - 100, y: enemy.y })).toBe(true);

    expect(acceptHit(world, SHOOTER, enemy.id, PISTOL.damage, avatar, 0, 6)).toEqual({
      accepted: false,
      reason: 'range',
      enemyHp: SHADE.hp,
    });
  });

  it('drops origins older than the bounded history', () => {
    const { world, enemy } = worldWithShade();
    const avatar = { x: enemy.x + 600, y: enemy.y };

    expect(registerShot(world, SHOOTER, 1, { x: enemy.x - 100, y: enemy.y })).toBe(true);
    for (let seq = 2; seq <= 17; seq += 1) {
      expect(registerShot(world, SHOOTER, seq, { x: enemy.x - 100, y: enemy.y })).toBe(true);
    }

    expect(acceptHit(world, SHOOTER, enemy.id, PISTOL.damage, avatar, 0, 1)).toEqual({
      accepted: false,
      reason: 'range',
      enemyHp: SHADE.hp,
    });
  });
});
