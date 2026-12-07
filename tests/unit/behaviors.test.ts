import { describe, expect, it } from 'vitest';

import {
  BRUTE,
  CAMPSITE,
  CINDER,
  LIGHT,
  NIGHTS,
  RUN,
  SHADE,
  SPITTER,
  SWARMLING,
  type Enemy,
  type Night,
} from '@emberfall/content';

import {
  CINDER_FUSE_MS,
  MAX_CONTACT_EVENTS,
  createWorld,
  ensurePlayer,
  killEnemy,
  startCombat,
  stepWorld,
  type ChaseablePlayer,
  type EnemyContactEvent,
  type EnemyState,
  type ProjectileState,
  type WorldState,
} from '../../server/src/sim/world.ts';

const LONG_NIGHTS: readonly Night[] = NIGHTS.map((night) => ({
  ...night,
  durationMs: 3_600_000,
}));

function player(id = 'p1', x = 900, y = 600): ChaseablePlayer {
  return { id, x, y };
}

function behaviorWorld(players: readonly ChaseablePlayer[]): WorldState {
  const world = createWorld(() => 0, {
    nights: LONG_NIGHTS,
    run: { ...RUN, dawnDurationMs: 3_600_000 },
    light: LIGHT,
  });
  for (const entry of players) {
    ensurePlayer(world, entry.id);
  }
  startCombat(world, players);
  world.enemies = [];
  return world;
}

function makeEnemy(config: Enemy, id: number, x: number, y: number): EnemyState {
  return {
    id,
    kind: config.kind,
    x,
    y,
    hp: config.hp,
    maxHp: config.hp,
    behavior: config.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
  };
}

function projectile(overrides: Partial<ProjectileState> = {}): ProjectileState {
  return {
    id: 1,
    kind: SPITTER.kind,
    x: 700,
    y: 300,
    vx: 0,
    vy: 0,
    radius: SPITTER.projectileRadius ?? 4,
    damage: SPITTER.projectileDamage ?? 8,
    expiresAtMs: 60_000,
    sourceEnemyId: 1,
    ...overrides,
  };
}

/** Steps `count` ticks and returns every contact seen on the last tick. */
function runTicks(
  world: WorldState,
  players: readonly ChaseablePlayer[],
  count: number,
  dtMs = 50,
): EnemyContactEvent[] {
  let nowMs = 0;
  let contacts: EnemyContactEvent[] = [];
  for (let step = 0; step < count; step += 1) {
    nowMs += dtMs;
    contacts = stepWorld(world, players, nowMs, dtMs);
  }
  return contacts;
}

describe('Cinder (charger)', () => {
  it('lights a fuse at the fire, then detonates for 20 fire damage in 48 px', () => {
    const players = [player()];
    const world = behaviorWorld(players);
    const cinder = makeEnemy(CINDER, 7, CAMPSITE.fire.x, CAMPSITE.fire.y + 10);
    world.enemies = [cinder];

    stepWorld(world, players, 50, 50);
    expect(cinder.fuseAtMs).toBe(CINDER_FUSE_MS);
    expect(world.fireHp).toBe(100);

    // Fuses run on the simulation clock: burn the remaining ticks at 50 ms each.
    const fuseSteps = Math.ceil(CINDER_FUSE_MS / 50);
    runTicks(world, players, fuseSteps - 2);
    const tickBefore = stepWorld(world, players, 50 + CINDER_FUSE_MS - 1, 50);
    expect(tickBefore).toEqual([]);
    expect(world.enemies).toHaveLength(1);
    expect(world.fireHp).toBe(100);

    const blast = stepWorld(world, players, 50 + CINDER_FUSE_MS, 50);

    expect(world.fireHp).toBe(80);
    expect(world.enemies).toEqual([]);
    expect(blast).toHaveLength(1);
    expect(blast[0]).toMatchObject({
      enemyId: 7,
      x: CAMPSITE.fire.x,
      y: CAMPSITE.fire.y + 10,
      radius: CINDER.detonateRadiusPx,
      damage: CINDER.fireDamage,
    });
    expect(world.players.get('p1')?.kills).toBe(0);
  });

  it('never detonates when killed first', () => {
    const players = [player()];
    const world = behaviorWorld(players);
    const cinder = makeEnemy(CINDER, 8, CAMPSITE.fire.x, CAMPSITE.fire.y + 10);
    world.enemies = [cinder];

    stepWorld(world, players, 50, 50);
    expect(cinder.fuseAtMs).toBeGreaterThan(0);
    expect(killEnemy(world, cinder.id)).toBe(true);

    const contacts = runTicks(world, players, 60);
    expect(contacts).toEqual([]);
    expect(world.fireHp).toBe(100);
  });

  it('charges the fire from across the arena before lighting the fuse', () => {
    const players = [player('p1', 640, 300)];
    const world = behaviorWorld(players);
    const cinder = makeEnemy(CINDER, 9, 24, 60);
    world.enemies = [cinder];
    const before = Math.hypot(24 - CAMPSITE.fire.x, 60 - CAMPSITE.fire.y);

    runTicks(world, players, 40);

    const after = Math.hypot(cinder.x - CAMPSITE.fire.x, cinder.y - CAMPSITE.fire.y);
    expect(after).toBeLessThan(before - 100);
    expect(cinder.fuseAtMs).toBe(0);
    expect(world.fireHp).toBe(100);
  });
});

describe('Spitter (ranged)', () => {
  it('lobs a glob that hits a player and never damages the fire', () => {
    const players = [player('p1', 400, 300)];
    const world = behaviorWorld(players);
    const spitter = makeEnemy(SPITTER, 11, 400, 540);
    world.enemies = [spitter];

    stepWorld(world, players, 50, 50);
    expect(world.projectiles).toHaveLength(1);
    expect(world.projectiles[0]?.sourceEnemyId).toBe(11);
    expect(world.fireHp).toBe(100);

    let hit: EnemyContactEvent | undefined;
    let nowMs = 50;
    for (let step = 0; step < 60 && hit === undefined; step += 1) {
      nowMs += 50;
      const contacts = stepWorld(world, players, nowMs, 50);
      hit = contacts.find((contact) => contact.enemyId === 11);
    }

    expect(hit).toMatchObject({
      enemyId: 11,
      radius: SPITTER.projectileRadius,
      damage: SPITTER.projectileDamage,
    });
    expect(world.projectiles.every((glob) => glob.sourceEnemyId === 11)).toBe(true);
    expect(world.fireHp).toBe(100);
  });

  it('closes the distance while outside its attack band', () => {
    const players = [player('p1', 400, 300)];
    const world = behaviorWorld(players);
    const spitter = makeEnemy(SPITTER, 12, 400, 700);
    world.enemies = [spitter];

    runTicks(world, players, 20);

    expect(spitter.y).toBeLessThan(700);
  });

  it('never gnaws the fire', () => {
    const players = [player('p1', 400, 300)];
    const world = behaviorWorld(players);
    world.enemies = [makeEnemy(SPITTER, 13, CAMPSITE.fire.x, CAMPSITE.fire.y + 10)];

    runTicks(world, players, 20);

    expect(world.fireHp).toBe(100);
  });
});

describe('fire damage sources (AC-4)', () => {
  it('lets a Swarmling ignore the fire', () => {
    const players = [player('p1', 100, 600)];
    const world = behaviorWorld(players);
    world.enemies = [makeEnemy(SWARMLING, 21, CAMPSITE.fire.x, CAMPSITE.fire.y + 10)];

    runTicks(world, players, 20);

    expect(world.fireHp).toBe(100);
  });

  it('gnaws at the Shade rate of five per second', () => {
    const players = [player('p1', 640, 300)];
    const world = behaviorWorld(players);
    world.enemies = [makeEnemy(SHADE, 22, CAMPSITE.fire.x, CAMPSITE.fire.y + 20)];

    runTicks(world, players, 20);

    expect(world.fireHp).toBeCloseTo(95, 6);
  });

  it('gnaws at the Brute rate of fifteen per second', () => {
    const players = [player('p1', 640, 300)];
    const world = behaviorWorld(players);
    world.enemies = [makeEnemy(BRUTE, 23, CAMPSITE.fire.x, CAMPSITE.fire.y + 20)];

    runTicks(world, players, 20);

    expect(world.fireHp).toBeCloseTo(85, 6);
  });
});

describe('contacts', () => {
  it('uses the Swarmling radius, damage, and cooldown', () => {
    const players = [player('p1', 400, 300)];
    const world = behaviorWorld(players);
    world.enemies = [makeEnemy(SWARMLING, 31, 400, 300)];

    const first = stepWorld(world, players, 50, 50);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      enemyId: 31,
      radius: SWARMLING.radius,
      damage: SWARMLING.contactDamage,
    });

    expect(stepWorld(world, players, 100, 50)).toEqual([]);
    // The cooldown is simulation time; walk it out at 50 ms per tick.
    runTicks(world, players, Math.ceil(SWARMLING.contactCooldownMs / 50) - 2);
    expect(stepWorld(world, players, 50 + SWARMLING.contactCooldownMs, 50)).toHaveLength(1);
  });

  it('uses the Brute radius, damage, and cooldown', () => {
    const players = [player('p1', 400, 300)];
    const world = behaviorWorld(players);
    world.enemies = [makeEnemy(BRUTE, 32, 400, 300)];

    const first = stepWorld(world, players, 50, 50);
    expect(first[0]).toMatchObject({
      enemyId: 32,
      radius: BRUTE.radius,
      damage: BRUTE.contactDamage,
    });
    expect(stepWorld(world, players, 100, 50)).toEqual([]);
    runTicks(world, players, Math.ceil(BRUTE.contactCooldownMs / 50) - 2);
    expect(stepWorld(world, players, 50 + BRUTE.contactCooldownMs, 50)).toHaveLength(1);
  });

  it('caps one tick at 64 contact events', () => {
    const players = [player('p1', 400, 300)];
    const world = behaviorWorld(players);
    world.enemies = Array.from({ length: MAX_CONTACT_EVENTS + 6 }, (_, index) =>
      makeEnemy(SWARMLING, 100 + index, 400, 300),
    );

    expect(stepWorld(world, players, 50, 50)).toHaveLength(MAX_CONTACT_EVENTS);
  });
});

describe('projectile cleanup', () => {
  it('drops a glob on an obstacle', () => {
    const players = [player('p1', 1000, 600)];
    const world = behaviorWorld(players);
    world.projectiles = [projectile({ x: 170, y: 130, vx: 1000 })];

    stepWorld(world, players, 50, 50);

    expect(world.projectiles).toEqual([]);
  });

  it('drops a glob at a wall and after its lifetime', () => {
    const players = [player('p1', 1000, 600)];
    const wallWorld = behaviorWorld(players);
    wallWorld.projectiles = [projectile({ x: CAMPSITE.width - 2, y: 300, vx: 1000 })];
    stepWorld(wallWorld, players, 50, 50);
    expect(wallWorld.projectiles).toEqual([]);

    const expiredWorld = behaviorWorld(players);
    expiredWorld.projectiles = [projectile({ expiresAtMs: 10 })];
    // Expiry is checked against simulation time, which starts at 0.
    stepWorld(expiredWorld, players, 50, 50);
    expect(expiredWorld.projectiles).toHaveLength(1);
    stepWorld(expiredWorld, players, 100, 50);
    expect(expiredWorld.projectiles).toEqual([]);
  });
});

describe('simulation clock', () => {
  it('ignores wall-clock jumps while paused and resumes at small dt', () => {
    const players = [player('p1', 400, 300)];
    const world = behaviorWorld(players);
    const spitter = makeEnemy(SPITTER, 41, 400, 540);
    spitter.nextAttackAtMs = 1000;
    const swarmling = makeEnemy(SWARMLING, 42, 400, 300);
    swarmling.nextContactAtMs = 1000;
    world.enemies = [spitter, swarmling];

    world.paused = true;
    stepWorld(world, players, 5_000_000, 50);
    expect(world.simTimeMs).toBe(0);
    expect(world.projectiles).toEqual([]);

    world.paused = false;
    expect(stepWorld(world, players, 5_000_050, 1)).toEqual([]);
    expect(world.simTimeMs).toBe(1);
    expect(world.projectiles).toEqual([]);

    expect(stepWorld(world, players, 5_000_100, 1)).toEqual([]);
    expect(world.simTimeMs).toBe(2);
    expect(world.projectiles).toEqual([]);
  });
});
