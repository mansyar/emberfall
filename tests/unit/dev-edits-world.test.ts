import { describe, expect, it } from 'vitest';
import { CAMPSITE, REVIVE } from '@emberfall/content';
import { NIGHT_PHASE, circleIntersectsRect, createRng, seedFromString } from '@emberfall/shared';
import { executeDevCommand } from '../../server/src/dev.ts';
import { PLAYER_RADIUS_PX, applyReport, revivePlayer } from '../../server/src/sim/world.ts';
import { makeContext, dataOf, expectRejected, combatOf } from './dev-edits-fixtures.ts';
import type { StateData } from './dev-edits-fixtures.ts';

describe('dev edits: collision', () => {
  it('toggles collision and reports it through state', () => {
    const context = makeContext();

    dataOf(executeDevCommand('collision off', context));
    expect(context.world.collisionEnabled).toBe(false);
    expect(dataOf<StateData>(executeDevCommand('state', context)).collisionEnabled).toBe(false);

    dataOf(executeDevCommand('collision on', context));
    expect(context.world.collisionEnabled).toBe(true);
  });

  it('lets a reported point cross an obstacle only while collision is off', () => {
    const context = makeContext();
    const obstacle = CAMPSITE.obstacles[0];
    if (obstacle === undefined) {
      throw new Error('missing obstacle');
    }
    const point = { x: 270, y: 130 };
    expect(circleIntersectsRect(point, PLAYER_RADIUS_PX, obstacle)).toBe(true);

    const resolved = applyReport(
      context.world,
      { x: 400, y: 300 },
      {
        playerId: 'p1',
        x: point.x,
        y: point.y,
        hp: 100,
        downed: false,
      },
    );
    expect(resolved).not.toEqual(point);
    const insideObstacle =
      resolved.x > obstacle.x &&
      resolved.x < obstacle.x + obstacle.width &&
      resolved.y > obstacle.y &&
      resolved.y < obstacle.y + obstacle.height;
    expect(insideObstacle).toBe(false);

    dataOf(executeDevCommand('collision off', context));
    const free = applyReport(
      context.world,
      { x: 400, y: 300 },
      {
        playerId: 'p1',
        x: point.x,
        y: point.y,
        hp: 100,
        downed: false,
      },
    );
    expect(free).toEqual(point);
  });

  it('rejects a bad or missing mode', () => {
    for (const command of ['collision maybe', 'collision', 'collision on off']) {
      const context = makeContext();
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(context.world.collisionEnabled).toBe(true);
    }
  });
});

describe('dev edits: seed and restart', () => {
  it('reseeds the world and makes future draws deterministic', () => {
    const context = makeContext();

    dataOf(executeDevCommand('seed abc', context));
    expect(context.world.seed).toBe('abc');
    expect(dataOf<StateData>(executeDevCommand('state', context)).seed).toBe('abc');

    const expected = createRng(seedFromString('abc'));
    expect(context.world.random()).toBe(expected());
    expect(context.world.random()).toBe(expected());
  });

  it('rejects an empty or overlong seed', () => {
    for (const command of ['seed', `seed ${'x'.repeat(65)}`]) {
      const context = makeContext();
      const before = context.world.seed;
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(context.world.seed).toBe(before);
    }
  });

  it('restarts to night one with a full fire, cleared loadouts, and fresh combat state', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);
    const { world } = context;
    const state = combatOf(context, 'p1');

    world.night = 5;
    world.fireHp = 10;
    world.paused = true;
    world.timeScale = 2.5;
    world.collisionEnabled = false;
    world.ended = true;
    world.phase = NIGHT_PHASE.victory;
    state.loadout = { quick_hands: 2 };
    state.tag = 1;
    state.hp = 5;
    state.embers = 2;
    state.offer = ['quick_hands'];
    state.picksRemaining = 1;
    state.ready = true;
    state.bankedPicks = 2;

    const data = dataOf<{ night: number; phase: number; seed: string }>(
      executeDevCommand('restart', context),
    );

    expect(data).toMatchObject({ night: 1, phase: NIGHT_PHASE.night, seed: 'TEST' });
    expect(world.night).toBe(1);
    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.ended).toBe(false);
    expect(world.paused).toBe(false);
    expect(world.timeScale).toBe(1);
    expect(world.collisionEnabled).toBe(true);
    expect(world.fireHp).toBe(world.fireMaxHp);
    expect(world.started).toBe(true);
    expect(world.players.size).toBe(2);
    expect(context.room.players.size).toBe(2);

    const fresh = combatOf(context, 'p1');
    expect(fresh).toMatchObject({
      hp: 100,
      downed: false,
      kills: 0,
      embers: 0,
      loadout: {},
      tag: 0,
      offer: [],
      picksRemaining: 0,
      ready: false,
      bankedPicks: 0,
    });
    expect(context.world.enemies.length).toBeGreaterThan(0);
  });

  it('restarts deterministically for the same seed', () => {
    const context = makeContext();
    dataOf(executeDevCommand('restart alpha', context));
    expect(context.world.seed).toBe('alpha');
    const first = context.world.enemies.map((enemy) => ({ ...enemy }));

    dataOf(executeDevCommand('restart', context));
    const second = context.world.enemies.map((enemy) => ({ ...enemy }));

    expect(second).toEqual(first);
    expect(dataOf<StateData>(executeDevCommand('state', context)).seed).toBe('alpha');
  });

  it('rejects an overlong restart seed without resetting', () => {
    const context = makeContext();
    context.world.night = 4;

    expectRejected(executeDevCommand(`restart ${'x'.repeat(65)}`, context), 'invalid_args');
    expect(context.world.night).toBe(4);
  });
});

describe('dev edits: bleedout', () => {
  it('sets the remaining seconds and downs the target', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    const data = dataOf<{ bleedoutMs: number; downed: boolean; hp: number; revives: number }>(
      executeDevCommand('bleedout 5', context),
    );

    expect(data).toMatchObject({ bleedoutMs: 5000, downed: true, hp: 0, revives: 0 });
    expect(state).toMatchObject({ bleedoutMs: 5000, downed: true, hp: 0 });
  });

  it('expires at zero and leaves the target downed', () => {
    const context = makeContext();
    dataOf(executeDevCommand('down', context));

    const data = dataOf<{ bleedoutMs: number; downed: boolean }>(
      executeDevCommand('bleedout 0', context),
    );

    expect(data).toMatchObject({ bleedoutMs: 0, downed: true });
    expect(combatOf(context, 'p1')).toMatchObject({ bleedoutMs: 0, downed: true });
  });

  it('clears the clock on revive and heal while down re-arms it', () => {
    const context = makeContext();
    dataOf(executeDevCommand('down', context));
    expect(combatOf(context, 'p1').bleedoutMs).toBe(REVIVE.bleedoutMs);

    dataOf(executeDevCommand('revive', context));
    expect(combatOf(context, 'p1').bleedoutMs).toBe(0);

    dataOf(executeDevCommand('down', context));
    dataOf(executeDevCommand('heal', context));
    expect(combatOf(context, 'p1').bleedoutMs).toBe(0);
  });

  it('clears the post-revive grace so a dev down sticks', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);
    const state = combatOf(context, 'p1');
    const positions = new Map([
      ['p1', { x: 120, y: 140 }],
      ['p2', { x: 120, y: 140 }],
    ]);

    for (const command of ['down', 'bleedout 5', 'hp 0']) {
      dataOf(executeDevCommand('down', context));
      expect(revivePlayer(context.world, 'p2', 'p1', positions)).toMatchObject({ ok: true });
      expect(state.reviveGraceUntilMs).toBeGreaterThan(context.world.simTimeMs);

      dataOf(executeDevCommand(command, context));

      expect(state).toMatchObject({ hp: 0, downed: true, reviveGraceUntilMs: 0 });
    }
  });

  it('targets another player and rejects bad values', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);

    dataOf(executeDevCommand('bleedout 3 bo', context));
    expect(combatOf(context, 'p2')).toMatchObject({ bleedoutMs: 3000, downed: true });
    expect(combatOf(context, 'p1').downed).toBe(false);

    for (const command of [
      'bleedout',
      'bleedout 21',
      'bleedout -1',
      'bleedout abc',
      'bleedout 1 2 3',
    ]) {
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
  });
});
