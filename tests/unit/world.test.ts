import { readFileSync, readdirSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { MAX_HP, NIGHT_PHASE, createRng } from '@emberfall/shared';
import {
  BRUTE,
  CAMPSITE,
  CARDS,
  CINDER,
  DEFAULT_WEAPON_ID,
  NEEDLE,
  SCATTER,
  REVIVE,
  SHADE,
  SPITTER,
  STOKE,
  SWARMLING,
  enemyByKind,
} from '@emberfall/content';

import { statsFor } from '../../server/src/sim/loadout.ts';
import {
  BASE_PLAYER_MAX_HP,
  PLAYER_RADIUS_PX,
  acceptHit,
  applyReport,
  beginDawnOffer,
  createWorld,
  damageFire,
  endNight,
  ensurePlayer,
  evaluateEnd,
  flareTier,
  isTargetable,
  jumpToNight,
  pickCard,
  kindsClearedByTier,
  recordKill,
  removePlayer,
  restartRun,
  revivePlayer,
  settleIneligibleStoke,
  settleStoke,
  startCombat,
  startNextNight,
  startStoke,
  stepWorld,
  stopStoke,
  tickBleedout,
  type EnemyState,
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

/** A requester and target standing 10 px apart, well inside revive range. */
function revivablePositions(): ReadonlyMap<string, { x: number; y: number }> {
  return new Map([
    ['p1', { x: 640, y: 300 }],
    ['p2', { x: 650, y: 300 }],
  ]);
}

function freshPlayer(): PlayerCombatState {
  return {
    hp: BASE_PLAYER_MAX_HP,
    shield: 0,
    shieldUntilMs: 0,
    downed: false,
    bleedoutMs: 0,
    revives: 0,
    lastHelpPingAtMs: 0,
    reviveGraceUntilMs: 0,
    kills: 0,
    embers: 0,
    emberPity: 0,
    loadout: {},
    weaponId: DEFAULT_WEAPON_ID,
    tag: 0,
    offer: [],
    picksRemaining: 0,
    bankedPicks: 0,
    ready: false,
    lastPosition: { x: CAMPSITE.fire.x, y: CAMPSITE.fire.y },
    stokeStartMs: null,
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
    expect(world.players.get('p1')).toEqual({
      ...freshPlayer(),
      hp: 60,
      lastPosition: { x: 640, y: 300 },
    });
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

describe('bleedout lifecycle', () => {
  it('arms the clock on the alive-to-down transition and never resets it', () => {
    const world = createWorld(createRng(1));

    applyReport(world, { x: 640, y: 300 }, report({ hp: 0 }));
    const state = ensurePlayer(world, 'p1');
    expect(state.bleedoutMs).toBe(REVIVE.bleedoutMs);

    state.bleedoutMs = 4000;
    applyReport(world, { x: 640, y: 300 }, report({ hp: 0, downed: true }));
    expect(state.bleedoutMs).toBe(4000);
  });

  it('keeps a downed player down when a state report claims HP', () => {
    const world = createWorld(createRng(1));
    applyReport(world, { x: 640, y: 300 }, report({ hp: 0 }));
    const state = ensurePlayer(world, 'p1');
    const armed = state.bleedoutMs;

    applyReport(world, { x: 640, y: 300 }, report({ hp: 50, downed: false }));

    expect(state).toMatchObject({ hp: 0, downed: true, bleedoutMs: armed });
  });

  it('accepts the next report after a server grant', () => {
    const world = createWorld(createRng(1));
    applyReport(world, { x: 640, y: 300 }, report({ playerId: 'p2', hp: 0 }));
    ensurePlayer(world, 'p1');

    const outcome = revivePlayer(world, 'p1', 'p2', revivablePositions());
    expect(outcome.ok).toBe(true);

    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 40 }));

    expect(world.players.get('p2')).toMatchObject({ hp: 40, downed: false, bleedoutMs: 0 });
  });
});

describe('stale reports after a revive', () => {
  function revivedWorld(): WorldState {
    const world = createWorld(createRng(1));
    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 0 }));
    ensurePlayer(world, 'p1');
    expect(revivePlayer(world, 'p1', 'p2', revivablePositions()).ok).toBe(true);
    return world;
  }

  it('absorbs a down report sent before the client learned of the grant', () => {
    const world = revivedWorld();
    const target = ensurePlayer(world, 'p2');

    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 0, downed: true }));

    expect(target).toMatchObject({ hp: 50, downed: false, bleedoutMs: 0 });
    expect(target.reviveGraceUntilMs).toBeGreaterThan(world.simTimeMs);

    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 40 }));

    expect(target.reviveGraceUntilMs).toBe(0);
    expect(target).toMatchObject({ hp: 40, downed: false, bleedoutMs: 0 });

    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 0 }));

    expect(target).toMatchObject({ hp: 0, downed: true, bleedoutMs: REVIVE.bleedoutMs });
  });

  it('accepts a down report once the grace has expired', () => {
    const world = revivedWorld();
    const target = ensurePlayer(world, 'p2');
    world.simTimeMs += 1000;

    applyReport(world, { x: 650, y: 300 }, report({ playerId: 'p2', hp: 0, downed: true }));

    expect(target.reviveGraceUntilMs).toBe(0);
    expect(target).toMatchObject({ hp: 0, downed: true, bleedoutMs: REVIVE.bleedoutMs });
  });

  it('absorbs a stale down report after a dawn revive', () => {
    const world = createWorld(createRng(1));
    downPlayer(world, 'p1');
    endNight(world);
    const state = ensurePlayer(world, 'p1');
    const hp = state.hp;

    applyReport(world, { x: 640, y: 300 }, report({ hp: 0, downed: true }));

    expect(state).toMatchObject({ hp, downed: false, bleedoutMs: 0 });
    expect(state.reviveGraceUntilMs).toBeGreaterThan(world.simTimeMs);
  });
});

describe('acceptHit Last Ember ceiling', () => {
  function worldWithShade(): { world: WorldState; enemy: EnemyState } {
    const world = createWorld(createRng(1));
    const shooter = ensurePlayer(world, 'shooter');
    shooter.loadout = { night_eyes: 1 };
    const enemy: EnemyState = {
      id: 1,
      kind: SHADE.kind,
      x: 100,
      y: 300,
      hp: 10_000,
      maxHp: 10_000,
      behavior: SHADE.behavior,
      nextContactAtMs: 0,
      nextAttackAtMs: 0,
      fuseAtMs: 0,
      burn: null,
    };
    world.enemies = [enemy];
    return { world, enemy };
  }

  function lastEmberDamage(loadout: Record<string, number>): number {
    const stats = statsFor(loadout, CARDS);
    return stats.damage * stats.outsideLightDamageMultiplier * (1 + REVIVE.lastEmberDamagePct);
  }

  it('accepts a 1.25x hit while two are down, inside and outside the light', () => {
    const { world, enemy } = worldWithShade();
    downPlayer(world, 'p2');
    downPlayer(world, 'p3');
    const loadout = { night_eyes: 1 };
    const inside = statsFor(loadout, CARDS).damage * (1 + REVIVE.lastEmberDamagePct);
    const outside = lastEmberDamage(loadout);

    expect(acceptHit(world, 'shooter', enemy.id, inside, { x: 100, y: 300 }, 0)).toMatchObject({
      accepted: true,
    });
    expect(acceptHit(world, 'shooter', enemy.id, outside, { x: 100, y: 300 }, 1)).toMatchObject({
      accepted: true,
    });
  });

  it('rejects the same hit with only one player down', () => {
    const { world, enemy } = worldWithShade();
    ensurePlayer(world, 'p3');
    downPlayer(world, 'p2');
    const loadout = { night_eyes: 1 };
    const inside = statsFor(loadout, CARDS).damage * (1 + REVIVE.lastEmberDamagePct);
    const outside = lastEmberDamage(loadout);

    expect(acceptHit(world, 'shooter', enemy.id, inside, { x: 100, y: 300 }, 0)).toEqual({
      accepted: false,
      reason: 'damage',
      enemyHp: enemy.hp,
    });
    expect(acceptHit(world, 'shooter', enemy.id, outside, { x: 100, y: 300 }, 1)).toMatchObject({
      accepted: false,
      reason: 'damage',
    });
  });
});

describe('tickBleedout', () => {
  const outsideLight = [{ id: 'p1', x: 1200, y: 650 }];
  const insideLight = [{ id: 'p1', x: CAMPSITE.fire.x + 10, y: CAMPSITE.fire.y }];

  function downedWorld(bleedoutMs: number): WorldState {
    const world = createWorld(createRng(1));
    const state = ensurePlayer(world, 'p1');
    state.hp = 0;
    state.downed = true;
    state.bleedoutMs = bleedoutMs;
    return world;
  }

  it('removes one ms per ms outside the firelight', () => {
    const world = downedWorld(5000);

    tickBleedout(world, outsideLight, 1000);

    expect(world.players.get('p1')?.bleedoutMs).toBe(4000);
  });

  it('removes half speed inside the firelight', () => {
    const world = downedWorld(5000);

    tickBleedout(world, insideLight, 1000);

    expect(world.players.get('p1')?.bleedoutMs).toBe(4500);
  });

  it('clamps at zero and leaves the player downed', () => {
    const world = downedWorld(100);

    tickBleedout(world, outsideLight, 1000);
    tickBleedout(world, outsideLight, 1000);

    expect(world.players.get('p1')).toMatchObject({ bleedoutMs: 0, downed: true, hp: 0 });
  });

  it('leaves an alive player clock alone', () => {
    const world = createWorld(createRng(1));
    ensurePlayer(world, 'p1');

    tickBleedout(world, outsideLight, 1000);

    expect(world.players.get('p1')?.bleedoutMs).toBe(0);
  });

  it('clears the clock and revives at dawn', () => {
    const world = downedWorld(5000);

    endNight(world);

    expect(world.players.get('p1')).toMatchObject({
      downed: false,
      hp: Math.floor(BASE_PLAYER_MAX_HP * world.run.reviveHpPercent),
      bleedoutMs: 0,
    });
  });

  it('still wipes the run when every timer expires on one tick', () => {
    const world = createWorld(createRng(1), {
      nights: [{ night: 1, durationMs: 10_000, pulsePoints: 0 }],
    });
    const roster = [
      { id: 'p1', x: 1200, y: 650 },
      { id: 'p2', x: 1220, y: 650 },
    ];
    for (const player of roster) {
      const state = ensurePlayer(world, player.id);
      state.hp = 0;
      state.downed = true;
      state.bleedoutMs = 10;
    }
    startCombat(world, roster);

    stepWorld(world, roster, 0, 50);

    expect(world.ended).toBe(true);
    expect(world.phase).toBe(NIGHT_PHASE.defeat);
  });
});

describe('revivePlayer', () => {
  function downedTarget(bleedoutMs = REVIVE.bleedoutMs): WorldState {
    const world = createWorld(createRng(1));
    ensurePlayer(world, 'p1');
    const target = ensurePlayer(world, 'p2');
    target.hp = 0;
    target.downed = true;
    target.bleedoutMs = bleedoutMs;
    return world;
  }

  it('grants the run revive percentage and counts the revive', () => {
    const world = downedTarget();

    const outcome = revivePlayer(world, 'p1', 'p2', revivablePositions());

    expect(outcome).toEqual({
      ok: true,
      hp: Math.floor(BASE_PLAYER_MAX_HP * world.run.reviveHpPercent),
      shield: 0,
      reviverShield: 0,
      shieldMs: 0,
    });
    expect(world.players.get('p2')).toMatchObject({ hp: 50, downed: false, bleedoutMs: 0 });
    expect(world.players.get('p1')?.revives).toBe(1);
  });

  it('accepts a revive at the range plus tolerance boundary', () => {
    const world = downedTarget();
    const positions = new Map([
      ['p1', { x: 640, y: 300 }],
      ['p2', { x: 640 + REVIVE.rangePx + REVIVE.rangeTolerancePx, y: 300 }],
    ]);

    expect(revivePlayer(world, 'p1', 'p2', positions).ok).toBe(true);
  });

  it('rejects a missing or downed requester', () => {
    expect(revivePlayer(downedTarget(), 'ghost', 'p2', revivablePositions())).toEqual({
      ok: false,
      reason: 'alive',
    });

    const world = downedTarget();
    const requester = ensurePlayer(world, 'p1');
    requester.downed = true;
    expect(revivePlayer(world, 'p1', 'p2', revivablePositions())).toEqual({
      ok: false,
      reason: 'alive',
    });
  });

  it('rejects a self revive before the target checks', () => {
    expect(revivePlayer(downedTarget(), 'p1', 'p1', revivablePositions())).toEqual({
      ok: false,
      reason: 'self',
    });
  });

  it('rejects a missing target', () => {
    expect(revivePlayer(downedTarget(), 'p1', 'ghost', revivablePositions())).toEqual({
      ok: false,
      reason: 'no_target',
    });
  });

  it('rejects a target that is already up', () => {
    const world = downedTarget();
    const target = ensurePlayer(world, 'p2');
    target.downed = false;
    target.hp = 100;

    expect(revivePlayer(world, 'p1', 'p2', revivablePositions())).toEqual({
      ok: false,
      reason: 'target_alive',
    });
  });

  it('rejects an expired target', () => {
    expect(revivePlayer(downedTarget(0), 'p1', 'p2', revivablePositions())).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('rejects outside a live night', () => {
    const world = downedTarget();
    world.phase = NIGHT_PHASE.dawn;
    expect(revivePlayer(world, 'p1', 'p2', revivablePositions())).toEqual({
      ok: false,
      reason: 'phase',
    });

    const ended = downedTarget();
    ended.ended = true;
    expect(revivePlayer(ended, 'p1', 'p2', revivablePositions())).toEqual({
      ok: false,
      reason: 'phase',
    });
  });

  it('rejects beyond range plus tolerance', () => {
    const world = downedTarget();
    const positions = new Map([
      ['p1', { x: 640, y: 300 }],
      ['p2', { x: 640 + REVIVE.rangePx + REVIVE.rangeTolerancePx + 1, y: 300 }],
    ]);

    expect(revivePlayer(world, 'p1', 'p2', positions)).toEqual({ ok: false, reason: 'range' });
  });

  it('grants once on a double call and clamps the revive count', () => {
    const world = downedTarget();

    expect(revivePlayer(world, 'p1', 'p2', revivablePositions()).ok).toBe(true);
    expect(revivePlayer(world, 'p1', 'p2', revivablePositions())).toEqual({
      ok: false,
      reason: 'target_alive',
    });
    expect(world.players.get('p1')?.revives).toBe(1);

    const capped = downedTarget();
    const requester = ensurePlayer(capped, 'p1');
    requester.revives = 255;
    expect(revivePlayer(capped, 'p1', 'p2', revivablePositions()).ok).toBe(true);
    expect(requester.revives).toBe(255);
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

  it('never reads Date.now in the simulation source', () => {
    const directory = new URL('../../server/src/sim/', import.meta.url);
    const files = readdirSync(directory).filter((name) => name.endsWith('.ts'));

    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(new URL(file, directory), 'utf8');
      expect(source, `${file} must take its clock from the tick loop`).not.toContain('Date.now(');
    }
  });
});

/** A live night-one room with one player standing at the fire. */
function stokeWorld(): WorldState {
  const world = createWorld(createRng(1));
  ensurePlayer(world, 'p1');
  startCombat(world, [{ id: 'p1', x: CAMPSITE.fire.x, y: CAMPSITE.fire.y }]);
  return world;
}

function enemyAt(id: number, kind: number): EnemyState {
  const config = enemyByKind(kind);
  if (config === undefined) {
    throw new Error(`no enemy with kind ${kind}`);
  }
  return {
    id,
    kind,
    x: 100,
    y: 300,
    hp: config.hp,
    maxHp: config.hp,
    behavior: config.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
  };
}

function flareWorld(kinds: readonly number[], charge: number): WorldState {
  const world = stokeWorld();
  world.enemies = kinds.map((kind, index) => enemyAt(index + 1, kind));
  world.flareCharge = charge;
  world.fireHp = 60;
  return world;
}

describe('stoke sessions', () => {
  it('credits the full ceiling after three seconds', () => {
    const world = stokeWorld();

    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 3000;
    expect(stopStoke(world, 'p1', 100)).toBeNull();

    expect(world.flareCharge).toBe(100);
    expect(world.flareLastStokerId).toBe('p1');
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
  });

  it('floors a one-second session to 33 charge', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1000;
    stopStoke(world, 'p1', 100);

    expect(world.flareCharge).toBe(33);
  });

  it('keeps only the earned part of an oversized release and caps the total', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 90);
    expect(world.flareCharge).toBe(50);

    startStoke(world, 'p1');
    world.simTimeMs = 3000;
    stopStoke(world, 'p1', 100);
    expect(world.flareCharge).toBe(100);
  });

  it('bills a stoke opened before the first tick from the sim clock', () => {
    const world = stokeWorld();
    // A fresh room is created between ticks, so the world has never been stepped.
    expect(world.wallClockMs).toBe(0);
    expect(startStoke(world, 'p1')).toBeNull();
    // The room's first tick stamps a real epoch clock; subtracting the sentinel
    // would read as 1970 and saturate the ceiling.
    stepWorld(world, [], 1_700_000_000_000, 50);
    // The first tick backfills the receipt, so the channel is anchored to real
    // time from that instant rather than staying on the sentinel forever.
    expect(world.stokeChannelReceiptMs).toBe(1_700_000_000_000);
    world.simTimeMs = 1000;
    world.wallClockMs = 1_700_000_000_050;

    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(world.flareCharge).toBe(33);
  });

  it('lets the backfilled receipt bound a hold starved of sim ticks', () => {
    const world = stokeWorld();
    expect(startStoke(world, 'p1')).toBeNull();
    stepWorld(world, [], 1_700_000_000_000, 50);
    // Three real seconds pass but the loop only manages 200 ms of sim time;
    // without the backfill the receipt would stay null and this would credit 6.
    world.simTimeMs = 200;
    world.wallClockMs = 1_700_000_003_000;

    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(world.flareCharge).toBe(100);
  });

  it('shares one 3 s channel between two concurrent stokers', () => {
    const world = stokeWorld();
    ensurePlayer(world, 'p2');
    expect(startStoke(world, 'p1')).toBeNull();
    expect(startStoke(world, 'p2')).toBeNull();

    world.simTimeMs = 1500;
    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(stopStoke(world, 'p2', 100)).toBeNull();
    expect(world.flareCharge).toBe(50);
  });

  it('lets two concurrent stokers finish at 100 only at 3 s', () => {
    const world = stokeWorld();
    ensurePlayer(world, 'p2');
    expect(startStoke(world, 'p1')).toBeNull();
    expect(startStoke(world, 'p2')).toBeNull();

    world.simTimeMs = 2999;
    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(stopStoke(world, 'p2', 100)).toBeNull();
    expect(world.flareCharge).toBe(99);

    expect(startStoke(world, 'p1')).toBeNull();
    expect(startStoke(world, 'p2')).toBeNull();
    world.simTimeMs = 6000;
    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(stopStoke(world, 'p2', 100)).toBeNull();
    expect(world.flareCharge).toBe(100);
  });

  it('gives a later stoker a fresh channel once the previous one closed', () => {
    const world = stokeWorld();
    ensurePlayer(world, 'p2');
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 100);
    expect(world.flareCharge).toBe(50);

    startStoke(world, 'p2');
    world.simTimeMs = 3000;
    stopStoke(world, 'p2', 100);
    expect(world.flareCharge).toBe(100);
  });

  it('does not let four concurrent stokers beat the shared ceiling', () => {
    const world = stokeWorld();
    for (const id of ['p2', 'p3', 'p4']) {
      ensurePlayer(world, id);
    }
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      expect(startStoke(world, id)).toBeNull();
    }

    world.simTimeMs = 1500;
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      expect(stopStoke(world, id, 100)).toBeNull();
    }
    expect(world.flareCharge).toBe(50);
  });

  it('refuses a second stop without crediting anything', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 50);

    expect(stopStoke(world, 'p1', 100)).toBe('not_stoking');
    expect(world.flareCharge).toBe(50);
    expect(world.flareLastStokerId).toBe('p1');
  });

  it('keeps the original start time on a repeat start', () => {
    const world = stokeWorld();
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 1000;
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 2000;
    stopStoke(world, 'p1', 100);

    expect(world.flareCharge).toBe(66);
  });

  it('refuses an out-of-range start', () => {
    const world = stokeWorld();
    applyReport(
      world,
      CAMPSITE.fire,
      report({
        x: CAMPSITE.fire.x + 200,
        y: CAMPSITE.fire.y,
      }),
    );

    expect(startStoke(world, 'p1')).toBe('range');
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
  });

  it('accepts one pixel past the reported range but refuses past the latency allowance', () => {
    const near = stokeWorld();
    ensurePlayer(near, 'p1').lastPosition = {
      x: CAMPSITE.fire.x + STOKE.rangePx + 1,
      y: CAMPSITE.fire.y,
    };
    expect(startStoke(near, 'p1')).toBeNull();

    const late = stokeWorld();
    ensurePlayer(late, 'p1').lastPosition = {
      x: CAMPSITE.fire.x + STOKE.rangePx + STOKE.rangeTolerancePx + 1,
      y: CAMPSITE.fire.y,
    };
    expect(startStoke(late, 'p1')).toBe('range');
  });

  it('refuses downed, missing, paused, ended, dead-fire, and non-night starters', () => {
    const downed = stokeWorld();
    downPlayer(downed, 'p1');
    expect(startStoke(downed, 'p1')).toBe('downed');
    expect(startStoke(downed, 'ghost')).toBe('downed');

    const paused = stokeWorld();
    paused.paused = true;
    expect(startStoke(paused, 'p1')).toBe('paused');

    const ended = stokeWorld();
    ended.ended = true;
    expect(startStoke(ended, 'p1')).toBe('ended');

    const noFire = stokeWorld();
    noFire.fireHp = 0;
    expect(startStoke(noFire, 'p1')).toBe('fire');

    const unstarted = createWorld(createRng(1));
    ensurePlayer(unstarted, 'p1');
    expect(startStoke(unstarted, 'p1')).toBe('phase');

    const dawn = stokeWorld();
    dawn.phase = NIGHT_PHASE.dawn;
    expect(startStoke(dawn, 'p1')).toBe('phase');
  });

  it('settles an open session from the server clock, ignoring a client number', () => {
    const world = stokeWorld();
    const state = ensurePlayer(world, 'p1');
    startStoke(world, 'p1');
    world.simTimeMs = 3000;

    settleStoke(world, state);

    expect(world.flareCharge).toBe(100);
    expect(world.flareLastStokerId).toBe('p1');
    expect(state.stokeStartMs).toBeNull();
    settleStoke(world, state);
    expect(world.flareCharge).toBe(100);
  });

  it('does not credit a stop or settle after a session was closed', () => {
    const world = stokeWorld();
    world.flareCharge = 20;
    world.flareLastStokerId = 'p2';
    const state = ensurePlayer(world, 'p1');

    expect(stopStoke(world, 'p1', 100)).toBe('not_stoking');
    settleStoke(world, state);

    expect(world.flareCharge).toBe(20);
    expect(world.flareLastStokerId).toBe('p2');
  });

  it('settles an out-of-range stoker with the part already earned', () => {
    const world = stokeWorld();
    const state = ensurePlayer(world, 'p1');
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 1000;

    state.lastPosition = {
      x: CAMPSITE.fire.x + STOKE.rangePx + STOKE.rangeTolerancePx + 1,
      y: CAMPSITE.fire.y,
    };
    settleIneligibleStoke(world);

    expect(world.flareCharge).toBe(33);
    expect(state.stokeStartMs).toBeNull();
    expect(stopStoke(world, 'p1', 100)).toBe('not_stoking');
    expect(world.flareCharge).toBe(33);
  });

  it('settles an open session while the room is paused', () => {
    const world = stokeWorld();
    const state = ensurePlayer(world, 'p1');
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 500;
    world.paused = true;

    settleIneligibleStoke(world);

    expect(world.flareCharge).toBe(16);
    expect(state.stokeStartMs).toBeNull();
  });

  it('leaves an in-range, alive stoker open', () => {
    const world = stokeWorld();
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 1000;

    settleIneligibleStoke(world);

    expect(world.players.get('p1')?.stokeStartMs).toBe(0);
    expect(world.flareCharge).toBe(0);
    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(world.flareCharge).toBe(33);
  });

  it('settles the open session when a player goes down, before embers drop', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 3000;

    applyReport(
      world,
      CAMPSITE.fire,
      report({
        x: CAMPSITE.fire.x,
        y: CAMPSITE.fire.y,
        hp: 0,
      }),
    );

    expect(world.flareCharge).toBe(100);
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
    expect(world.players.get('p1')?.downed).toBe(true);
  });

  it('settles the open session when a player leaves', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;

    removePlayer(world, 'p1');

    expect(world.flareCharge).toBe(50);
    expect(world.flareLastStokerId).toBe('p1');
    expect(world.players.size).toBe(0);
  });

  it('settles every open session before the fire death ends the run', () => {
    const world = stokeWorld();
    ensurePlayer(world, 'p2');
    startStoke(world, 'p1');
    startStoke(world, 'p2');
    world.simTimeMs = 3000;

    damageFire(world, world.fireHp);

    expect(world.flareCharge).toBe(100);
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
    expect(world.players.get('p2')?.stokeStartMs).toBeNull();
    expect(world.ended).toBe(true);
  });

  it('keeps charge across nights and clears open sessions on a jump', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 50);

    startNextNight(world);
    expect(world.flareCharge).toBe(50);

    startStoke(world, 'p1');
    expect(jumpToNight(world, 1)).toBe(true);
    expect(world.flareCharge).toBe(50);
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
  });

  it('clears all flare state on restart', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 50);
    world.lastFlare = { charge: 50, tier: 1, cleared: 1, emberHeal: 5 };

    restartRun(world, [{ id: 'p1', x: CAMPSITE.fire.x, y: CAMPSITE.fire.y }]);

    expect(world.flareCharge).toBe(0);
    expect(world.flareLastStokerId).toBeNull();
    expect(world.lastFlare).toBeNull();
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
  });
});

describe('dawn flare tiers', () => {
  it('resolves the tier table at the two thresholds', () => {
    expect(flareTier(20)).toBe(0);
    expect(flareTier(33)).toBe(0);
    expect(flareTier(34)).toBe(1);
    expect(flareTier(50)).toBe(1);
    expect(flareTier(66)).toBe(1);
    expect(flareTier(67)).toBe(2);
    expect(flareTier(80)).toBe(2);
    expect(flareTier(100)).toBe(2);
  });

  it('clears the declared kinds per tier', () => {
    expect(kindsClearedByTier(0)).toEqual([SWARMLING.kind, SPITTER.kind]);
    expect(kindsClearedByTier(1)).toEqual([SHADE.kind, SWARMLING.kind, CINDER.kind, SPITTER.kind]);
    expect(kindsClearedByTier(2)).toEqual([
      SHADE.kind,
      SWARMLING.kind,
      CINDER.kind,
      SPITTER.kind,
      BRUTE.kind,
    ]);
  });

  it('pays one ember per cleared enemy to the last stoker and advances their pity', () => {
    const world = flareWorld(
      Array.from({ length: 7 }, () => SHADE.kind),
      80,
    );
    const stoker = ensurePlayer(world, 'p2');
    world.flareLastStokerId = 'p2';

    endNight(world);

    expect(world.lastFlare).toEqual({ charge: 80, tier: 2, cleared: 7, emberHeal: 35 });
    expect(stoker.emberPity).toBe(2);
    expect(world.fireHp).toBe(100);
    expect(world.enemies).toEqual([]);
    expect(world.flareCharge).toBe(0);
    expect(world.flareLastStokerId).toBeNull();
  });

  it('falls back to the first player when the last stoker left', () => {
    const world = flareWorld(
      Array.from({ length: 5 }, () => SHADE.kind),
      80,
    );
    world.flareLastStokerId = 'gone';
    const first = world.players.values().next().value;
    if (first === undefined) {
      throw new Error('expected a player');
    }

    endNight(world);

    expect(first.emberPity).toBe(0);
    expect(world.lastFlare?.emberHeal).toBe(25);
  });

  it('removes above-tier enemies without paying for them', () => {
    const world = flareWorld(
      [
        ...Array.from({ length: 10 }, () => SWARMLING.kind),
        ...Array.from({ length: 3 }, () => SHADE.kind),
      ],
      20,
    );
    // A low fire leaves room for all ten in-tier embers, so the total is
    // unambiguous and the three above-tier Shades are the only unpaid clears.
    world.fireHp = 20;

    endNight(world);

    expect(world.lastFlare).toEqual({ charge: 20, tier: 0, cleared: 10, emberHeal: 50 });
    expect(world.fireHp).toBe(85);
    expect(world.enemies).toEqual([]);
  });

  it('adds three embers of fire HP for three Shade-class clears and advances pity three times', () => {
    const world = flareWorld(
      Array.from({ length: 3 }, () => SHADE.kind),
      100,
    );
    const stoker = ensurePlayer(world, 'p1');

    endNight(world);

    expect(world.lastFlare).toEqual({ charge: 100, tier: 2, cleared: 3, emberHeal: 15 });
    expect(stoker.emberPity).toBe(3);
    expect(world.fireHp).toBe(90);
  });

  it('reports only the heal the fire could absorb and still advances pity when clamped', () => {
    const world = flareWorld(
      Array.from({ length: 3 }, () => SHADE.kind),
      100,
    );
    const stoker = ensurePlayer(world, 'p1');
    world.fireHp = 95;

    endNight(world);

    // Five HP of room at 95/100, so three clears pay 15 nominally but only
    // five is applied. The pity counter still advances for all three clears.
    expect(world.lastFlare).toEqual({ charge: 100, tier: 2, cleared: 3, emberHeal: 5 });
    expect(stoker.emberPity).toBe(3);
    expect(world.fireHp).toBe(100);
  });

  it('spends nothing at zero charge even with tier-zero enemies on the field', () => {
    const world = flareWorld(
      Array.from({ length: 3 }, () => SWARMLING.kind),
      0,
    );
    const state = ensurePlayer(world, 'p1');
    state.emberPity = 3;
    const fireHpBeforeFlare = world.fireHp;

    endNight(world);

    expect(world.lastFlare).toEqual({ charge: 0, tier: 0, cleared: 0, emberHeal: 0 });
    expect(state.emberPity).toBe(3);
    expect(world.fireHp).toBe(fireHpBeforeFlare + world.run.dawnFireHeal);
    expect(world.enemies).toEqual([]);
  });

  it('spends the charge exactly once at dawn', () => {
    const world = flareWorld([SHADE.kind], 100);

    endNight(world);
    expect(world.flareCharge).toBe(0);
    expect(world.lastFlare).not.toBeNull();

    endNight(world);
    expect(world.lastFlare).toEqual({ charge: 0, tier: 0, cleared: 0, emberHeal: 0 });
  });
});

describe('weapon loadouts (FR-3, FR-5, AC-2, AC-3)', () => {
  function dawnWorld(): WorldState {
    const world = createWorld(() => 0.5);
    const state = ensurePlayer(world, 'p1');
    world.phase = NIGHT_PHASE.dawn;
    state.picksRemaining = 1;
    return world;
  }

  it('starts every player on the pistol with no picked weapons', () => {
    const world = createWorld(() => 0.5);
    const state = ensurePlayer(world, 'late_joiner');

    expect(state.weaponId).toBe(DEFAULT_WEAPON_ID);
    expect(state.loadout).toEqual({});
  });

  it('equips a picked weapon without erasing a nonzero badge tag', () => {
    const world = dawnWorld();
    const state = world.players.get('p1');
    expect(state).toBeDefined();
    if (state === undefined) {
      return;
    }
    state.tag = 3;
    state.offer = ['w_scatter'];

    expect(pickCard(world, 'p1', 'w_scatter')).toBe(true);
    expect(state.weaponId).toBe(SCATTER.id);
    expect(state.loadout.w_scatter).toBe(1);
    expect(state.tag).toBe(3);
    expect(state.picksRemaining).toBe(0);
  });

  it('does not replace a badge tag with the neutral tag of a weapon card', () => {
    const world = dawnWorld();
    const state = world.players.get('p1');
    if (state === undefined) {
      return;
    }
    state.tag = 2;
    state.offer = ['w_scatter'];

    pickCard(world, 'p1', 'w_scatter');
    expect(state.tag).toBe(2);
  });

  it('excludes only the picked weapon card from later offers', () => {
    const world = dawnWorld();
    const state = world.players.get('p1');
    if (state === undefined) {
      return;
    }
    state.offer = ['w_needle'];

    expect(pickCard(world, 'p1', 'w_needle')).toBe(true);
    expect(state.weaponId).toBe(NEEDLE.id);

    state.picksRemaining = 1;
    let scatterOffered = false;
    for (let seed = 0; seed < 15; seed += 1) {
      world.random = () => seed / 15;
      beginDawnOffer(world, 'p1');
      expect(state.offer).not.toContain('w_needle');
      if (state.offer.includes('w_scatter')) {
        scatterOffered = true;
      }
    }
    expect(scatterOffered).toBe(true);
  });

  it('restores the pistol and clears picked history on restart', () => {
    const world = dawnWorld();
    const state = world.players.get('p1');
    if (state === undefined) {
      return;
    }
    state.offer = ['w_needle'];
    pickCard(world, 'p1', 'w_needle');
    expect(state.weaponId).toBe(NEEDLE.id);

    restartRun(world, [{ id: 'p1', x: CAMPSITE.fire.x, y: CAMPSITE.fire.y }]);

    const fresh = world.players.get('p1');
    expect(fresh?.weaponId).toBe(DEFAULT_WEAPON_ID);
    expect(fresh?.loadout).toEqual({});
    expect(fresh?.tag).toBe(0);
  });
});
