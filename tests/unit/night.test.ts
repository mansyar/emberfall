import { describe, expect, it } from 'vitest';

import { CAMPSITE, LIGHT, SHADE, SWARMLING, type Night } from '@emberfall/content';
import { MAX_HP, NIGHT_PHASE } from '@emberfall/shared';

import {
  NIGHT_ONE_SWARMLINGS,
  createWorld,
  endNight,
  ensurePlayer,
  startCombat,
  stepWorld,
  type ChaseablePlayer,
  type EnemyState,
  type ProjectileState,
  type WorldState,
} from '../../server/src/sim/world.ts';

const NIGHTS: readonly Night[] = [
  { night: 1, durationMs: 1000, pulsePoints: 0 },
  { night: 2, durationMs: 800, pulsePoints: 4 },
  { night: 3, durationMs: 800, pulsePoints: 5 },
  { night: 4, durationMs: 800, pulsePoints: 6 },
  { night: 5, durationMs: 800, pulsePoints: 8 },
  { night: 6, durationMs: 800, pulsePoints: 9 },
  { night: 7, durationMs: 800, pulsePoints: 11 },
  { night: 8, durationMs: 800, pulsePoints: 12 },
  { night: 9, durationMs: 800, pulsePoints: 14 },
  { night: 10, durationMs: 800, pulsePoints: 16 },
];

function makeWorld(): WorldState {
  return createWorld(() => 0, {
    nights: NIGHTS,
    run: {
      nights: NIGHTS.length,
      dawnDurationMs: 500,
      dawnFireHeal: 15,
      reviveHpPercent: 0.5,
    },
    light: LIGHT,
  });
}

function player(id = 'p1', x = 640, y = 560): ChaseablePlayer {
  return { id, x, y };
}

function started(players: readonly ChaseablePlayer[]): WorldState {
  const world = makeWorld();
  for (const entry of players) {
    ensurePlayer(world, entry.id);
  }
  startCombat(world, players);
  return world;
}

function fakeProjectile(): ProjectileState {
  return {
    id: 99,
    kind: 4,
    x: 700,
    y: 300,
    vx: 0,
    vy: 0,
    radius: 4,
    damage: 8,
    expiresAtMs: 60_000,
    sourceEnemyId: 1,
  };
}

function trash(id: number, x: number, y: number): EnemyState {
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
  };
}

describe('night one', () => {
  it('starts the clock and tutorial pack once a player is present', () => {
    const world = makeWorld();
    expect(world.started).toBe(false);

    ensurePlayer(world, 'p1');
    startCombat(world, [player()]);

    expect(world.started).toBe(true);
    expect(world.night).toBe(1);
    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.nightRemainingMs).toBe(1000);
    expect(world.pulseRemainingMs).toBe(5000);
    expect(world.enemies).toHaveLength(1 + NIGHT_ONE_SWARMLINGS);
    expect(world.enemies.filter((enemy) => enemy.kind === SHADE.kind)).toHaveLength(1);
    expect(world.enemies.filter((enemy) => enemy.kind === SWARMLING.kind)).toHaveLength(
      NIGHT_ONE_SWARMLINGS,
    );
  });

  it('spends no pulse points on night one', () => {
    const world = started([player()]);
    world.enemies = [];
    world.pulseRemainingMs = 50;

    stepWorld(world, [player()], 50, 50);

    expect(world.enemies).toEqual([]);
    expect(world.spawnQueue).toEqual([]);
  });
});

describe('dawn', () => {
  it('clears the field, heals, revives, and shrinks the light at the night timer', () => {
    const players = [player('p1'), player('p2', 400, 300)];
    const world = started(players);
    world.fireHp = 90;
    world.enemies = [trash(1, 640, 600)];
    world.projectiles = [fakeProjectile()];
    const downed = ensurePlayer(world, 'p2');
    downed.hp = 0;
    downed.downed = true;

    const contacts = stepWorld(world, players, 1000, 1000);

    expect(contacts).toEqual([]);
    expect(world.phase).toBe(NIGHT_PHASE.dawn);
    expect(world.dawnRemainingMs).toBe(500);
    expect(world.nightRemainingMs).toBe(0);
    expect(world.enemies).toEqual([]);
    expect(world.spawnQueue).toEqual([]);
    expect(world.projectiles).toEqual([]);
    expect(world.fireHp).toBe(100);
    expect(world.lightRadius).toBe(LIGHT.baseRadiusPx - LIGHT.shrinkPerNightPx);
    expect(world.players.get('p2')).toEqual({ hp: MAX_HP / 2, downed: false, kills: 0 });
  });

  it('heals without overhealing and never shrinks below 40 px', () => {
    const world = started([player()]);
    world.fireHp = 95;
    world.lightRadius = 42;

    endNight(world);

    expect(world.fireHp).toBe(100);
    expect(world.lightRadius).toBe(40);
  });

  it('starts the next night when dawn expires', () => {
    const players = [player()];
    const world = started(players);
    stepWorld(world, players, 1000, 1000);
    expect(world.phase).toBe(NIGHT_PHASE.dawn);

    stepWorld(world, players, 1500, 500);

    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.night).toBe(2);
    expect(world.nightRemainingMs).toBe(800);
    expect(world.pulseRemainingMs).toBe(5000);
    expect(world.carriedPoints).toBe(0);
  });

  it('ends in victory after the last dawn', () => {
    const players = [player()];
    const world = started(players);
    world.night = NIGHTS.length;
    world.phase = NIGHT_PHASE.dawn;
    world.dawnRemainingMs = 10;
    world.enemies = [trash(1, 640, 600)];

    stepWorld(world, players, 10, 10);

    expect(world.phase).toBe(NIGHT_PHASE.victory);
    expect(world.ended).toBe(true);
    expect(world.enemies).toEqual([]);
  });

  it('does not advance a clock while the roster is empty', () => {
    const world = started([player()]);

    stepWorld(world, [], 30_000, 30_000);
    expect(world.nightRemainingMs).toBe(1000);

    world.phase = NIGHT_PHASE.dawn;
    world.dawnRemainingMs = 500;
    stepWorld(world, [], 60_000, 30_000);
    expect(world.dawnRemainingMs).toBe(500);
    expect(world.phase).toBe(NIGHT_PHASE.dawn);
  });
});

describe('defeat', () => {
  it('ends the run in defeat when the fire dies and clears the field', () => {
    const players = [player()];
    const world = started(players);
    world.fireHp = 0.1;
    world.enemies = [trash(1, CAMPSITE.fire.x, CAMPSITE.fire.y + 20)];
    world.projectiles = [fakeProjectile()];

    const contacts = stepWorld(world, players, 50, 50);

    expect(contacts).toEqual([]);
    expect(world.fireHp).toBe(0);
    expect(world.phase).toBe(NIGHT_PHASE.defeat);
    expect(world.ended).toBe(true);
    expect(world.enemies).toEqual([]);
    expect(world.spawnQueue).toEqual([]);
    expect(world.projectiles).toEqual([]);
  });

  it('ends exactly once when the whole roster is downed', () => {
    const players = [player('p1'), player('p2', 400, 300)];
    const world = started(players);
    for (const entry of players) {
      const state = ensurePlayer(world, entry.id);
      state.hp = 0;
      state.downed = true;
    }

    stepWorld(world, players, 50, 50);
    expect(world.phase).toBe(NIGHT_PHASE.defeat);
    expect(world.ended).toBe(true);

    const fireBefore = world.fireHp;
    expect(stepWorld(world, players, 100, 50)).toEqual([]);
    expect(world.phase).toBe(NIGHT_PHASE.defeat);
    expect(world.fireHp).toBe(fireBefore);
  });

  it('does not end during dawn even if a report says downed', () => {
    const world = started([player()]);
    endNight(world);
    const state = ensurePlayer(world, 'p1');
    state.hp = 0;
    state.downed = true;

    stepWorld(world, [player()], 100, 10);

    expect(world.ended).toBe(false);
    expect(world.phase).toBe(NIGHT_PHASE.dawn);
  });
});
