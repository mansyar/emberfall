import { describe, expect, it } from 'vitest';

import {
  BRUTE,
  CAMPSITE,
  CINDER,
  LIGHT,
  NIGHTS,
  RUN,
  SHADE,
  SWARMLING,
  WARDEN,
  type Night,
} from '@emberfall/content';
import { MAX_ENEMIES, NIGHT_PHASE, createRng } from '@emberfall/shared';

import {
  CARRIED_POINTS_CAP,
  ENEMY_HP_PER_NIGHT,
  ENEMY_HP_PER_PLAYER,
  capCarriedPoints,
  createWorld,
  ensurePlayer,
  killEnemy,
  spawnBoss,
  spawnEnemy,
  spendPulse,
  startCombat,
  stepWorld,
  type ChaseablePlayer,
  type EnemyState,
  type WorldState,
} from '../../server/src/sim/world.ts';

const LONG_NIGHTS: readonly Night[] = NIGHTS.map((night) => ({
  ...night,
  durationMs: 3_600_000,
}));

function player(id: string, x = 640, y = 300): ChaseablePlayer {
  return { id, x, y };
}

const ONE_PLAYER = [player('p1')];

function pressureWorld(
  players: readonly ChaseablePlayer[],
  night = 2,
  random: () => number = () => 0,
): WorldState {
  const world = createWorld(random, { nights: LONG_NIGHTS, run: RUN, light: LIGHT });
  for (const entry of players) {
    ensurePlayer(world, entry.id);
  }
  startCombat(world, players);
  world.night = night;
  world.nightRemainingMs = LONG_NIGHTS[night - 1]?.durationMs ?? 0;
  world.enemies = [];
  world.spawnQueue = [];
  world.carriedPoints = 0;
  world.pulseRemainingMs = 50;
  return world;
}

function shadeAt(id: number, x: number, y: number): EnemyState {
  return {
    id,
    kind: SHADE.kind,
    x,
    y,
    hp: SHADE.hp,
    maxHp: SHADE.hp,
    behavior: SHADE.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
  };
}

describe('pulse allocator (AC-3)', () => {
  it('spends the night budget on affordable kinds', () => {
    const world = pressureWorld(ONE_PLAYER, 2);

    spendPulse(world, ONE_PLAYER);

    // Four points buys two Shades when the first affordable kind is picked.
    expect(world.spawnQueue).toEqual([SHADE.kind, SHADE.kind]);
    expect(world.carriedPoints).toBe(0);
  });

  it('spends carried points before the new pulse', () => {
    const world = pressureWorld(ONE_PLAYER, 2);
    world.carriedPoints = 6;

    spendPulse(world, ONE_PLAYER);

    expect(world.spawnQueue).toHaveLength(5);
    expect(world.carriedPoints).toBe(0);
  });

  it('caps carried points at 20', () => {
    expect(capCarriedPoints(0)).toBe(0);
    expect(capCarriedPoints(CARRIED_POINTS_CAP)).toBe(CARRIED_POINTS_CAP);
    expect(capCarriedPoints(CARRIED_POINTS_CAP + 7)).toBe(CARRIED_POINTS_CAP);
    expect(capCarriedPoints(-4)).toBe(0);
  });

  it('queues past the 40 alive cap and drains when capacity frees', () => {
    const world = pressureWorld(ONE_PLAYER, 2);
    world.enemies = Array.from({ length: MAX_ENEMIES }, (_, index) =>
      shadeAt(index + 1, 1256, 660),
    );

    stepWorld(world, ONE_PLAYER, 50, 50);
    expect(world.enemies).toHaveLength(MAX_ENEMIES);
    expect(world.spawnQueue).toEqual([SHADE.kind, SHADE.kind]);

    const victim = world.enemies[0];
    if (victim === undefined) {
      throw new Error('The field must be full.');
    }
    killEnemy(world, victim.id);

    stepWorld(world, ONE_PLAYER, 100, 50);
    expect(world.enemies).toHaveLength(MAX_ENEMIES);
    expect(world.spawnQueue).toEqual([SHADE.kind]);
  });

  it('unlocks kinds by firstNight only', () => {
    const nightTwo = pressureWorld(ONE_PLAYER, 2, () => 0.999);
    spendPulse(nightTwo, ONE_PLAYER);
    expect(nightTwo.spawnQueue).not.toContain(CINDER.kind);
    expect(nightTwo.spawnQueue).not.toContain(BRUTE.kind);

    const nightThree = pressureWorld(ONE_PLAYER, 3, () => 0.999);
    spendPulse(nightThree, ONE_PLAYER);
    expect(nightThree.spawnQueue).toContain(CINDER.kind);
    expect(nightThree.spawnQueue).not.toContain(BRUTE.kind);

    const nightFour = pressureWorld(ONE_PLAYER, 4, () => 0.999);
    spendPulse(nightFour, ONE_PLAYER);
    expect(nightFour.spawnQueue).toContain(BRUTE.kind);
  });

  it('scales spawn count with the roster size', () => {
    const solo = pressureWorld(ONE_PLAYER, 2);
    spendPulse(solo, ONE_PLAYER);

    const four = [
      player('p1', 640, 300),
      player('p2', 400, 200),
      player('p3', 880, 200),
      player('p4', 640, 640),
    ];
    const group = pressureWorld(four, 2);
    spendPulse(group, four);

    expect(solo.spawnQueue).toHaveLength(2);
    expect(group.spawnQueue).toHaveLength(4);
  });

  it('spawns on a content point more than 220 px from a living player', () => {
    const world = pressureWorld(ONE_PLAYER, 2);

    const enemy = spawnEnemy(world, SHADE.kind, ONE_PLAYER);

    if (enemy === null) {
      throw new Error('A clear spawn point must exist.');
    }
    expect(CAMPSITE.spawnPoints.some((point) => point.x === enemy.x && point.y === enemy.y)).toBe(
      true,
    );
    expect(Math.hypot(enemy.x - 640, enemy.y - 300)).toBeGreaterThan(220);
  });
});

describe('enemy scaling', () => {
  it('applies the night and player HP formula', () => {
    const solo = pressureWorld(ONE_PLAYER, 3);
    const soloEnemy = spawnEnemy(solo, SWARMLING.kind, ONE_PLAYER);
    expect(soloEnemy?.hp).toBeCloseTo(SWARMLING.hp * (1 + ENEMY_HP_PER_NIGHT * 2), 6);
    expect(soloEnemy?.maxHp).toBe(soloEnemy?.hp);

    const four = [
      player('p1', 640, 300),
      player('p2', 400, 200),
      player('p3', 880, 200),
      player('p4', 640, 640),
    ];
    const group = pressureWorld(four, 3);
    const groupEnemy = spawnEnemy(group, SWARMLING.kind, four);
    expect(groupEnemy?.hp).toBeCloseTo(
      SWARMLING.hp * (1 + ENEMY_HP_PER_NIGHT * 2) * (1 + ENEMY_HP_PER_PLAYER * 3),
      6,
    );
  });
});

describe('determinism', () => {
  function fought(seed: number): EnemyState[] {
    const players = ONE_PLAYER;
    const world = createWorld(createRng(seed), { nights: LONG_NIGHTS, run: RUN, light: LIGHT });
    ensurePlayer(world, 'p1');
    startCombat(world, players);
    world.night = 2;
    world.nightRemainingMs = LONG_NIGHTS[1]?.durationMs ?? 0;
    world.enemies = [];
    world.carriedPoints = 0;
    world.pulseRemainingMs = 5000;

    let nowMs = 0;
    for (let step = 0; step < 120; step += 1) {
      nowMs += 50;
      stepWorld(world, players, nowMs, 50);
    }
    return world.enemies;
  }

  it('spawns the same sequence for the same seed', () => {
    expect(fought(42)).toEqual(fought(42));
    expect(fought(42).length).toBeGreaterThan(0);
  });

  it('spawns differently for another seed', () => {
    expect(fought(43)).not.toEqual(fought(42));
  });
});

describe('boss-night pressure and clock (AC-11)', () => {
  it('spends half the night-five pulse points while the Warden lives', () => {
    const plain = pressureWorld(ONE_PLAYER, 5);
    spendPulse(plain, ONE_PLAYER);
    // Eight points buy four two-point Shades with this fixture's random draw.
    expect(plain.spawnQueue).toHaveLength(4);

    const bossNight = pressureWorld(ONE_PLAYER, 5);
    expect(spawnBoss(bossNight, WARDEN, bossNight.simTimeMs)).not.toBeNull();
    spendPulse(bossNight, ONE_PLAYER);
    // Four points buy two Shades: the Warden halves the same night's budget.
    expect(bossNight.spawnQueue).toHaveLength(2);
  });

  it('restores the full pulse queue once the boss is gone', () => {
    const world = pressureWorld(ONE_PLAYER, 5);
    expect(spawnBoss(world, WARDEN, world.simTimeMs)).not.toBeNull();
    world.boss = null;
    spendPulse(world, ONE_PLAYER);
    expect(world.spawnQueue).toHaveLength(4);
  });

  it('holds a zeroed boss-night clock until the Warden dies', () => {
    const world = pressureWorld(ONE_PLAYER, 5);
    expect(spawnBoss(world, WARDEN, world.simTimeMs)).not.toBeNull();
    world.nightRemainingMs = 25;

    stepWorld(world, ONE_PLAYER, 50, 50);
    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.boss).not.toBeNull();
    expect(world.nightRemainingMs).toBe(0);

    for (let tick = 1; tick <= 4; tick += 1) {
      stepWorld(world, ONE_PLAYER, 50 + tick * 50, 50);
    }
    expect(world.phase).toBe(NIGHT_PHASE.night);
  });

  it('ends a non-boss night at its table duration with normal pressure', () => {
    const world = pressureWorld(ONE_PLAYER, 4);
    spendPulse(world, ONE_PLAYER);
    expect(world.spawnQueue).toHaveLength(3);

    world.nightRemainingMs = 50;
    stepWorld(world, ONE_PLAYER, 50, 50);
    expect(world.phase).toBe(NIGHT_PHASE.dawn);
    expect(world.nightRemainingMs).toBe(0);
    expect(world.boss).toBeNull();
  });
});
