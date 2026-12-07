import { describe, expect, it } from 'vitest';

import { CAMPSITE, LIGHT, SHADE, SWARMLING, type Night } from '@emberfall/content';
import { NIGHT_PHASE } from '@emberfall/shared';

import {
  NIGHT_ONE_SWARMLINGS,
  allPlayersReady,
  beginDawnOffer,
  createWorld,
  endNight,
  ensurePlayer,
  grantCatchUp,
  pickCard,
  setPlayerReady,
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
    burn: null,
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
    expect(world.players.get('p2')).toMatchObject({
      hp: 50,
      downed: false,
      kills: 0,
      picksRemaining: 1,
    });
  });

  it('revives at half of the loadout max HP', () => {
    const players = [player()];
    const world = started(players);
    const state = ensurePlayer(world, 'p1');
    state.loadout = { thicker_cloak: 1 };
    state.hp = 0;
    state.downed = true;

    endNight(world);

    expect(state.downed).toBe(false);
    expect(state.hp).toBe(60);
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

describe('dawn offers and picks', () => {
  function totalStacks(world: WorldState, playerId: string): number {
    const state = world.players.get(playerId);
    if (state === undefined) {
      return 0;
    }
    return Object.values(state.loadout).reduce((sum, stacks) => sum + stacks, 0);
  }

  it('owes every player one pick when the night ends', () => {
    const players = [player('p1'), player('p2', 400, 300)];
    const world = started(players);

    endNight(world);

    for (const entry of players) {
      const state = world.players.get(entry.id);
      expect(state?.picksRemaining).toBe(1);
      expect(state?.offer).toEqual([]);
      expect(state?.ready).toBe(false);
    }
    expect(world.offersIssued).toBe(false);
  });

  it('builds a three-card offer only during dawn', () => {
    const world = started([player()]);
    beginDawnOffer(world, 'p1');
    expect(world.players.get('p1')?.offer).toEqual([]);

    endNight(world);
    beginDawnOffer(world, 'p1');

    expect(world.players.get('p1')?.offer).toHaveLength(3);
  });

  it('applies a valid pick and clears the offer', () => {
    const world = started([player()]);
    endNight(world);
    beginDawnOffer(world, 'p1');
    const offer = world.players.get('p1')?.offer ?? [];

    const picked = offer[0] ?? '';

    expect(pickCard(world, 'p1', picked)).toBe(true);
    expect(world.players.get('p1')).toMatchObject({
      loadout: { [picked]: 1 },
      picksRemaining: 0,
      offer: [],
    });
    expect(pickCard(world, 'p1', picked)).toBe(false);
  });

  it('rejects a card outside the offer and picks outside dawn', () => {
    const world = started([player()]);
    expect(pickCard(world, 'p1', 'night_eyes')).toBe(false);

    endNight(world);
    beginDawnOffer(world, 'p1');
    const offer = world.players.get('p1')?.offer ?? [];
    const outside = ['sharpened_embers', 'quick_hands', 'thicker_cloak', 'night_eyes'].find(
      (cardId) => !offer.includes(cardId),
    );

    expect(pickCard(world, 'p1', outside ?? 'mystery')).toBe(false);
  });

  it('banks one catch-up pick per two nights joined late', () => {
    const world = started([player()]);
    world.night = 4;
    ensurePlayer(world, 'late');

    expect(grantCatchUp(world, 'late')).toBe(2);
    expect(world.players.get('late')?.bankedPicks).toBe(2);

    endNight(world);

    expect(world.players.get('late')).toMatchObject({ picksRemaining: 3, bankedPicks: 0 });
  });

  it('awards nothing before the run starts', () => {
    const world = makeWorld();
    ensurePlayer(world, 'p1');

    expect(grantCatchUp(world, 'p1')).toBe(0);
  });

  it('issues the offer immediately to a dawn joiner', () => {
    const world = started([player()]);
    world.night = 4;
    world.phase = NIGHT_PHASE.dawn;
    world.dawnRemainingMs = 500;
    ensurePlayer(world, 'late');

    expect(grantCatchUp(world, 'late')).toBe(2);
    expect(world.players.get('late')).toMatchObject({ picksRemaining: 3, ready: false });
    expect(world.players.get('late')?.offer).toHaveLength(3);
  });

  it('auto-picks the remaining offers on ready', () => {
    const world = started([player()]);
    endNight(world);
    const state = world.players.get('p1');
    expect(state).toBeDefined();
    if (state === undefined) {
      return;
    }
    state.picksRemaining = 2;
    beginDawnOffer(world, 'p1');

    setPlayerReady(world, 'p1', true);

    expect(state.picksRemaining).toBe(0);
    expect(state.ready).toBe(true);
    expect(totalStacks(world, 'p1')).toBe(2);
    expect(allPlayersReady(world, [player()])).toBe(true);
  });

  it('auto-picks every pending offer at the dawn timeout', () => {
    const players = [player('p1'), player('p2', 400, 300)];
    const world = started(players);
    endNight(world);
    for (const entry of players) {
      beginDawnOffer(world, entry.id);
    }
    world.dawnRemainingMs = 10;

    stepWorld(world, players, 10, 10);

    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.night).toBe(2);
    expect(totalStacks(world, 'p1')).toBe(1);
    expect(totalStacks(world, 'p2')).toBe(1);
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
