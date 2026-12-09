import { describe, expect, it } from 'vitest';
import { BOSS_STATE, createRng } from '@emberfall/shared';
import { SHADE, STOKE, WARDEN, bossByKind } from '@emberfall/content';
import {
  acceptHit,
  applyBurnToBoss,
  applyBurnToEnemy,
  applyReport,
  createWorld,
  endNight,
  ensurePlayer,
  revivePlayer,
  spawnBoss,
  stepBurn,
  type EnemyState,
  type StateReport,
  type WorldState,
} from '../../server/src/sim/world.ts';
import { DEBRIS_DAMAGE, stepHazards } from '../../server/src/sim/hazards.ts';

function report(overrides: Partial<StateReport> = {}): StateReport {
  return {
    playerId: 'p1',
    x: 640,
    y: 300,
    hp: 100,
    downed: false,
    ...overrides,
  };
}

function enemyAt(id: number, x: number, y: number, hp: number): EnemyState {
  return {
    id,
    kind: SHADE.kind,
    x,
    y,
    hp,
    maxHp: hp,
    behavior: SHADE.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
  };
}

function damageOf(world: WorldState, playerId: string): number {
  return world.players.get(playerId)?.damage ?? 0;
}

describe('damage counter initialization', () => {
  it('starts every player at zero damage and zero downs', () => {
    const world = createWorld(createRng(1));

    const state = ensurePlayer(world, 'p1');
    const other = ensurePlayer(world, 'p2');

    expect(state.damage).toBe(0);
    expect(state.downs).toBe(0);
    expect(other.damage).toBe(0);
    expect(other.downs).toBe(0);
  });

  it('credits a counter that is absent on a pre-existing state', () => {
    const world = createWorld(createRng(1));
    world.started = true;
    const shooter = ensurePlayer(world, 'shooter');
    delete shooter.damage;
    delete shooter.downs;
    const enemy = enemyAt(1, 100, 300, 100);
    world.enemies = [enemy];

    acceptHit(world, 'shooter', 1, 2, { x: 100, y: 300 }, 0);

    expect(enemy.hp).toBe(98);
    expect(shooter.damage).toBe(2);
  });
});

describe('direct-hit damage attribution', () => {
  it('credits solo hits to the shooter and clamps overkill to HP removed', () => {
    const world = createWorld(createRng(1));
    world.started = true;
    ensurePlayer(world, 'shooter');
    ensurePlayer(world, 'bystander');
    const enemy = enemyAt(1, 100, 300, 3);
    world.enemies = [enemy];

    acceptHit(world, 'shooter', 1, 2, { x: 100, y: 300 }, 0);
    expect(enemy.hp).toBe(1);
    expect(damageOf(world, 'shooter')).toBe(2);

    // The second hit would deal 2 more, but only 1 HP remains.
    acceptHit(world, 'shooter', 1, 2, { x: 100, y: 300 }, 0);
    expect(enemy.hp).toBe(0);
    expect(world.enemies).toEqual([]);
    expect(damageOf(world, 'shooter')).toBe(3);
    expect(damageOf(world, 'bystander')).toBe(0);
  });

  it('credits co-op hits to each shooter separately', () => {
    const world = createWorld(createRng(1));
    world.started = true;
    ensurePlayer(world, 'p1');
    ensurePlayer(world, 'p2');
    const enemy = enemyAt(1, 100, 300, 100);
    world.enemies = [enemy];

    acceptHit(world, 'p1', 1, 2, { x: 100, y: 300 }, 0);
    acceptHit(world, 'p2', 1, 2, { x: 100, y: 300 }, 0);
    acceptHit(world, 'p2', 1, 2, { x: 100, y: 300 }, 0);

    expect(enemy.hp).toBe(94);
    expect(damageOf(world, 'p1')).toBe(2);
    expect(damageOf(world, 'p2')).toBe(4);
  });

  it('credits nothing for a rejected hit', () => {
    const world = createWorld(createRng(1));
    world.started = true;
    const shooter = ensurePlayer(world, 'shooter');
    const enemy = enemyAt(1, 100, 300, 100);
    world.enemies = [enemy];

    // Implausible damage is rejected by the ceiling check.
    acceptHit(world, 'shooter', 1, 10_000, { x: 100, y: 300 }, 0);
    // A downed shooter cannot land hits either.
    shooter.downed = true;
    acceptHit(world, 'shooter', 1, 2, { x: 100, y: 300 }, 0);

    expect(enemy.hp).toBe(100);
    expect(damageOf(world, 'shooter')).toBe(0);
  });
});

describe('burn damage attribution', () => {
  function nightWorld(): WorldState {
    const world = createWorld(createRng(1));
    world.started = true;
    return world;
  }

  it('credits burn ticks on enemies to the applier, clamped to HP removed', () => {
    const world = nightWorld();
    ensurePlayer(world, 'applier');
    ensurePlayer(world, 'other');
    const enemy = enemyAt(1, 100, 300, 100);
    world.enemies = [enemy];
    applyBurnToEnemy(world, enemy, 4, 1_000, 'applier', 0);

    stepBurn(world, 500);

    expect(enemy.hp).toBe(98);
    expect(damageOf(world, 'applier')).toBe(2);
    expect(damageOf(world, 'other')).toBe(0);
  });

  it('credits only the HP actually removed on a lethal burn tick', () => {
    const world = nightWorld();
    ensurePlayer(world, 'applier');
    const enemy = enemyAt(1, 100, 300, 0.5);
    world.enemies = [enemy];
    applyBurnToEnemy(world, enemy, 10, 1_000, 'applier', 0);

    stepBurn(world, 100);

    expect(world.enemies).toEqual([]);
    expect(damageOf(world, 'applier')).toBe(0.5);
    expect(world.players.get('applier')?.kills).toBe(1);
  });

  it('credits burn ticks on the boss to the applier', () => {
    const world = nightWorld();
    ensurePlayer(world, 'applier');
    ensurePlayer(world, 'other');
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
    applyBurnToBoss(world, boss, 4, 1_000, 'applier', 0);
    const hpBefore = boss.hp;

    stepBurn(world, 500);

    expect(boss.hp).toBe(hpBefore - 2);
    expect(damageOf(world, 'applier')).toBe(2);
    expect(damageOf(world, 'other')).toBe(0);
  });
});

describe('ambient damage exclusion', () => {
  it('credits nobody for chapel debris hazard damage', () => {
    const world = createWorld(createRng(1), { arenaId: 'chapel' });
    world.started = true;
    ensurePlayer(world, 'p1');
    ensurePlayer(world, 'p2');
    const enemy = enemyAt(1, 640, 300, 100);
    world.enemies = [enemy];
    if (world.hazards?.kind !== 'debris') {
      throw new Error('chapel world has no debris hazards');
    }
    world.hazards.mode = 'telegraph';
    world.hazards.remainingMs = 1;
    world.hazards.anchors = [{ x: 640, y: 300 }];

    stepHazards(world, 50);

    expect(enemy.hp).toBe(100 - DEBRIS_DAMAGE);
    expect(damageOf(world, 'p1')).toBe(0);
    expect(damageOf(world, 'p2')).toBe(0);
  });

  it('credits nobody for dawn-flare clears', () => {
    const world = createWorld(createRng(1));
    world.started = true;
    ensurePlayer(world, 'stoker');
    ensurePlayer(world, 'other');
    world.enemies = [enemyAt(1, 100, 300, 100)];
    world.flareCharge = STOKE.maxCharge;
    world.flareLastStokerId = 'stoker';

    endNight(world);

    expect(world.enemies).toEqual([]);
    expect(world.lastFlare?.cleared).toBe(1);
    expect(damageOf(world, 'stoker')).toBe(0);
    expect(damageOf(world, 'other')).toBe(0);
  });
});

describe('downs counter', () => {
  it('counts one down per alive-to-downed transition across a revive cycle', () => {
    const world = createWorld(createRng(1));
    ensurePlayer(world, 'p1');

    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 0 }));
    const target = ensurePlayer(world, 'p2');
    expect(target.downed).toBe(true);
    expect(target.downs).toBe(1);

    // A repeated downed report is not a new transition.
    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 0, downed: true }));
    expect(target.downs).toBe(1);

    const positions = new Map([
      ['p1', { x: 640, y: 300 }],
      ['p2', { x: 650, y: 300 }],
    ]);
    const outcome = revivePlayer(world, 'p1', 'p2', positions);
    expect(outcome.ok).toBe(true);
    expect(target.downs).toBe(1);
    expect(world.players.get('p1')?.revives).toBe(1);

    // A stale downed report absorbed by the post-revive grace is not a down.
    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 0, downed: true }));
    expect(target.downed).toBe(false);
    expect(target.downs).toBe(1);

    // An alive report clears the grace; the next genuine down counts again.
    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 40 }));
    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 0 }));
    expect(target.downed).toBe(true);
    expect(target.downs).toBe(2);
  });

  it('counts a down reported with HP still positive', () => {
    const world = createWorld(createRng(1));

    applyReport(world, { x: 640, y: 300 }, report({ hp: 40, downed: true }));

    expect(world.players.get('p1')?.downs).toBe(1);
  });
});
