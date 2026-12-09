import { describe, expect, it } from 'vitest';

import { LIGHT } from '@emberfall/content';
import { NIGHT_PHASE, createRng, lightRadiusForNight } from '@emberfall/shared';

import {
  DevLog,
  executeDevCommand,
  type DevContext,
  type DevResult,
} from '../../server/src/dev.ts';
import type { Room } from '../../server/src/rooms.ts';
import { createWorld, ensurePlayer, startCombat, stepWorld } from '../../server/src/sim/world.ts';

interface ClockData {
  night: number;
  phase: number;
  remainingMs: number;
  ended: boolean;
}

interface StateData {
  night: number;
  phase: number;
  remainingMs: number;
  ended: boolean;
  paused: boolean;
  timeScale: number;
  nightRemainingMs?: number;
  dawnRemainingMs?: number;
}

interface PauseData {
  paused: boolean;
}

interface TimescaleData {
  timeScale: number;
}

interface HelpData {
  commands: Array<{ verb: string; usage: string; summary: string }>;
}

function makeContext(): DevContext {
  const world = createWorld(createRng(7));
  const room: Room = { code: 'TEST', preset: 'blaze', players: new Map(), emptySinceMs: null };
  room.players.set('p1', { id: 'p1', displayName: 'Ada', x: 120, y: 140, aim: 1.5 });

  ensurePlayer(world, 'p1');
  startCombat(world, room.players.values());

  return { playerId: 'p1', roomCode: room.code, room, world, log: new DevLog() };
}

function dataOf<T>(result: DevResult): T {
  expect(result.ok).toBe(true);
  return result.data as T;
}

/** The fields a rejected command must leave untouched. */
function snapshotWorld(context: DevContext): unknown {
  const { world } = context;
  return {
    night: world.night,
    phase: world.phase,
    nightRemainingMs: world.nightRemainingMs,
    dawnRemainingMs: world.dawnRemainingMs,
    lightRadius: world.lightRadius,
    ended: world.ended,
    started: world.started,
    paused: world.paused,
    timeScale: world.timeScale,
    carriedPoints: world.carriedPoints,
    spawnQueue: [...world.spawnQueue],
    enemies: world.enemies.map((enemy) => enemy.id),
    projectiles: world.projectiles.map((projectile) => projectile.id),
    droppedEmbers: world.droppedEmbers.map((ember) => ember.id),
    offersIssued: world.offersIssued,
  };
}

function expectRejected(result: DevResult, error: string): void {
  expect(result.ok).toBe(false);
  expect(result.error).toBe(error);
  expect(result.message).toBeTruthy();
}

describe('dev progression: night', () => {
  it('establishes a complete night state and clears live entities', () => {
    const context = makeContext();
    const { world } = context;
    world.spawnQueue = [1, 2];
    world.projectiles.push({
      id: 1,
      kind: 0,
      x: 10,
      y: 10,
      vx: 0,
      vy: 0,
      radius: 2,
      damage: 1,
      expiresAtMs: 1,
      sourceEnemyId: 1,
    });
    world.droppedEmbers.push({ id: 1, x: 20, y: 20 });
    world.carriedPoints = 3;
    world.offersIssued = true;
    const player = world.players.get('p1');
    if (player === undefined) {
      throw new Error('missing player');
    }
    player.offer = ['quick_hands'];
    player.picksRemaining = 2;
    player.ready = true;

    const result = executeDevCommand('night 5', context);
    const data = dataOf<ClockData>(result);

    expect(result.output).toBe('Night 5.');
    expect(data.night).toBe(5);
    expect(data.phase).toBe(NIGHT_PHASE.night);
    expect(data.remainingMs).toBe(70000);
    expect(world.nightRemainingMs).toBe(70000);
    expect(world.dawnRemainingMs).toBe(0);
    expect(world.pulseRemainingMs).toBeGreaterThan(0);
    expect(world.carriedPoints).toBe(0);
    expect(world.enemies).toEqual([]);
    expect(world.spawnQueue).toEqual([]);
    expect(world.projectiles).toEqual([]);
    expect(world.droppedEmbers).toEqual([]);
    expect(world.started).toBe(true);
    expect(world.ended).toBe(false);
    expect(world.offersIssued).toBe(false);
    expect(world.lightRadius).toBe(
      lightRadiusForNight(LIGHT.baseRadiusPx, LIGHT.shrinkPerNightPx, 5),
    );
    expect(player.offer).toEqual([]);
    expect(player.picksRemaining).toBe(0);
    expect(player.ready).toBe(false);
  });

  it('keeps loadouts, HP, kills, embers, tags, and banked picks', () => {
    const context = makeContext();
    const player = context.world.players.get('p1');
    if (player === undefined) {
      throw new Error('missing player');
    }
    player.loadout = { quick_hands: 2 };
    player.tag = 3;
    player.bankedPicks = 2;
    player.hp = 41;
    player.kills = 7;
    player.embers = 2;

    dataOf<ClockData>(executeDevCommand('night 4', context));

    expect(player.loadout).toEqual({ quick_hands: 2 });
    expect(player.tag).toBe(3);
    expect(player.bankedPicks).toBe(2);
    expect(player.hp).toBe(41);
    expect(player.kills).toBe(7);
    expect(player.embers).toBe(2);
  });

  it('rejects out-of-range, non-numeric, and missing nights without mutating', () => {
    for (const command of ['night 0', 'night 11', 'night x', 'night', 'night 2.5']) {
      const context = makeContext();
      const before = snapshotWorld(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(snapshotWorld(context), command).toEqual(before);
    }
  });

  it('rejects an ended world without mutating it', () => {
    const context = makeContext();
    context.world.ended = true;
    context.world.phase = NIGHT_PHASE.victory;
    const before = snapshotWorld(context);

    expectRejected(executeDevCommand('night 3', context), 'invalid_phase');
    expect(snapshotWorld(context)).toEqual(before);
  });
});

describe('dev progression: skip', () => {
  it('enters dawn from a live night', () => {
    const context = makeContext();
    const data = dataOf<ClockData>(executeDevCommand('skip', context));

    expect(data.phase).toBe(NIGHT_PHASE.dawn);
    expect(data.ended).toBe(false);
    expect(context.world.enemies).toEqual([]);
    expect(context.world.dawnRemainingMs).toBeGreaterThan(0);
  });

  it('advances from dawn into the next night', () => {
    const context = makeContext();
    dataOf<ClockData>(executeDevCommand('skip', context));

    const data = dataOf<ClockData>(executeDevCommand('skip', context));

    expect(data.night).toBe(2);
    expect(data.phase).toBe(NIGHT_PHASE.night);
    expect(data.remainingMs).toBe(50000);
    expect(data.ended).toBe(false);
  });

  it('ends the run in victory when skipping the last dawn', () => {
    const context = makeContext();
    context.world.night = 10;
    context.world.phase = NIGHT_PHASE.dawn;
    context.world.dawnRemainingMs = 1000;

    const result = executeDevCommand('skip', context);
    const data = dataOf<ClockData>(result);

    expect(data.ended).toBe(true);
    expect(context.world.phase).toBe(NIGHT_PHASE.victory);
    expect(result.output).toContain('ended');
  });

  it('rejects a victory world', () => {
    const context = makeContext();
    context.world.ended = true;
    context.world.phase = NIGHT_PHASE.victory;

    expectRejected(executeDevCommand('skip', context), 'invalid_phase');
  });

  it('rejects extra arguments', () => {
    const context = makeContext();
    const before = snapshotWorld(context);
    expectRejected(executeDevCommand('skip now', context), 'invalid_args');
    expect(snapshotWorld(context)).toEqual(before);
  });
});

describe('dev progression: phase', () => {
  it('forces dawn and back to night', () => {
    const context = makeContext();

    const dawn = dataOf<ClockData>(executeDevCommand('phase dawn', context));
    expect(dawn.phase).toBe(NIGHT_PHASE.dawn);

    const night = dataOf<ClockData>(executeDevCommand('phase night', context));
    expect(night.phase).toBe(NIGHT_PHASE.night);
    expect(night.night).toBe(2);
  });

  it('is a no-op when the run is already in the requested phase', () => {
    const context = makeContext();
    const before = snapshotWorld(context);

    const same = dataOf<ClockData>(executeDevCommand('phase night', context));

    expect(same.phase).toBe(NIGHT_PHASE.night);
    expect(snapshotWorld(context)).toEqual(before);
  });

  it('rejects an unknown phase word without mutating', () => {
    for (const command of ['phase dusk', 'phase', 'phase night extra']) {
      const context = makeContext();
      const before = snapshotWorld(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(snapshotWorld(context), command).toEqual(before);
    }
  });

  it('rejects an ended world', () => {
    const context = makeContext();
    context.world.ended = true;
    context.world.phase = NIGHT_PHASE.defeat;

    expectRejected(executeDevCommand('phase dawn', context), 'invalid_phase');
    expectRejected(executeDevCommand('phase night', context), 'invalid_phase');
  });
});

describe('dev progression: clock', () => {
  it('sets the night timer from fractional seconds', () => {
    const context = makeContext();
    const data = dataOf<ClockData>(executeDevCommand('clock 3.5', context));

    expect(context.world.nightRemainingMs).toBe(3500);
    expect(data.remainingMs).toBe(3500);
  });

  it('accepts zero so the next tick performs the normal transition', () => {
    const context = makeContext();
    dataOf<ClockData>(executeDevCommand('clock 0', context));
    expect(context.world.nightRemainingMs).toBe(0);
  });

  it('sets the dawn timer while in dawn', () => {
    const context = makeContext();
    context.world.phase = NIGHT_PHASE.dawn;
    context.world.dawnRemainingMs = 9000;

    const data = dataOf<ClockData>(executeDevCommand('clock 2', context));

    expect(context.world.dawnRemainingMs).toBe(2000);
    expect(data.remainingMs).toBe(2000);
  });

  it('rejects out-of-range, non-numeric, and missing values without mutating', () => {
    for (const command of ['clock -1', 'clock 3601', 'clock abc', 'clock']) {
      const context = makeContext();
      const before = snapshotWorld(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(snapshotWorld(context), command).toEqual(before);
    }
  });

  it('rejects an ended world', () => {
    const context = makeContext();
    context.world.ended = true;
    context.world.phase = NIGHT_PHASE.victory;

    expectRejected(executeDevCommand('clock 5', context), 'invalid_phase');
  });
});

describe('dev progression: pause and timescale', () => {
  it('toggles pause and reports it through state', () => {
    const context = makeContext();

    const on = dataOf<PauseData>(executeDevCommand('pause on', context));
    expect(on.paused).toBe(true);
    expect(context.world.paused).toBe(true);
    expect(dataOf<StateData>(executeDevCommand('state', context)).paused).toBe(true);

    const off = dataOf<PauseData>(executeDevCommand('pause off', context));
    expect(off.paused).toBe(false);
    expect(context.world.paused).toBe(false);
    expect(dataOf<StateData>(executeDevCommand('state', context)).paused).toBe(false);
  });

  it('rejects a bad pause value without mutating', () => {
    for (const command of ['pause maybe', 'pause', 'pause on off']) {
      const context = makeContext();
      const before = snapshotWorld(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(snapshotWorld(context), command).toEqual(before);
    }
  });

  it('accepts the inclusive timescale bounds', () => {
    const context = makeContext();

    expect(dataOf<TimescaleData>(executeDevCommand('timescale 0.25', context)).timeScale).toBe(
      0.25,
    );
    expect(context.world.timeScale).toBe(0.25);

    expect(dataOf<TimescaleData>(executeDevCommand('timescale 4', context)).timeScale).toBe(4);
    expect(dataOf<StateData>(executeDevCommand('state', context)).timeScale).toBe(4);
  });

  it('rejects out-of-range and non-numeric timescales without mutating', () => {
    for (const command of ['timescale 0.24', 'timescale 4.01', 'timescale fast', 'timescale']) {
      const context = makeContext();
      const before = snapshotWorld(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(snapshotWorld(context), command).toEqual(before);
    }
  });
});

describe('dev progression: scaled simulation time', () => {
  it('advances the night clock by the dt it is stepped with', () => {
    const context = makeContext();
    const { world } = context;
    const start = world.nightRemainingMs;

    stepWorld(world, context.room.players.values(), 1000, 50);
    expect(world.nightRemainingMs).toBe(start - 50);

    stepWorld(world, context.room.players.values(), 2000, 12.5);
    expect(world.nightRemainingMs).toBe(start - 62.5);
  });

  it('decrements nothing while paused', () => {
    const context = makeContext();
    const { world } = context;
    world.paused = true;
    const before = world.nightRemainingMs;

    stepWorld(world, context.room.players.values(), 1000, 50);

    expect(world.nightRemainingMs).toBe(before);
  });
});

describe('dev progression: help', () => {
  it('lists all six progression verbs', () => {
    const context = makeContext();
    const data = dataOf<HelpData>(executeDevCommand('help', context));
    const verbs = data.commands.map((command) => command.verb);

    for (const verb of ['night', 'skip', 'phase', 'clock', 'pause', 'timescale']) {
      expect(verbs, verb).toContain(verb);
    }

    for (const command of data.commands.filter((entry) => verbs.includes(entry.verb))) {
      expect(command.usage.length).toBeGreaterThan(0);
      expect(command.summary.length).toBeGreaterThan(0);
    }
  });
});
