import { describe, expect, it } from 'vitest';

import { MAX_HP } from '@emberfall/shared';

import {
  PLAYER_RADIUS_PX,
  applyReport,
  createWorld,
  damageFire,
  ensurePlayer,
  evaluateEnd,
  isTargetable,
  recordKill,
  removePlayer,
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

describe('createWorld', () => {
  it('starts with a full fire, no players, and the room running', () => {
    const world = createWorld();

    expect(world.fireHp).toBe(100);
    expect(world.fireMaxHp).toBe(100);
    expect(world.ended).toBe(false);
    expect(world.players.size).toBe(0);
  });
});

describe('ensurePlayer', () => {
  it('creates full health once and returns the same state afterwards', () => {
    const world = createWorld();

    const first = ensurePlayer(world, 'p1');
    expect(first).toEqual({ hp: MAX_HP, downed: false, kills: 0 });

    first.hp = 30;
    const second = ensurePlayer(world, 'p1');
    expect(second).toBe(first);
    expect(second.hp).toBe(30);
    expect(world.players.size).toBe(1);
  });

  it('keeps players separate', () => {
    const world = createWorld();
    ensurePlayer(world, 'p1');
    ensurePlayer(world, 'p2');

    expect(world.players.size).toBe(2);
    expect(world.players.get('p1')).not.toBe(world.players.get('p2'));
  });
});

describe('removePlayer', () => {
  it('drops the state and recreates a fresh one on demand', () => {
    const world = createWorld();
    const state = ensurePlayer(world, 'p1');
    state.hp = 10;
    state.kills = 3;

    removePlayer(world, 'p1');
    expect(world.players.has('p1')).toBe(false);

    const fresh = ensurePlayer(world, 'p1');
    expect(fresh).toEqual({ hp: MAX_HP, downed: false, kills: 0 });
  });

  it('ignores an unknown player', () => {
    const world = createWorld();
    expect(() => removePlayer(world, 'ghost')).not.toThrow();
  });
});

describe('applyReport', () => {
  it('stores a legal report unchanged', () => {
    const world = createWorld();

    const position = applyReport(world, { x: 640, y: 300 }, report({ hp: 60 }));

    expect(position).toEqual({ x: 640, y: 300 });
    expect(world.players.get('p1')).toEqual({ hp: 60, downed: false, kills: 0 });
  });

  it('turns a 0 HP report into downed and forces HP to 0', () => {
    const world = createWorld();

    applyReport(world, { x: 640, y: 300 }, report({ hp: 0, downed: false }));

    expect(world.players.get('p1')).toMatchObject({ hp: 0, downed: true });
  });

  it('forces HP to 0 when the report says downed', () => {
    const world = createWorld();

    applyReport(world, { x: 640, y: 300 }, report({ hp: 40, downed: true }));

    expect(world.players.get('p1')).toMatchObject({ hp: 0, downed: true });
  });

  it('clamps HP above the maximum and below zero', () => {
    const world = createWorld();

    applyReport(world, { x: 640, y: 300 }, report({ hp: MAX_HP + 50 }));
    expect(world.players.get('p1')?.hp).toBe(MAX_HP);

    applyReport(world, { x: 640, y: 300 }, report({ hp: -20 }));
    expect(world.players.get('p1')).toMatchObject({ hp: 0, downed: true });
  });

  it('treats a non-finite HP report as 0 and downed', () => {
    const world = createWorld();

    applyReport(world, { x: 640, y: 300 }, report({ hp: Number.NaN }));

    expect(world.players.get('p1')).toMatchObject({ hp: 0, downed: true });
  });

  it('stops a walking player at the campsite wall', () => {
    const world = createWorld();

    // Obstacle at (180, 100, 180, 60); radius 6 means the top face is y = 94.
    const position = applyReport(world, { x: 270, y: 60 }, report({ x: 270, y: 130 }));

    expect(position.x).toBe(270);
    expect(position.y).toBeCloseTo(100 - PLAYER_RADIUS_PX, 5);
  });

  it('resolves a report from inside an obstacle to the nearest face', () => {
    const world = createWorld();

    const position = applyReport(world, { x: 640, y: 300 }, report({ x: 270, y: 130 }));

    expect(position).toEqual({ x: 270, y: 94 });
  });

  it('clamps a position outside the arena to the player inset', () => {
    const world = createWorld();

    const position = applyReport(world, { x: 640, y: 300 }, report({ x: -100, y: 5000 }));

    expect(position).toEqual({ x: PLAYER_RADIUS_PX, y: 720 - PLAYER_RADIUS_PX });
  });
});

describe('damageFire', () => {
  it('subtracts damage and reports what was applied', () => {
    const world = createWorld();

    expect(damageFire(world, 30)).toBe(30);
    expect(world.fireHp).toBe(70);
    expect(world.ended).toBe(false);
  });

  it('clamps at zero, ends once, and ignores later damage', () => {
    const world = createWorld();

    expect(damageFire(world, 80)).toBe(80);
    expect(damageFire(world, 50)).toBe(20);
    expect(world.fireHp).toBe(0);
    expect(world.ended).toBe(true);

    expect(damageFire(world, 10)).toBe(0);
    expect(world.fireHp).toBe(0);
    expect(world.ended).toBe(true);
  });

  it('ignores non-finite and non-positive amounts', () => {
    const world = createWorld();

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
    const world = createWorld();

    evaluateEnd(world, []);

    expect(world.ended).toBe(false);
  });

  it('does not end while a player is targetable', () => {
    const world = createWorld();
    ensurePlayer(world, 'p1');
    downPlayer(world, 'p2');

    evaluateEnd(world, [{ id: 'p1' }, { id: 'p2' }]);

    expect(world.ended).toBe(false);
  });

  it('ends when every player is downed', () => {
    const world = createWorld();
    downPlayer(world, 'p1');
    downPlayer(world, 'p2');

    evaluateEnd(world, [{ id: 'p1' }, { id: 'p2' }]);

    expect(world.ended).toBe(true);
  });

  it('ends when the fire is out even with healthy players', () => {
    const world = createWorld();
    ensurePlayer(world, 'p1');
    damageFire(world, 100);

    evaluateEnd(world, [{ id: 'p1' }]);

    expect(world.ended).toBe(true);
  });

  it('never returns to running once ended', () => {
    const world = createWorld();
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
    expect(isTargetable({ hp: 10, downed: false, kills: 0 })).toBe(true);
    expect(isTargetable({ hp: 0, downed: false, kills: 0 })).toBe(false);
    expect(isTargetable({ hp: 10, downed: true, kills: 0 })).toBe(false);
  });
});

describe('recordKill', () => {
  it('increments the kill count per player', () => {
    const world = createWorld();

    recordKill(world, 'p1');
    recordKill(world, 'p1');
    recordKill(world, 'p2');

    expect(world.players.get('p1')?.kills).toBe(2);
    expect(world.players.get('p2')?.kills).toBe(1);
  });

  it('creates a missing player before counting', () => {
    const world = createWorld();

    recordKill(world, 'late');

    expect(world.players.get('late')).toEqual({ hp: MAX_HP, downed: false, kills: 1 });
  });
});
