import { describe, expect, it } from 'vitest';

import { CINDER, EMBER, EMBER_PISTOL, SHADE, WARDEN, bossByKind } from '@emberfall/content';
import { BOSS_ATTACK_KIND, BOSS_STATE, NIGHT_PHASE, createRng } from '@emberfall/shared';

import {
  BURN_SPREAD_RANGE_PX,
  acceptHit,
  applyBurnToBoss,
  applyBurnToEnemy,
  createWorld,
  endNight,
  ensurePlayer,
  isBurning,
  restartRun,
  spawnBoss,
  stepBurn,
  stepWorld,
  type EnemyState,
  type WorldState,
} from '../../server/src/sim/world.ts';

const SHOOTER = 'shooter';
const ROSTER = [{ id: SHOOTER, x: 640, y: 300 }];

function enemy(id: number, x: number, y: number, overrides: Partial<EnemyState> = {}): EnemyState {
  return {
    id,
    kind: SHADE.kind,
    x,
    y,
    hp: 100,
    maxHp: 100,
    behavior: SHADE.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
    ...overrides,
  };
}

function worldWith(...enemies: EnemyState[]): WorldState {
  const world = createWorld(createRng(1));
  ensurePlayer(world, SHOOTER);
  world.enemies = enemies;
  world.started = true;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = 3_600_000;
  return world;
}

function activeBossWorld(): { world: WorldState; bossId: number } {
  const world = createWorld(createRng(1));
  ensurePlayer(world, SHOOTER);
  world.started = true;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = 3_600_000;
  const config = bossByKind(WARDEN.kind);
  if (config === undefined) {
    throw new Error('Missing Warden content');
  }
  const boss = spawnBoss(world, config, world.simTimeMs);
  if (boss === null) {
    throw new Error('Boss did not spawn');
  }
  boss.state = BOSS_STATE.active;
  boss.warningUntilMs = 0;
  return { world, bossId: boss.id };
}

describe('Burn state and duration', () => {
  it('stores dps, duration, applier, and spread count when burn is first applied', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);

    applyBurnToEnemy(world, target, 3, 3000, SHOOTER, 0);

    expect(target.burn).toEqual({ dps: 3, remainingMs: 3000, applierId: SHOOTER, spreadCount: 0 });
  });

  it('ignores a burn apply with non-positive dps or duration', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);

    applyBurnToEnemy(world, target, 0, 3000, SHOOTER, 0);
    applyBurnToEnemy(world, target, 3, 0, SHOOTER, 0);

    expect(target.burn).toBeNull();
  });

  it('refreshes duration, keeps the stronger dps and spread, and credits the latest applier', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);
    applyBurnToEnemy(world, target, 3, 3000, 'first', 0);
    stepBurn(world, 1000);
    expect(target.burn?.remainingMs).toBe(2000);

    applyBurnToEnemy(world, target, 2, 3000, SHOOTER, 1);

    expect(target.burn).toEqual({ dps: 3, remainingMs: 3000, applierId: SHOOTER, spreadCount: 1 });
  });

  it('keeps the maximum spread count when a burning target is ignited again', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);
    applyBurnToEnemy(world, target, 3, 3000, SHOOTER, 1);

    applyBurnToEnemy(world, target, 4, 3000, SHOOTER, 0);

    expect(target.burn?.spreadCount).toBe(1);
  });
});

describe('Burn ticking', () => {
  it('deals dps times elapsed seconds and clears the burn at expiry', () => {
    const target = enemy(1, 100, 300, { hp: 100 });
    const world = worldWith(target);
    applyBurnToEnemy(world, target, 4, 1000, SHOOTER, 0);

    stepBurn(world, 500);
    expect(target.hp).toBe(98);
    expect(target.burn?.remainingMs).toBe(500);

    stepBurn(world, 500);
    expect(target.hp).toBe(96);
    expect(target.burn).toBeNull();
  });

  it('ticks during a stepWorld night tick', () => {
    const target = enemy(1, 100, 300, { hp: 100 });
    const world = worldWith(target);
    applyBurnToEnemy(world, target, 10, 3000, SHOOTER, 0);

    stepWorld(world, ROSTER, 50, 50);

    expect(target.hp).toBe(99.5);
  });

  it('kills the enemy on a lethal tick and credits the kill and ember pity to the latest applier', () => {
    const target = enemy(1, 100, 300, { hp: 1 });
    const world = worldWith(target);
    const shooter = ensurePlayer(world, SHOOTER);
    shooter.emberPity = EMBER.pityKills - 1;
    applyBurnToEnemy(world, target, 10, 3000, SHOOTER, 0);

    stepBurn(world, 100);

    expect(world.enemies).toEqual([]);
    expect(shooter.kills).toBe(1);
    expect(shooter.emberPity).toBe(0);
    expect(world.droppedEmbers).toMatchObject([{ x: 100, y: 300 }]);
  });

  it('kills a burning Cinder without detonating its fuse', () => {
    const cinder = enemy(1, 100, 300, { kind: CINDER.kind, hp: 1, fuseAtMs: 10 });
    const world = worldWith(cinder);
    const fireHp = world.fireHp;
    applyBurnToEnemy(world, cinder, 10, 3000, SHOOTER, 0);

    stepBurn(world, 100);
    stepWorld(world, ROSTER, 50, 50);

    expect(world.enemies).toEqual([]);
    expect(world.fireHp).toBe(fireHp);
  });

  it('continues burning after the applier is downed', () => {
    const target = enemy(1, 100, 300, { hp: 100 });
    const world = worldWith(target);
    const shooter = ensurePlayer(world, SHOOTER);
    applyBurnToEnemy(world, target, 4, 3000, SHOOTER, 0);
    shooter.downed = true;
    shooter.hp = 0;

    stepBurn(world, 1000);

    expect(target.hp).toBe(96);
    expect(isBurning(target.burn)).toBe(true);
  });

  it('reports the snapshot burning flag from live burn state', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);
    expect(isBurning(target.burn)).toBe(false);

    applyBurnToEnemy(world, target, 3, 1000, SHOOTER, 0);
    expect(isBurning(target.burn)).toBe(true);

    stepBurn(world, 1000);
    expect(isBurning(target.burn)).toBe(false);
  });
});

describe('Boss burn', () => {
  it('bypasses the Warden Shield Wall and ticks damage directly on the boss', () => {
    const { world, bossId } = activeBossWorld();
    const boss = world.boss;
    if (boss === null) {
      throw new Error('Boss did not spawn');
    }
    boss.shieldUp = true;
    boss.attackKind = BOSS_ATTACK_KIND.wall;
    boss.attackStartedAtMs = 0;
    boss.attackImpactMs = 1000;
    boss.facingRad = 0;
    world.simTimeMs = 400;
    const hpBefore = boss.hp;

    const shielded = acceptHit(world, SHOOTER, bossId, 1, { x: boss.x + 40, y: boss.y }, 400);
    expect(shielded).toMatchObject({ accepted: false, reason: 'shield' });

    applyBurnToBoss(world, boss, 4, 3000, SHOOTER, 0);
    stepWorld(world, ROSTER, 450, 50);

    expect(world.boss?.hp).toBeCloseTo(hpBefore - 0.2);
    expect(world.boss?.burn?.remainingMs).toBe(2950);
  });

  it('drives the boss into phase two and ends the night on a lethal tick', () => {
    const { world } = activeBossWorld();
    const boss = world.boss;
    if (boss === null) {
      throw new Error('Boss did not spawn');
    }
    const config = bossByKind(WARDEN.kind);
    if (config === undefined) {
      throw new Error('Missing Warden content');
    }
    boss.hp = boss.maxHp * config.phase2AtPct + 0.5;
    applyBurnToBoss(world, boss, 10, 3000, SHOOTER, 0);

    stepBurn(world, 100);
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe(BOSS_STATE.staggered);
    expect(boss.shieldUp).toBe(false);

    applyBurnToBoss(world, boss, 10_000, 3000, SHOOTER, 0);
    stepBurn(world, 100);
    expect(world.boss).toBeNull();
    expect(world.phase).toBe(NIGHT_PHASE.dawn);
  });

  it('clears boss burn once its duration expires', () => {
    const { world } = activeBossWorld();
    const boss = world.boss;
    if (boss === null) {
      throw new Error('Boss did not spawn');
    }
    applyBurnToBoss(world, boss, 4, 1000, SHOOTER, 0);

    stepBurn(world, 1000);

    expect(boss.burn).toBeNull();
    expect(world.boss).toBe(boss);
  });
});

describe('Wildfire spread', () => {
  it('ignites the nearest unburned enemy within range on initial apply', () => {
    const source = enemy(1, 100, 300);
    const near = enemy(2, 180, 300);
    const far = enemy(3, 100 + BURN_SPREAD_RANGE_PX + 1, 300);
    const world = worldWith(source, near, far);

    applyBurnToEnemy(world, source, 3, 3000, SHOOTER, 1);

    expect(near.burn).toMatchObject({ dps: 3, applierId: SHOOTER, spreadCount: 0 });
    expect(far.burn).toBeNull();
    expect(source.burn?.spreadCount).toBe(1);
  });

  it('does not cascade from a target ignited by wildfire', () => {
    const source = enemy(1, 100, 300);
    const near = enemy(2, 160, 300);
    const next = enemy(3, 220, 300);
    const world = worldWith(source, near, next);

    applyBurnToEnemy(world, source, 3, 3000, SHOOTER, 1);

    expect(near.burn).not.toBeNull();
    expect(next.burn).toBeNull();
  });

  it('skips already burning enemies and targets outside the range', () => {
    const source = enemy(1, 100, 300);
    const burning = enemy(2, 150, 300);
    const fresh = enemy(3, 215, 300);
    const outside = enemy(4, 100 + BURN_SPREAD_RANGE_PX + 1, 300);
    const world = worldWith(source, burning, fresh, outside);
    applyBurnToEnemy(world, burning, 9, 3000, 'other', 0);

    applyBurnToEnemy(world, source, 3, 3000, SHOOTER, 1);

    expect(burning.burn?.dps).toBe(9);
    expect(burning.burn?.applierId).toBe('other');
    expect(fresh.burn).toMatchObject({ dps: 3, applierId: SHOOTER });
    expect(outside.burn).toBeNull();
  });

  it('spreads once when a burning enemy dies from its own burn tick', () => {
    const source = enemy(1, 100, 300, { hp: 1 });
    const near = enemy(2, 160, 300);
    const world = worldWith(source, near);
    applyBurnToEnemy(world, source, 10, 3000, SHOOTER, 1);

    stepBurn(world, 100);

    expect(world.enemies).toEqual([near]);
    expect(near.burn).toMatchObject({ dps: 10, applierId: SHOOTER, spreadCount: 0 });
  });

  it('does not spread when the burn carries no spread count', () => {
    const source = enemy(1, 100, 300, { hp: 1 });
    const near = enemy(2, 160, 300);
    const world = worldWith(source, near);
    applyBurnToEnemy(world, source, 10, 3000, SHOOTER, 0);

    stepBurn(world, 100);

    expect(world.enemies).toEqual([near]);
    expect(near.burn).toBeNull();
  });

  it('spreads when a burning enemy dies from a direct hit', () => {
    const source = enemy(1, 100, 300, { hp: 2 });
    const near = enemy(2, 160, 300);
    const world = worldWith(source, near);
    const shooter = ensurePlayer(world, SHOOTER);
    shooter.loadout = { wildfire: 1 };
    shooter.weaponId = EMBER_PISTOL.id;
    applyBurnToEnemy(world, source, 3, 3000, SHOOTER, 1);

    const outcome = acceptHit(world, SHOOTER, source.id, 2, { x: 100, y: 300 }, 0);

    expect(outcome).toMatchObject({ accepted: true, killed: true });
    expect(world.enemies).toEqual([near]);
    expect(near.burn).not.toBeNull();
  });

  it('applies burn from the shooter resolved stats on an accepted direct hit', () => {
    const target = enemy(1, 100, 300, { hp: 100 });
    const world = worldWith(target);
    const shooter = ensurePlayer(world, SHOOTER);
    shooter.loadout = { kindling: 1 };

    const outcome = acceptHit(world, SHOOTER, target.id, 2, { x: 100, y: 300 }, 0);

    expect(outcome).toMatchObject({ accepted: true, killed: false });
    expect(target.burn).toMatchObject({ dps: 3, remainingMs: 3000, applierId: SHOOTER });
  });

  it('does not apply burn when the shooter has no burn source', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);
    ensurePlayer(world, SHOOTER);

    acceptHit(world, SHOOTER, target.id, 2, { x: 100, y: 300 }, 0);

    expect(target.burn).toBeNull();
  });

  it('does not apply burn on a rejected hit', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);
    const shooter = ensurePlayer(world, SHOOTER);
    shooter.loadout = { kindling: 1 };
    shooter.downed = true;
    shooter.hp = 0;

    acceptHit(world, SHOOTER, target.id, 2, { x: 100, y: 300 }, 0);

    expect(target.burn).toBeNull();
  });
});

describe('Burn teardown', () => {
  it('clears active enemy burns when the night ends', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);
    applyBurnToEnemy(world, target, 3, 3000, SHOOTER, 0);

    endNight(world);

    expect(target.burn).toBeNull();
    expect(world.phase).toBe(NIGHT_PHASE.dawn);
  });

  it('clears active burns when the run restarts', () => {
    const target = enemy(1, 100, 300);
    const world = worldWith(target);
    applyBurnToEnemy(world, target, 3, 3000, SHOOTER, 0);

    restartRun(world, ROSTER);

    expect(target.burn).toBeNull();
    expect(world.enemies.every((current) => current.burn === null)).toBe(true);
  });

  it('clears an active boss burn when the night ends', () => {
    const { world } = activeBossWorld();
    const boss = world.boss;
    if (boss === null) {
      throw new Error('Boss did not spawn');
    }
    applyBurnToBoss(world, boss, 3, 3000, SHOOTER, 0);

    endNight(world);

    expect(boss.burn).toBeNull();
  });
});
