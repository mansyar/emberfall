import { describe, expect, it } from 'vitest';

import { CAMPSITE, SHADE, SWARMLING } from '@emberfall/content';
import { NIGHT_PHASE, type Rect } from '@emberfall/shared';

import {
  NIGHT_ONE_SWARMLINGS,
  createWorld,
  ensurePlayer,
  killEnemy,
  spawnEnemy,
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
  startCombat(world, players);
  return world;
}

function shade(id: number, x: number, y: number): EnemyState {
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
  it('opens night one once with a Shade and five Swarmlings', () => {
    const world = createWorld(() => 0);
    const players = [makePlayer()];
    ensurePlayer(world, 'p1');

    startCombat(world, players);

    expect(world.started).toBe(true);
    expect(world.night).toBe(1);
    expect(world.enemies).toHaveLength(1 + NIGHT_ONE_SWARMLINGS);
    expect(world.enemies.filter((enemy) => enemy.kind === SHADE.kind)).toHaveLength(1);
    expect(world.enemies.filter((enemy) => enemy.kind === SWARMLING.kind)).toHaveLength(
      NIGHT_ONE_SWARMLINGS,
    );

    startCombat(world, players);
    expect(world.enemies).toHaveLength(1 + NIGHT_ONE_SWARMLINGS);
  });

  it('does not start while the room is empty', () => {
    const world = createWorld(() => 0);

    startCombat(world, []);

    expect(world.started).toBe(false);
    expect(world.enemies).toEqual([]);
  });

  it('spawns every tutorial enemy at a legal content point', () => {
    const world = worldWith([makePlayer()]);

    for (const enemy of world.enemies) {
      expect(enemy.nextContactAtMs).toBe(0);
      expect(enemy.nextAttackAtMs).toBe(0);
      expect(enemy.fuseAtMs).toBe(0);
      const matchesSpawnPoint = CAMPSITE.spawnPoints.some(
        (point) => point.x === enemy.x && point.y === enemy.y,
      );
      expect(matchesSpawnPoint).toBe(true);
    }
  });

  it('scales tutorial HP by the roster at spawn time', () => {
    const players = [makePlayer('p1'), makePlayer('p2', 400, 200)];
    const world = createWorld(() => 0);
    for (const player of players) {
      ensurePlayer(world, player.id);
    }

    startCombat(world, players);

    const openingShade = world.enemies.find((enemy) => enemy.kind === SHADE.kind);
    expect(openingShade?.hp).toBeCloseTo(SHADE.hp * 1.5, 6);
    expect(openingShade?.maxHp).toBe(openingShade?.hp);
  });
});

describe('spawning and death', () => {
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

  it('never respawns a killed enemy within the night', () => {
    const world = worldWith([makePlayer()]);
    const victim = world.enemies[0];
    if (victim === undefined) {
      throw new Error('The opening pack must not be empty.');
    }

    expect(killEnemy(world, victim.id)).toBe(true);
    expect(killEnemy(world, victim.id)).toBe(false);

    run(world, [makePlayer()], 0, 20);
    expect(world.enemies.some((enemy) => enemy.id === victim.id)).toBe(false);
  });

  it('spawns one kind through spawnEnemy at the current night scale', () => {
    const world = worldWith([makePlayer()]);
    world.night = 3;

    const enemy = spawnEnemy(world, SWARMLING.kind, [makePlayer()]);

    if (enemy === null) {
      throw new Error('A clear spawn point must exist.');
    }
    expect(enemy.kind).toBe(SWARMLING.kind);
    expect(enemy.hp).toBeCloseTo(SWARMLING.hp * (1 + 0.185 * 2), 6);
  });
});

describe('targeting and movement', () => {
  it('ends the run when every player is downed instead of winding down slowly', () => {
    const player = makePlayer('p1', 900, 600);
    const world = worldWith([player]);
    const state = ensurePlayer(world, 'p1');
    state.hp = 0;
    state.downed = true;
    world.enemies = [shade(1, 640, 600)];

    const contacts = stepWorld(world, [player], 50, 50);

    expect(contacts).toEqual([]);
    expect(world.ended).toBe(true);
    expect(world.phase).toBe(NIGHT_PHASE.defeat);
    expect(world.enemies).toEqual([]);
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
  it('deals its per-kind fire damage per second while adjacent, then clears at zero', () => {
    const player = makePlayer('p1', CAMPSITE.fire.x, CAMPSITE.fire.y);
    const world = worldWith([player]);
    world.enemies = [shade(1, CAMPSITE.fire.x, CAMPSITE.fire.y + 20)];

    run(world, [player], 0, 20);

    expect(world.fireHp).toBeCloseTo(100 - SHADE.fireDamage, 5);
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
