import { readFileSync, readdirSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { MAX_HP, NIGHT_PHASE, createRng } from '@emberfall/shared';

import {
  BASE_PLAYER_MAX_HP,
  PLAYER_RADIUS_PX,
  applyReport,
  createWorld,
  damageFire,
  ensurePlayer,
  evaluateEnd,
  isTargetable,
  recordKill,
  removePlayer,
  startCombat,
  stepWorld,
  type PlayerCombatState,
  type StateReport,
  type WorldState,
} from '../../server/src/sim/world.ts';

function report(overrides: Partial<StateReport> = {}): StateReport {
  return {
    playerId: 'p1',
    x: 640,
    y: 300,
    hp: MAX_HP,
    downed: false,
    ...overrides,
  };
}

function downPlayer(world: WorldState, playerId: string): PlayerCombatState {
  const state = ensurePlayer(world, playerId);
  state.hp = 0;
  state.downed = true;
  return state;
}

function freshPlayer(): PlayerCombatState {
  return {
    hp: BASE_PLAYER_MAX_HP,
    downed: false,
    kills: 0,
    embers: 0,
    emberPity: 0,
    loadout: {},
    tag: 0,
    offer: [],
    picksRemaining: 0,
    bankedPicks: 0,
    ready: false,
  };
}

describe('createWorld', () => {
  it('starts with a full fire, no players, and the room running', () => {
    const world = createWorld(createRng(1));

    expect(world.fireHp).toBe(100);
    expect(world.fireMaxHp).toBe(100);
    expect(world.ended).toBe(false);
    expect(world.players.size).toBe(0);
    expect(world.night).toBe(1);
    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.lightRadius).toBe(160);
    expect(world.started).toBe(false);
    expect(world.spawnQueue).toEqual([]);
    expect(world.projectiles).toEqual([]);
  });

  it('accepts a short night table for tests', () => {
    const world = createWorld(createRng(1), {
      nights: [{ night: 1, durationMs: 250, pulsePoints: 0 }],
      run: { nights: 1, dawnDurationMs: 100, dawnFireHeal: 15, reviveHpPercent: 0.5 },
    });

    expect(world.nightRemainingMs).toBe(250);
  });
});

describe('ensurePlayer', () => {
  it('creates full health once and returns the same state afterwards', () => {
    const world = createWorld(createRng(1));

    const first = ensurePlayer(world, 'p1');
    expect(first).toEqual(freshPlayer());

    first.hp = 30;
    const second = ensurePlayer(world, 'p1');
    expect(second).toBe(first);
    expect(second.hp).toBe(30);
    expect(world.players.size).toBe(1);
  });

  it('keeps players separate', () => {
    const world = createWorld(createRng(1));
    ensurePlayer(world, 'p1');
    ensurePlayer(world, 'p2');

    expect(world.players.size).toBe(2);
    expect(world.players.get('p1')).not.toBe(world.players.get('p2'));
  });
});

describe('removePlayer', () => {
  it('drops the state and recreates a fresh one on demand', () => {
    const world = createWorld(createRng(1));
    const state = ensurePlayer(world, 'p1');
    state.hp = 10;
    state.kills = 3;

    removePlayer(world, 'p1');
    expect(world.players.has('p1')).toBe(false);

    const fresh = ensurePlayer(world, 'p1');
    expect(fresh).toEqual(freshPlayer());
  });

  it('clears the shot and hit maps with the combat state', () => {
    const world = createWorld(createRng(1));
    ensurePlayer(world, 'p1');
    ensurePlayer(world, 'p2');
    world.shotSeq.set('p1', 4);
    world.shotSeq.set('p2', 7);
    world.shotOrigins.set('p1', new Map([[4, { x: 10, y: 20 }]]));
    world.shotOrigins.set('p2', new Map([[7, { x: 30, y: 40 }]]));
    world.hitTimes.set('p1', [100]);
    world.hitTimes.set('p2', [200]);

    removePlayer(world, 'p1');

    expect(world.players.has('p1')).toBe(false);
    expect(world.shotSeq.has('p1')).toBe(false);
    expect(world.shotOrigins.has('p1')).toBe(false);
    expect(world.hitTimes.has('p1')).toBe(false);
    expect(world.shotSeq.get('p2')).toBe(7);
    expect(world.shotOrigins.get('p2')?.get(7)).toEqual({ x: 30, y: 40 });
    expect(world.hitTimes.get('p2')).toEqual([200]);
  });

  it('ignores an unknown player', () => {
    const world = createWorld(createRng(1));
    expect(() => removePlayer(world, 'ghost')).not.toThrow();
  });
});

describe('applyReport', () => {
  it('stores a legal report unchanged', () => {
    const world = createWorld(createRng(1));

    const position = applyReport(world, { x: 640, y: 300 }, report({ hp: 60 }));

    expect(position).toEqual({ x: 640, y: 300 });
    expect(world.players.get('p1')).toEqual({ ...freshPlayer(), hp: 60 });
  });

  it('turns a 0 HP report into downed and forces HP to 0', () => {
    const world = createWorld(createRng(1));

    applyReport(world, { x: 640, y: 300 }, report({ hp: 0, downed: false }));

    expect(world.players.get('p1')).toMatchObject({ hp: 0, downed: true });
  });

  it('forces HP to 0 when the report says downed', () => {
    const world = createWorld(createRng(1));

    applyReport(world, { x: 640, y: 300 }, report({ hp: 40, downed: true }));

    expect(world.players.get('p1')).toMatchObject({ hp: 0, downed: true });
  });

  it('clamps HP above the maximum and below zero', () => {
    const world = createWorld(createRng(1));

    applyReport(world, { x: 640, y: 300 }, report({ hp: MAX_HP + 50 }));
    expect(world.players.get('p1')?.hp).toBe(MAX_HP);

    applyReport(world, { x: 640, y: 300 }, report({ hp: -20 }));
    expect(world.players.get('p1')).toMatchObject({ hp: 0, downed: true });
  });

  it('treats a non-finite HP report as 0 and downed', () => {
    const world = createWorld(createRng(1));

    applyReport(world, { x: 640, y: 300 }, report({ hp: Number.NaN }));

    expect(world.players.get('p1')).toMatchObject({ hp: 0, downed: true });
  });

  it('stops a walking player at the campsite wall', () => {
    const world = createWorld(createRng(1));

    // Obstacle at (180, 100, 180, 60); radius 6 means the top face is y = 94.
    const position = applyReport(world, { x: 270, y: 60 }, report({ x: 270, y: 130 }));

    expect(position.x).toBe(270);
    expect(position.y).toBeCloseTo(100 - PLAYER_RADIUS_PX, 5);
  });

  it('resolves a report from inside an obstacle to the nearest face', () => {
    const world = createWorld(createRng(1));

    const position = applyReport(world, { x: 640, y: 300 }, report({ x: 270, y: 130 }));

    expect(position).toEqual({ x: 270, y: 94 });
  });

  it('clamps a position outside the arena to the player inset', () => {
    const world = createWorld(createRng(1));

    const position = applyReport(world, { x: 640, y: 300 }, report({ x: -100, y: 5000 }));

    expect(position).toEqual({ x: PLAYER_RADIUS_PX, y: 720 - PLAYER_RADIUS_PX });
  });
});

describe('damageFire', () => {
  it('subtracts damage and reports what was applied', () => {
    const world = createWorld(createRng(1));

    expect(damageFire(world, 30)).toBe(30);
    expect(world.fireHp).toBe(70);
    expect(world.ended).toBe(false);
  });

  it('clamps at zero, ends once, and ignores later damage', () => {
    const world = createWorld(createRng(1));

    expect(damageFire(world, 80)).toBe(80);
    expect(damageFire(world, 50)).toBe(20);
    expect(world.fireHp).toBe(0);
    expect(world.ended).toBe(true);

    expect(damageFire(world, 10)).toBe(0);
    expect(world.fireHp).toBe(0);
    expect(world.ended).toBe(true);
  });

  it('ignores non-finite and non-positive amounts', () => {
    const world = createWorld(createRng(1));

    expect(damageFire(world, 0)).toBe(0);
    expect(damageFire(world, -5)).toBe(0);
    expect(damageFire(world, Number.NaN)).toBe(0);
    expect(damageFire(world, Number.POSITIVE_INFINITY)).toBe(0);
    expect(world.fireHp).toBe(100);
    expect(world.ended).toBe(false);
  });
});

describe('evaluateEnd', () => {
  it('does not end an empty room', () => {
    const world = createWorld(createRng(1));

    evaluateEnd(world, []);

    expect(world.ended).toBe(false);
  });

  it('does not end while a player is targetable', () => {
    const world = createWorld(createRng(1));
    ensurePlayer(world, 'p1');
    downPlayer(world, 'p2');

    evaluateEnd(world, [{ id: 'p1' }, { id: 'p2' }]);

    expect(world.ended).toBe(false);
  });

  it('ends when every player is downed', () => {
    const world = createWorld(createRng(1));
    downPlayer(world, 'p1');
    downPlayer(world, 'p2');

    evaluateEnd(world, [{ id: 'p1' }, { id: 'p2' }]);

    expect(world.ended).toBe(true);
  });

  it('ends when the fire is out even with healthy players', () => {
    const world = createWorld(createRng(1));
    ensurePlayer(world, 'p1');
    damageFire(world, 100);

    evaluateEnd(world, [{ id: 'p1' }]);

    expect(world.ended).toBe(true);
  });

  it('never returns to running once ended', () => {
    const world = createWorld(createRng(1));
    downPlayer(world, 'p1');
    evaluateEnd(world, [{ id: 'p1' }]);
    expect(world.ended).toBe(true);

    ensurePlayer(world, 'p2');
    evaluateEnd(world, [{ id: 'p1' }, { id: 'p2' }]);
    expect(world.ended).toBe(true);
  });
});

describe('isTargetable', () => {
  it('accepts only an awake player with positive HP', () => {
    expect(isTargetable({ hp: 10, downed: false })).toBe(true);
    expect(isTargetable({ hp: 0, downed: false })).toBe(false);
    expect(isTargetable({ hp: 10, downed: true })).toBe(false);
  });
});

describe('recordKill', () => {
  it('increments the kill count per player', () => {
    const world = createWorld(createRng(1));

    recordKill(world, 'p1');
    recordKill(world, 'p1');
    recordKill(world, 'p2');

    expect(world.players.get('p1')?.kills).toBe(2);
    expect(world.players.get('p2')?.kills).toBe(1);
  });

  it('creates a missing player before counting', () => {
    const world = createWorld(createRng(1));

    recordKill(world, 'late');

    expect(world.players.get('late')).toEqual({ ...freshPlayer(), kills: 1 });
  });
});

describe('simulation determinism', () => {
  const players = [{ id: 'p1', x: 640, y: 300 }];

  function fought(seed: number): WorldState {
    const world = createWorld(createRng(seed));
    ensurePlayer(world, 'p1');
    startCombat(world, players);
    let nowMs = 0;
    for (let step = 0; step < 40; step += 1) {
      nowMs += 50;
      stepWorld(world, players, nowMs, 50);
    }
    return world;
  }

  it('spawns and steps identically for the same seed', () => {
    expect(fought(7).enemies).toEqual(fought(7).enemies);
  });

  it('differs for another seed', () => {
    expect(fought(8).enemies).not.toEqual(fought(7).enemies);
  });

  it('never uses Math.random in the simulation source', () => {
    const directory = new URL('../../server/src/sim/', import.meta.url);
    const files = readdirSync(directory).filter((name) => name.endsWith('.ts'));

    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(new URL(file, directory), 'utf8');
      expect(source, `${file} must use the seeded RNG`).not.toContain('Math.random');
    }
  });
});
