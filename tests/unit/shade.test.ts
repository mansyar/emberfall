import { describe, expect, it } from 'vitest';

import { CAMPSITE, SHADE } from '@emberfall/content';
import type { Rect } from '@emberfall/shared';

import {
  INITIAL_SHADES,
  MAX_SHADES,
  SPAWN_INTERVAL_MS,
  SPAWN_RETRY_MS,
  createWorld,
  ensurePlayer,
  killEnemy,
  spawnShade,
  startCombat,
  stepWorld,
  type ChaseablePlayer,
  type EnemyState,
  type WorldState,
} from '../../server/src/sim/world.ts';

function makePlayer(id = 'p1', x = 640, y = 300): ChaseablePlayer {
  return { id, x, y };
}

function worldWith(
  players: readonly ChaseablePlayer[],
  random: () => number = () => 0,
): WorldState {
  const world = createWorld(random);
  for (const player of players) {
    ensurePlayer(world, player.id);
  }
  startCombat(world, players, 0);
  return world;
}

function shade(id: number, x: number, y: number): EnemyState {
  return { id, kind: SHADE.kind, x, y, hp: SHADE.hp, maxHp: SHADE.hp, nextContactAtMs: 0 };
}

/** Steps `count` ticks of `dtMs`, returning the contacts of the last tick. */
function run(
  world: WorldState,
  players: readonly ChaseablePlayer[],
  startMs: number,
  count: number,
  dtMs = 50,
): ReturnType<typeof stepWorld> {
  let nowMs = startMs;
  let contacts: ReturnType<typeof stepWorld> = [];
  for (let step = 0; step < count; step += 1) {
    nowMs += dtMs;
    contacts = stepWorld(world, players, nowMs, dtMs);
  }
  return contacts;
}

function strictlyOverlaps(enemy: EnemyState, rect: Rect): boolean {
  const closestX = Math.max(rect.x, Math.min(enemy.x, rect.x + rect.width));
  const closestY = Math.max(rect.y, Math.min(enemy.y, rect.y + rect.height));
  const dx = enemy.x - closestX;
  const dy = enemy.y - closestY;
  return Math.hypot(dx, dy) < SHADE.radius - 1e-6;
}

describe('startCombat', () => {
  it('spawns the opening pack once and schedules the first ramp', () => {
    const world = createWorld(() => 0);
    const players = [makePlayer()];
    ensurePlayer(world, 'p1');

    startCombat(world, players, 1000);

    expect(world.started).toBe(true);
    expect(world.enemies).toHaveLength(INITIAL_SHADES);
    expect(world.nextSpawnAtMs).toBe(1000 + SPAWN_INTERVAL_MS);

    startCombat(world, players, 2000);
    expect(world.enemies).toHaveLength(INITIAL_SHADES);
  });

  it('spawns every Shade at a legal content point', () => {
    const world = worldWith([makePlayer()]);

    for (const enemy of world.enemies) {
      expect(enemy.kind).toBe(SHADE.kind);
      expect(enemy.hp).toBe(SHADE.hp);
      expect(enemy.maxHp).toBe(SHADE.hp);
      expect(enemy.nextContactAtMs).toBe(0);
      const matchesSpawnPoint = CAMPSITE.spawnPoints.some(
        (point) => point.x === enemy.x && point.y === enemy.y,
      );
      expect(matchesSpawnPoint).toBe(true);
    }
  });
});

describe('waves and respawns', () => {
  it('ramps one Shade every five seconds up to the cap of six', () => {
    const world = worldWith([makePlayer()]);

    expect(world.enemies).toHaveLength(INITIAL_SHADES);
    stepWorld(world, [makePlayer()], 5000, 0);
    expect(world.enemies).toHaveLength(INITIAL_SHADES + 1);
    stepWorld(world, [makePlayer()], 10_000, 0);
    expect(world.enemies).toHaveLength(INITIAL_SHADES + 2);
    stepWorld(world, [makePlayer()], 15_000, 0);
    expect(world.enemies).toHaveLength(MAX_SHADES);
    stepWorld(world, [makePlayer()], 20_000, 0);
    expect(world.enemies).toHaveLength(MAX_SHADES);
    expect(spawnShade(world, [makePlayer()], 25_000)).toBeNull();
  });

  it('respawns a killed Shade eight seconds after its death', () => {
    const world = worldWith([makePlayer()]);
    world.nextSpawnAtMs = Number.POSITIVE_INFINITY;
    const victim = world.enemies[0];
    if (victim === undefined) {
      throw new Error('The opening pack must not be empty.');
    }

    expect(killEnemy(world, victim.id, 1000)).toBe(true);
    expect(killEnemy(world, victim.id, 1000)).toBe(false);
    expect(world.enemies).toHaveLength(INITIAL_SHADES - 1);
    expect(world.pendingRespawns).toEqual([1000 + SHADE.respawnMs]);

    stepWorld(world, [makePlayer()], 8999, 50);
    expect(world.enemies).toHaveLength(INITIAL_SHADES - 1);

    stepWorld(world, [makePlayer()], 9000, 50);
    expect(world.enemies).toHaveLength(INITIAL_SHADES);
    expect(world.pendingRespawns).toEqual([]);
  });

  it('retries a due respawn that cannot spawn instead of dropping it', () => {
    const world = worldWith([makePlayer()]);
    world.nextSpawnAtMs = Number.POSITIVE_INFINITY;
    while (world.enemies.length < MAX_SHADES) {
      expect(spawnShade(world, [makePlayer()], 0)).not.toBeNull();
    }
    world.pendingRespawns = [1000];

    stepWorld(world, [makePlayer()], 2000, 0);
    expect(world.enemies).toHaveLength(MAX_SHADES);
    expect(world.pendingRespawns).toEqual([2000 + SPAWN_RETRY_MS]);

    world.enemies.pop();
    stepWorld(world, [makePlayer()], 3000, 0);
    expect(world.enemies).toHaveLength(MAX_SHADES);
    expect(world.pendingRespawns).toEqual([]);
  });

  it('keeps spawns more than 220 px from a nearby living player', () => {
    const point = CAMPSITE.spawnPoints[0];
    if (point === undefined) {
      throw new Error('The campsite must define a spawn point.');
    }
    const player = makePlayer('p1', point.x, point.y);
    const world = worldWith([player]);

    for (const enemy of world.enemies) {
      const distance = Math.hypot(enemy.x - player.x, enemy.y - player.y);
      expect(distance).toBeGreaterThan(220);
    }
  });
});

describe('targeting and movement', () => {
  it('targets the fire when every player is downed', () => {
    const player = makePlayer('p1', 900, 600);
    const world = worldWith([player]);
    const state = ensurePlayer(world, 'p1');
    state.hp = 0;
    state.downed = true;
    world.enemies = [shade(1, 640, 600)];

    run(world, [player], 0, 20);

    const enemy = world.enemies[0];
    expect(enemy?.x).toBeCloseTo(640, 5);
    expect(enemy?.y).toBeLessThan(580);
  });

  it('closes the distance to an open-arena target within one second', () => {
    const player = makePlayer('p1', 640, 300);
    const world = worldWith([player]);
    world.enemies = [shade(1, 300, 300)];
    const before = Math.hypot(300 - player.x, 300 - player.y);

    run(world, [player], 0, 20);

    const enemy = world.enemies[0];
    if (enemy === undefined) {
      throw new Error('The Shade vanished.');
    }
    const after = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    expect(after).toBeLessThan(before - 50);
  });

  it('routes around an obstacle without entering it', () => {
    const player = makePlayer('p1', 400, 560);
    const world = worldWith([player]);
    world.enemies = [shade(1, 24, 660)];
    const before = Math.hypot(24 - player.x, 660 - player.y);

    let nowMs = 0;
    for (let step = 0; step < 40; step += 1) {
      nowMs += 50;
      stepWorld(world, [player], nowMs, 50);
      const enemy = world.enemies[0];
      if (enemy === undefined) {
        throw new Error('The Shade vanished.');
      }
      for (const rect of CAMPSITE.obstacles) {
        expect(strictlyOverlaps(enemy, rect)).toBe(false);
      }
    }

    const enemy = world.enemies[0];
    if (enemy === undefined) {
      throw new Error('The Shade vanished.');
    }
    const after = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    expect(after).toBeLessThan(before - 20);
  });
});

describe('fire gnaw and contact', () => {
  it('deals four fire damage per second while adjacent, then clears at zero', () => {
    const player = makePlayer('p1', CAMPSITE.fire.x, CAMPSITE.fire.y);
    const world = worldWith([player]);
    world.enemies = [shade(1, CAMPSITE.fire.x, CAMPSITE.fire.y + 20)];

    run(world, [player], 0, 20);

    expect(world.fireHp).toBeCloseTo(96, 5);
    expect(world.ended).toBe(false);

    world.fireHp = 0.1;
    const contacts = stepWorld(world, [player], 1050, 50);

    expect(world.fireHp).toBe(0);
    expect(world.ended).toBe(true);
    expect(world.enemies).toEqual([]);
    expect(contacts).toEqual([]);
  });

  it('emits a contact hitbox at most once per 500 ms', () => {
    const player = makePlayer('p1', 400, 300);
    const world = worldWith([player]);
    world.enemies = [shade(7, 400, 300)];

    const first = stepWorld(world, [player], 1000, 50);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      enemyId: 7,
      radius: SHADE.radius,
      damage: SHADE.contactDamage,
    });

    let nowMs = 1000;
    while (nowMs < 1450) {
      nowMs += 50;
      expect(stepWorld(world, [player], nowMs, 50)).toEqual([]);
    }

    const second = stepWorld(world, [player], 1500, 50);
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ enemyId: 7, radius: 10, damage: 10 });
  });
});

describe('ended and empty rooms', () => {
  it('clears enemies in an ended room and never respawns them', () => {
    const player = makePlayer();
    const world = worldWith([player]);
    expect(world.enemies.length).toBeGreaterThan(0);

    world.ended = true;
    expect(stepWorld(world, [player], 1000, 50)).toEqual([]);
    expect(world.enemies).toEqual([]);
    expect(world.pendingRespawns).toEqual([]);

    expect(stepWorld(world, [player], 50_000, 50)).toEqual([]);
    expect(world.enemies).toEqual([]);
  });

  it('freezes an empty room rather than letting the fire die', () => {
    const player = makePlayer();
    const world = worldWith([player]);
    world.enemies = [shade(1, CAMPSITE.fire.x, CAMPSITE.fire.y + 10)];

    expect(stepWorld(world, [], 60_000, 60_000)).toEqual([]);
    expect(world.fireHp).toBe(100);
    expect(world.enemies).toHaveLength(1);
  });
});
