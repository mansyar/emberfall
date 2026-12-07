/**
 * Phase 4: server-side cone resolution and chain-spark jump resolution.
 *
 * Verifies FR-5/FR-7 geometry, damage multipliers, Burn, per-tick rate guard,
 * and HitResult payloads. These tests are the contract for the implementation.
 */
import { describe, expect, it } from 'vitest';
import { CHAIN_SPARK, EMBER_PISTOL, FLAME_WAND, SHADE, WARDEN } from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_STATE,
  NIGHT_PHASE,
  createRng,
  encodeMessage,
  type Vec2,
} from '@emberfall/shared';
import {
  acceptHit,
  createWorld,
  ensurePlayer,
  registerShot,
  resolveConeShot,
  restartRun,
} from '../../server/src/sim/world.ts';
import { spawnBoss } from '../../server/src/sim/boss.ts';
import type { EnemyState, WorldState } from '../../server/src/sim/world-types.ts';

const SHOOTER = 'cone-shooter';

function enemy(id: number, x: number, y: number, overrides: Partial<EnemyState> = {}): EnemyState {
  return {
    id,
    kind: SHADE.kind,
    x,
    y,
    hp: 1000,
    maxHp: 1000,
    behavior: SHADE.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
    ...overrides,
  };
}

function worldWithShooter(
  weaponId: string = FLAME_WAND.id,
  loadout: Record<string, number> = {},
): { world: WorldState; shooter: ReturnType<typeof ensurePlayer> } {
  const world = createWorld(createRng(7));
  const shooter = ensurePlayer(world, SHOOTER);
  shooter.weaponId = weaponId;
  shooter.loadout = loadout;
  shooter.lastPosition = { x: 640, y: 300 };
  world.phase = NIGHT_PHASE.night;
  return { world, shooter };
}

function coneHits(world: WorldState, aim: number, nowMs: number, origin?: Vec2) {
  return resolveConeShot(world, SHOOTER, origin ?? { x: 640, y: 300 }, aim, nowMs);
}

describe('resolveConeShot (FR-5 / AC-5)', () => {
  it('hits targets inside range and the 50 degree cone, misses those behind or out of range', () => {
    const { world } = worldWithShooter();
    const front = enemy(1, 740, 300);
    const behind = enemy(2, 540, 300);
    const aside = enemy(3, 640, 190);
    const far = enemy(4, 900, 300);
    world.enemies.push(front, behind, aside, far);

    const result = coneHits(world, 0, 0);
    expect(result.accepted).toBe(true);
    expect(result.hits.map((hit) => hit.enemyId)).toEqual([1]);
    expect(result.hits[0]?.outcome).toEqual({ accepted: true, enemyHp: 997, killed: false });
    expect(front.hp).toBe(997);
    expect(behind.hp).toBe(1000);
    expect(aside.hp).toBe(1000);
    expect(far.hp).toBe(1000);
  });

  it('hits the next enemy after a lethal hit removes the first one from the cone', () => {
    const { world } = worldWithShooter();
    const first = enemy(1, 700, 300, { hp: 3, maxHp: 3 });
    const second = enemy(2, 740, 300, { hp: 3, maxHp: 3 });
    world.enemies.push(first, second);

    const result = coneHits(world, 0, 0);
    expect(result.hits.map((hit) => hit.enemyId)).toEqual([1, 2]);
    expect(result.hits.map((hit) => (hit.outcome.accepted ? hit.outcome.killed : false))).toEqual([
      true,
      true,
    ]);
    expect(world.enemies).toEqual([]);
  });

  it('accounts for target radius when grazing the cone edge and the range boundary', () => {
    const { world } = worldWithShooter();
    const graze = enemy(1, 740, 263);
    const outOfRange = enemy(2, 835, 300);
    world.enemies.push(graze, outOfRange);
    const result = coneHits(world, 0, 0);
    expect(result.hits.map((hit) => hit.enemyId)).toEqual([1]);
  });

  it('clamps a forged origin to the shooter position', () => {
    const { world } = worldWithShooter();
    world.enemies.push(enemy(1, 740, 300));
    const result = coneHits(world, 0, 0, { x: 10_000, y: 10_000 });
    expect(result.hits.map((hit) => hit.enemyId)).toEqual([1]);
  });

  it('applies outside-light and Last Ember multipliers to direct damage', () => {
    const { world, shooter } = worldWithShooter(FLAME_WAND.id, { night_eyes: 1 });
    shooter.lastPosition = { x: 10, y: 10 };
    world.lightRadius = 50;
    const first = enemy(1, 100, 10);
    world.enemies.push(first);
    coneHits(world, 0, 0);
    expect(first.hp).toBeCloseTo(1000 - 3 * 1.1);

    const { world: secondWorld } = worldWithShooter();
    ensurePlayer(secondWorld, 'downed-1').downed = true;
    ensurePlayer(secondWorld, 'downed-2').downed = true;
    const second = enemy(2, 740, 300);
    secondWorld.enemies.push(second);
    coneHits(secondWorld, 0, 0);
    expect(second.hp).toBeCloseTo(1000 - 3 * 1.25);
  });

  it('applies Burn to surviving cone targets', () => {
    const { world } = worldWithShooter();
    const target = enemy(1, 740, 300);
    world.enemies.push(target);
    coneHits(world, 0, 0);
    expect(target.burn).toBeDefined();
    expect(target.burn?.dps).toBe(3);
    expect(target.burn?.applierId).toBe(SHOOTER);
  });

  it('respects an active Warden Shield Wall from the registered shot origin', () => {
    const { world, shooter } = worldWithShooter();
    const boss = spawnBoss(world, WARDEN, 0);
    expect(boss).not.toBeNull();
    if (boss === null) return;
    boss.state = BOSS_STATE.active;
    boss.shieldUp = true;
    boss.attackKind = BOSS_ATTACK_KIND.wall;
    boss.facingRad = 0;
    boss.attackStartedAtMs = 0;
    boss.attackImpactMs = 3000;
    world.simTimeMs = 1000;
    boss.x = 740;
    boss.y = 300;
    shooter.lastPosition = { x: 840, y: 300 };
    registerShot(world, SHOOTER, 9, { x: 840, y: 300 });

    const blocked = resolveConeShot(world, SHOOTER, { x: 840, y: 300 }, Math.PI, 0);
    expect(blocked.hits).toEqual([
      { enemyId: boss.id, outcome: { accepted: false, reason: 'shield', enemyHp: boss.hp } },
    ]);

    shooter.lastPosition = { x: 640, y: 300 };
    const open = coneHits(world, 0, 1000);
    expect(open.hits[0]?.outcome.accepted).toBe(true);
  });

  it('throttles forged cone bursts with a fire-rate guard that includes the light bonus', () => {
    const { world } = worldWithShooter();
    world.enemies.push(enemy(1, 740, 300));
    expect(coneHits(world, 0, 0).accepted).toBe(true);
    expect(coneHits(world, 0, 50)).toMatchObject({ accepted: false, reason: 'rate' });
    expect(coneHits(world, 0, 122).accepted).toBe(true);
  });

  it('clears the cone rate guard when the run restarts', () => {
    const { world } = worldWithShooter();
    expect(coneHits(world, 0, 0).accepted).toBe(true);
    expect(coneHits(world, 0, 50).reason).toBe('rate');

    restartRun(world, [{ id: SHOOTER, x: 640, y: 300 }]);
    expect(world.coneLastTickAtMs.size).toBe(0);
    const shooter = ensurePlayer(world, SHOOTER);
    shooter.weaponId = FLAME_WAND.id;
    shooter.lastPosition = { x: 640, y: 300 };
    expect(coneHits(world, 0, 50).accepted).toBe(true);
  });

  it('rejects cone ticks from downed shooters and outside night', () => {
    const { world, shooter } = worldWithShooter();
    shooter.downed = true;
    expect(coneHits(world, 0, 0).reason).toBe('downed');
    shooter.downed = false;
    world.phase = NIGHT_PHASE.dawn;
    expect(coneHits(world, 0, 0).reason).toBe('phase');
  });
});

describe('chain spark jumps (FR-7 / AC-7)', () => {
  function chainWorld(loadout: Record<string, number> = {}) {
    const context = worldWithShooter(CHAIN_SPARK.id, loadout);
    context.shooter.lastPosition = { x: 640, y: 300 };
    return context;
  }

  function primaryHit(
    world: WorldState,
    target: { x: number; y: number; id: number },
    nowMs: number,
    seq = 1,
  ) {
    return acceptHit(world, SHOOTER, target.id, 10, { x: 640, y: 300 }, nowMs, seq);
  }

  it('rejects a client-reported hit while holding a Flame Wand', () => {
    const { world } = worldWithShooter(FLAME_WAND.id);
    const target = enemy(1, 740, 300);
    world.enemies.push(target);

    const result = acceptHit(world, SHOOTER, target.id, 3, { x: 640, y: 300 }, 0, 1);
    expect(result).toEqual({ accepted: false, reason: 'weapon', enemyHp: 1000 });
    expect(target.hp).toBe(1000);
    expect(target.burn).toBeNull();
  });

  it('rejects a second primary Chain Spark hit on the same sequence', () => {
    const { world } = chainWorld({ through_and_through: 1 });
    const primary = enemy(1, 740, 300);
    const other = enemy(2, 1100, 300);
    world.enemies.push(primary, other);
    expect(primaryHit(world, primary, 0)).toMatchObject({ accepted: true });

    const forged = acceptHit(world, SHOOTER, other.id, 10, { x: 640, y: 300 }, 0, 1);
    expect(forged).toEqual({ accepted: false, reason: 'pierce', enemyHp: 1000 });
    expect(other.hp).toBe(1000);
  });

  it('encodes the chain arc when the hit sequence is zero or omitted', () => {
    const encodedSeq = (seq?: number): number => {
      const { world } = chainWorld();
      const primary = enemy(1, 740, 300);
      const neighbour = enemy(2, 830, 300);
      world.enemies.push(primary, neighbour);
      const outcome = acceptHit(world, SHOOTER, primary.id, 10, { x: 640, y: 300 }, 0, seq);
      const arc = outcome.chainArc;
      expect(arc).toBeDefined();
      if (arc === undefined) {
        throw new Error('Expected a chain arc');
      }
      expect(() => encodeMessage(arc)).not.toThrow();
      return arc.seq;
    };

    expect(encodedSeq(0)).toBe(1);
    expect(encodedSeq()).toBe(1);
  });

  it('jumps to the nearest unvisited enemies and emits an ordered two-point-or-more arc', () => {
    const { world } = chainWorld();
    const primary = enemy(1, 740, 300);
    const first = enemy(2, 840, 300);
    const second = enemy(3, 940, 300);
    const far = enemy(4, 1200, 300);
    world.enemies.push(primary, first, second, far);

    const result = primaryHit(world, primary, 0);
    expect(result.accepted).toBe(true);
    expect(result.chainHits).toHaveLength(2);
    expect(result.chainHits?.map((hit) => hit.enemyId)).toEqual([2, 3]);
    expect(result.chainArc?.points).toEqual([
      { x: 740, y: 300 },
      { x: 840, y: 300 },
      { x: 940, y: 300 },
    ]);
    expect(first.hp).toBe(990);
    expect(second.hp).toBe(990);
    expect(far.hp).toBe(1000);
  });

  it('breaks distance ties by lowest enemy id and honours the hop cap', () => {
    const { world } = chainWorld();
    const primary = enemy(1, 740, 300);
    const higherId = enemy(5, 830, 300);
    const lowerId = enemy(2, 830, 300);
    world.enemies.push(primary, higherId, lowerId);
    const result = primaryHit(world, primary, 0);
    expect(result.chainHits?.map((hit) => hit.enemyId)).toEqual([2, 5]);

    const { world: cappedWorld } = chainWorld();
    const root = enemy(1, 740, 300);
    cappedWorld.enemies.push(root);
    for (let index = 2; index <= 8; index += 1) {
      cappedWorld.enemies.push(enemy(index, 740 + index * 60, 300));
    }
    const capped = primaryHit(cappedWorld, root, 0);
    expect(capped.chainHits).toHaveLength(2);
    expect(capped.chainArc?.points).toHaveLength(3);
  });

  it('adds an extra hop for Through and Through', () => {
    const { world } = chainWorld({ through_and_through: 1 });
    const primary = enemy(1, 740, 300);
    world.enemies.push(primary);
    for (let index = 2; index <= 5; index += 1) {
      world.enemies.push(enemy(index, 740 + index * 60, 300));
    }
    const result = primaryHit(world, primary, 0);
    expect(result.chainHits).toHaveLength(3);
  });

  it('preserves the primary kill position as the first arc point', () => {
    const { world } = chainWorld();
    const primary = enemy(1, 740, 300, { hp: 10, maxHp: 10 });
    const neighbour = enemy(2, 800, 300);
    world.enemies.push(primary, neighbour);
    const result = primaryHit(world, primary, 0);
    expect(result).toMatchObject({ accepted: true, killed: true });
    expect(result.chainArc?.points[0]).toEqual({ x: 740, y: 300 });
    expect(result.chainHits?.map((hit) => hit.enemyId)).toEqual([2]);
  });

  it('suppresses degenerate arcs when there are no neighbours', () => {
    const { world } = chainWorld();
    const primary = enemy(1, 740, 300);
    world.enemies.push(primary);
    const result = primaryHit(world, primary, 0);
    expect(result.chainHits).toEqual([]);
    expect(result.chainArc).toBeUndefined();
  });

  it('applies Kindling Burn to jumped targets and honours boss weak points', () => {
    const { world } = chainWorld({ kindling: 1 });
    const primary = enemy(1, 740, 300);
    const neighbour = enemy(2, 830, 300);
    world.enemies.push(primary, neighbour);
    const boss = spawnBoss(world, WARDEN, 0);
    expect(boss).not.toBeNull();
    if (boss === null) return;
    boss.id = 99;
    boss.state = BOSS_STATE.active;
    boss.shieldUp = false;
    boss.x = 800;
    boss.y = 400;
    boss.weakPointUntilMs = 1000;
    world.simTimeMs = 500;

    const result = primaryHit(world, primary, 0);
    expect(neighbour.burn).toBeDefined();
    expect(boss.burn).toBeDefined();
    expect(boss.hp).toBe(boss.maxHp - 20);
    expect(result.chainHits?.map((hit) => hit.enemyId)).toContain(boss.id);
  });

  it('leaves non-chain hit outcomes unchanged', () => {
    const { world } = worldWithShooter(EMBER_PISTOL.id);
    const target = enemy(1, 740, 300);
    world.enemies.push(target);
    const result = acceptHit(world, SHOOTER, 1, 3, { x: 640, y: 300 }, 0, 1);
    expect(result).toEqual({ accepted: true, enemyHp: 997, killed: false });
  });

  it('does not hit the same enemy twice via the chain', () => {
    const { world } = chainWorld();
    const primary = enemy(1, 740, 300, { hp: 1000 });
    world.enemies.push(primary);
    const result = primaryHit(world, primary, 0);
    expect(result.chainHits?.some((hit) => hit.enemyId === 1)).toBe(false);
  });
});
