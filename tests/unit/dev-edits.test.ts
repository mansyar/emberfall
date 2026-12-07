import { describe, expect, it } from 'vitest';

import { CAMPSITE, CARDS, EMBER, REVIVE, SHADE, SIM, WEAPONS } from '@emberfall/content';
import {
  MAX_ENEMIES,
  MAX_HP,
  NIGHT_PHASE,
  circleIntersectsRect,
  createRng,
  seedFromString,
} from '@emberfall/shared';

import {
  DevLog,
  executeDevCommand,
  type DevContext,
  type DevResult,
} from '../../server/src/dev.ts';
import type { Room, RoomPlayer } from '../../server/src/rooms.ts';
import {
  PLAYER_RADIUS_PX,
  applyReport,
  createWorld,
  ensurePlayer,
  revivePlayer,
  startCombat,
} from '../../server/src/sim/world.ts';

interface StateData {
  seed: string;
  collisionEnabled: boolean;
  night: number;
  fireHp: number;
  fireMaxHp: number;
  flareCharge: number;
  players: Array<{
    id: string;
    hp: number;
    downed: boolean;
    invulnerable: boolean;
  }>;
}

interface SpawnData {
  kind: string;
  kindNumber: number;
  spawned: number;
  skipped: number;
  liveEnemies: number;
}

interface SpawnAtData {
  enemyId: number;
  kind: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
}

interface HelpData {
  commands: Array<{ verb: string; usage: string; summary: string }>;
}

function roomPlayer(id: string, displayName: string, x = 120, y = 140): RoomPlayer {
  return { id, displayName, x, y, aim: 1.5 };
}

function makeContext(names: readonly [string, string][] = [['p1', 'Ada']]): DevContext {
  const world = createWorld(createRng(7), { seed: 'TEST' });
  const room: Room = { code: 'TEST', players: new Map(), emptySinceMs: null };

  for (const [id, displayName] of names) {
    room.players.set(id, roomPlayer(id, displayName));
    ensurePlayer(world, id);
  }
  startCombat(world, room.players.values());

  return { playerId: names[0]?.[0] ?? 'p1', roomCode: room.code, room, world, log: new DevLog() };
}

function dataOf<T>(result: DevResult): T {
  expect(result.ok).toBe(true);
  return result.data as T;
}

function expectRejected(result: DevResult, error: string): void {
  expect(result.ok).toBe(false);
  expect(result.error).toBe(error);
  expect(result.message).toBeTruthy();
}

function combatOf(context: DevContext, id: string) {
  const state = context.world.players.get(id);
  if (state === undefined) {
    throw new Error(`missing combat state for ${id}`);
  }
  return state;
}

function enemyIds(context: DevContext): number[] {
  return context.world.enemies.map((enemy) => enemy.id);
}

describe('dev edits: spawn and spawnAt', () => {
  it('spawns by content id and by numeric kind, case-insensitively', () => {
    const context = makeContext();
    const before = context.world.enemies.length;

    const byId = dataOf<SpawnData>(executeDevCommand('spawn ShAdE 2', context));
    expect(byId.kind).toBe('shade');
    expect(byId.kindNumber).toBe(1);
    expect(byId.spawned).toBe(2);
    expect(byId.skipped).toBe(0);
    expect(context.world.enemies).toHaveLength(before + 2);
    expect(context.world.enemies.slice(-2).every((enemy) => enemy.kind === 1)).toBe(true);

    const numeric = dataOf<SpawnData>(executeDevCommand('spawn 2 1', context));
    expect(numeric.kind).toBe('swarmling');
    expect(numeric.spawned).toBe(1);
  });

  it('rejects an unknown kind, a bad count, or a bad arity without spawning', () => {
    for (const command of [
      'spawn shade 0',
      'spawn shade 41',
      'spawn shade 1.5',
      'spawn nope 2',
      'spawn 99 2',
      'spawn shade',
      'spawn shade 1 extra',
    ]) {
      const context = makeContext();
      const before = enemyIds(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(enemyIds(context), command).toEqual(before);
    }
  });

  it('stops cleanly at the enemy cap and reports the skipped remainder', () => {
    const context = makeContext();

    const first = dataOf<SpawnData>(executeDevCommand('spawn shade 40', context));
    expect(first.spawned).toBe(MAX_ENEMIES - 6);
    expect(first.skipped).toBe(40 - first.spawned);
    expect(context.world.enemies).toHaveLength(MAX_ENEMIES);

    const second = dataOf<SpawnData>(executeDevCommand('spawn shade 40', context));
    expect(second.spawned).toBe(0);
    expect(second.skipped).toBe(40);
    expect(context.world.enemies).toHaveLength(MAX_ENEMIES);
  });

  it('spawns one enemy at exactly the requested clear point with the same scaling', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);
    const data = dataOf<SpawnAtData>(executeDevCommand('spawnAt shade 700 300', context));

    expect(data.kind).toBe('shade');
    expect(data.x).toBe(700);
    expect(data.y).toBe(300);
    const latest = context.world.enemies.find((enemy) => enemy.id === data.enemyId);
    expect(latest).toMatchObject({ x: 700, y: 300, kind: 1 });
    expect(data.hp).toBe(
      SHADE.hp *
        (1 + SIM.enemyHpPerPlayer * 1) *
        (1 + SIM.enemyHpPerNight * (context.world.night - 1)),
    );
    expect(data.maxHp).toBe(data.hp);
  });

  it('allows spawnAt to overlap a player', () => {
    const context = makeContext();
    const player = context.room.players.get('p1');
    if (player === undefined) {
      throw new Error('missing player');
    }

    const data = dataOf<SpawnAtData>(
      executeDevCommand(`spawnAt 2 ${player.x} ${player.y}`, context),
    );
    expect(data.x).toBe(player.x);
    expect(data.y).toBe(player.y);
  });

  it('rejects out-of-arena and obstacle points without moving the spawn', () => {
    for (const command of [
      'spawnAt shade -1 300',
      'spawnAt shade 1300 300',
      'spawnAt shade 300 -1',
      'spawnAt shade 300 800',
      'spawnAt shade 270 130',
      'spawnAt nope 400 300',
      'spawnAt shade 400',
      'spawnAt shade x 300',
    ]) {
      const context = makeContext();
      const before = enemyIds(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(enemyIds(context), command).toEqual(before);
    }
  });

  it('reports invalid_phase at the enemy cap', () => {
    const context = makeContext();
    dataOf<SpawnData>(executeDevCommand('spawn shade 40', context));
    expect(context.world.enemies).toHaveLength(MAX_ENEMIES);

    expectRejected(executeDevCommand('spawnAt shade 400 300', context), 'invalid_phase');
  });
});

describe('dev edits: clear and boss', () => {
  it('clears enemies, queued spawns, and enemy globs but not embers or the fire', () => {
    const context = makeContext();
    context.world.spawnQueue = [1, 2, 3];
    context.world.projectiles.push({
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
    context.world.droppedEmbers.push({ id: 1, x: 20, y: 20 });
    const fireHp = context.world.fireHp;

    const data = dataOf<{ enemies: number; queued: number; projectiles: number }>(
      executeDevCommand('clear', context),
    );

    expect(data).toEqual({ enemies: 0, queued: 0, projectiles: 0 });
    expect(context.world.enemies).toEqual([]);
    expect(context.world.spawnQueue).toEqual([]);
    expect(context.world.projectiles).toEqual([]);
    expect(context.world.droppedEmbers).toHaveLength(1);
    expect(context.world.fireHp).toBe(fireHp);
  });

  it('rejects extra arguments to clear', () => {
    const context = makeContext();
    expectRejected(executeDevCommand('clear now', context), 'invalid_args');
  });

  it('keeps the Gaunt unsupported while the Warden can be spawned', () => {
    const context = makeContext();
    const before = enemyIds(context);
    const gaunt = executeDevCommand('boss gaunt', context);
    expect(gaunt.ok).toBe(false);
    expect(gaunt.error).toBe('unsupported');
    expect(gaunt.message).toBe('The Gaunt arrives in RM-5.');
    expect(enemyIds(context)).toEqual(before);

    const warden = executeDevCommand('boss warden', context);
    expect(warden.ok).toBe(true);
    expect(context.world.night).toBe(5);
    expect(context.world.boss).not.toBeNull();
  });

  it('rejects an unknown boss argument or a missing one', () => {
    for (const command of ['boss', 'boss shade', 'boss warden extra']) {
      const context = makeContext();
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
  });
});

describe('dev edits: set player', () => {
  it('sets hp, embers, kills, and tag on the caller', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    dataOf(executeDevCommand('set player - hp 0', context));
    expect(state.hp).toBe(0);
    expect(state.downed).toBe(true);

    dataOf(executeDevCommand('set player - hp 42', context));
    expect(state.hp).toBe(42);
    expect(state.downed).toBe(false);

    dataOf(executeDevCommand('set player - embers 2', context));
    expect(state.embers).toBe(2);

    dataOf(executeDevCommand('set player - kills 7', context));
    expect(state.kills).toBe(7);

    dataOf(executeDevCommand('set player - tag 4', context));
    expect(state.tag).toBe(4);
  });

  it('resolves a target by exact id, by case-insensitive name, and reports ambiguity', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
      ['p3', 'ada'],
    ]);

    dataOf(executeDevCommand('set player p2 hp 20', context));
    expect(combatOf(context, 'p2').hp).toBe(20);

    const ambiguous = executeDevCommand('set player ADA hp 10', context);
    expectRejected(ambiguous, 'invalid_args');
    expect(combatOf(context, 'p1').hp).not.toBe(10);

    expectRejected(executeDevCommand('set player nobody hp 10', context), 'invalid_args');
  });

  it('rejects unknown fields and out-of-bounds values without mutating', () => {
    for (const command of [
      'set player - hp 201',
      'set player - hp -1',
      'set player - hp abc',
      'set player - embers 4',
      'set player - kills -1',
      'set player - tag 5',
      'set player - mana 1',
      'set player - hp',
      'set player - - 1',
      'set player',
    ]) {
      const context = makeContext();
      const state = combatOf(context, 'p1');
      const before = { hp: state.hp, downed: state.downed, embers: state.embers };
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect({ hp: state.hp, downed: state.downed, embers: state.embers }, command).toEqual(before);
    }
  });
});

describe('dev edits: set enemy', () => {
  it('edits hp and removes an enemy set to zero', () => {
    const context = makeContext();
    const enemy = context.world.enemies[0];
    if (enemy === undefined) {
      throw new Error('missing enemy');
    }

    dataOf(executeDevCommand(`set enemy ${enemy.id} hp 1`, context));
    expect(enemy.hp).toBe(1);

    dataOf(executeDevCommand(`set enemy ${enemy.id} hp 0`, context));
    expect(context.world.enemies.some((candidate) => candidate.id === enemy.id)).toBe(false);
  });

  it('clamps enemy coordinates to the arena bounds without obstacle resolution', () => {
    const context = makeContext();
    const enemy = context.world.enemies[0];
    if (enemy === undefined) {
      throw new Error('missing enemy');
    }

    dataOf(executeDevCommand(`set enemy ${enemy.id} x 5000`, context));
    dataOf(executeDevCommand(`set enemy ${enemy.id} y -50`, context));

    expect(enemy.x).toBe(CAMPSITE.width);
    expect(enemy.y).toBe(0);
  });

  it('rejects unknown ids, out-of-range hp, and unknown fields', () => {
    const context = makeContext();
    const enemy = context.world.enemies[0];
    if (enemy === undefined) {
      throw new Error('missing enemy');
    }
    const before = { hp: enemy.hp, x: enemy.x, y: enemy.y };

    for (const command of [
      'set enemy 999 hp 1',
      'set enemy abc hp 1',
      `set enemy ${enemy.id} hp ${enemy.maxHp + 1}`,
      'set enemy 1 mana 1',
      'set enemy',
    ]) {
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
    expect({ hp: enemy.hp, x: enemy.x, y: enemy.y }).toEqual(before);
  });
});

describe('dev edits: set fire', () => {
  it('sets the fire to a value in range, including zero for the next tick', () => {
    const context = makeContext();

    dataOf(executeDevCommand('set fire - hp 50', context));
    expect(context.world.fireHp).toBe(50);

    dataOf(executeDevCommand('set fire - hp 0', context));
    expect(context.world.fireHp).toBe(0);
  });

  it('rejects a wrong id, a wrong field, or an out-of-range value', () => {
    for (const command of [
      'set fire 1 hp 10',
      'set fire - mana 10',
      'set fire - hp -1',
      'set fire - hp 101',
      'set fire - hp abc',
    ]) {
      const context = makeContext();
      const before = context.world.fireHp;
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(context.world.fireHp, command).toBe(before);
    }
  });
});

describe('dev edits: player verbs', () => {
  it('heals to the loadout max HP and clears downed', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { thicker_cloak: 2 };
    state.hp = 5;
    state.downed = true;

    dataOf(executeDevCommand('heal', context));

    expect(state.hp).toBe(140);
    expect(state.downed).toBe(false);
  });

  it('downs and revives at the run revive percentage', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { thicker_cloak: 2 };

    dataOf(executeDevCommand('down', context));
    expect(state.hp).toBe(0);
    expect(state.downed).toBe(true);

    dataOf(executeDevCommand('revive', context));
    expect(state.hp).toBe(70);
    expect(state.downed).toBe(false);
  });

  it('sets hp, downing at zero and reviving above it', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    dataOf(executeDevCommand('hp 0', context));
    expect(state).toMatchObject({ hp: 0, downed: true });

    dataOf(executeDevCommand(`hp ${MAX_HP}`, context));
    expect(state).toMatchObject({ hp: MAX_HP, downed: false });
  });

  it('teleports inside the arena with the player radius inset and leaves aim alone', () => {
    const context = makeContext();
    const player = context.room.players.get('p1');
    if (player === undefined) {
      throw new Error('missing player');
    }
    player.aim = 2.5;

    dataOf(executeDevCommand('teleport 300 200', context));
    expect(player).toMatchObject({ x: 300, y: 200, aim: 2.5 });

    dataOf(executeDevCommand('teleport -50 900', context));
    expect(player.x).toBe(PLAYER_RADIUS_PX);
    expect(player.y).toBe(CAMPSITE.height - PLAYER_RADIUS_PX);
    expect(player.aim).toBe(2.5);
  });

  it('targets another player by display name', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);
    const other = context.room.players.get('p2');
    if (other === undefined) {
      throw new Error('missing player');
    }

    dataOf(executeDevCommand('teleport 400 300 bo', context));
    expect(other).toMatchObject({ x: 400, y: 300 });
    expect(combatOf(context, 'p2').hp).toBe(100);
  });

  it('turns invulnerability on and off and reports it in state and players', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.hp = 77;

    const data = dataOf<{ on: boolean; invulnerable: boolean }>(
      executeDevCommand('invuln on', context),
    );
    expect(data.on).toBe(true);
    expect(data.invulnerable).toBe(true);

    const reported = dataOf<StateData>(executeDevCommand('state', context));
    expect(reported.players[0]?.invulnerable).toBe(true);

    dataOf(executeDevCommand('invuln off', context));
    expect(state.invulnerable).toBe(false);
  });

  it('rejects bad arity and bad values before mutating', () => {
    for (const command of [
      'heal now please',
      'down now please',
      'revive now please',
      'hp',
      'hp 201',
      'hp -1',
      'hp abc',
      'teleport 1',
      'teleport a b',
      'teleport 1 2 3 4',
      'invuln maybe',
      'invuln',
      'invuln on now please',
    ]) {
      const context = makeContext();
      const state = combatOf(context, 'p1');
      const before = { hp: state.hp, downed: state.downed };
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect({ hp: state.hp, downed: state.downed }, command).toEqual(before);
    }
  });
});

describe('dev edits: invulnerability and reported damage', () => {
  it('keeps previous HP/downed while updating position, then accepts damage again', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.hp = 77;

    dataOf(executeDevCommand('invuln on', context));
    const position = applyReport(
      context.world,
      { x: 120, y: 140 },
      {
        playerId: 'p1',
        x: 400,
        y: 300,
        hp: 0,
        downed: true,
      },
    );

    expect(position).toEqual({ x: 400, y: 300 });
    expect(state.hp).toBe(77);
    expect(state.downed).toBe(false);

    dataOf(executeDevCommand('invuln off', context));
    applyReport(
      context.world,
      { x: 400, y: 300 },
      {
        playerId: 'p1',
        x: 400,
        y: 300,
        hp: 0,
        downed: true,
      },
    );
    expect(state.hp).toBe(0);
    expect(state.downed).toBe(true);
  });
});

describe('dev edits: cards and embers', () => {
  it('grants one stack of a known card and updates the tag', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    const data = dataOf<{ cardId: string; stacks: number; tag: number }>(
      executeDevCommand('card sharpened_embers', context),
    );

    expect(data).toMatchObject({ cardId: 'sharpened_embers', stacks: 1, tag: 1 });
    expect(state.loadout).toEqual({ sharpened_embers: 1 });
    expect(state.tag).toBe(1);
  });

  it('targets another player and stops at the card maximum', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);
    const state = combatOf(context, 'p2');

    for (let stack = 1; stack <= 3; stack += 1) {
      const data = dataOf<{ stacks: number }>(
        executeDevCommand('card sharpened_embers bo', context),
      );
      expect(data.stacks).toBe(stack);
    }
    expect(state.loadout.sharpened_embers).toBe(3);

    expectRejected(executeDevCommand('card sharpened_embers bo', context), 'invalid_phase');
    expect(state.loadout.sharpened_embers).toBe(3);
  });

  it('rejects an unknown card and a missing card id', () => {
    for (const command of ['card nope', 'card']) {
      const context = makeContext();
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
  });

  it('clears the loadout, tag, offer, picks, and ready flag', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { quick_hands: 2 };
    state.tag = 1;
    state.offer = ['quick_hands'];
    state.picksRemaining = 2;
    state.ready = true;
    state.bankedPicks = 1;

    dataOf(executeDevCommand('clearCards', context));

    expect(state.loadout).toEqual({});
    expect(state.tag).toBe(0);
    expect(state.offer).toEqual([]);
    expect(state.picksRemaining).toBe(0);
    expect(state.ready).toBe(false);
    expect(state.bankedPicks).toBe(1);
  });

  it('sets carried embers within the content cap', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    dataOf(executeDevCommand(`embers ${EMBER.carryCap}`, context));
    expect(state.embers).toBe(EMBER.carryCap);

    for (const command of ['embers 4', 'embers -1', 'embers abc', 'embers']) {
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
    expect(state.embers).toBe(EMBER.carryCap);
  });
});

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

describe('dev edits: weapon', () => {
  it('equips each valid weapon id immediately and preserves passive stacks', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { sharpened_embers: 2, quick_hands: 1 };
    state.tag = 1;

    for (const weapon of WEAPONS) {
      const data = dataOf<{
        playerId: string;
        weaponId: string;
        wireId: number;
        name: string;
      }>(executeDevCommand(`weapon ${weapon.id}`, context));

      expect(data).toMatchObject({
        playerId: 'p1',
        weaponId: weapon.id,
        wireId: weapon.wireId,
        name: weapon.name,
      });
      expect(state.weaponId, weapon.id).toBe(weapon.id);
      expect(state.loadout, weapon.id).toEqual({ sharpened_embers: 2, quick_hands: 1 });
      expect(state.tag, weapon.id).toBe(1);
    }
  });

  it('rejects unknown and missing weapon ids without changing the loadout', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { quick_hands: 1 };
    const before = state.weaponId;

    const unknown = executeDevCommand('weapon nope', context);
    expectRejected(unknown, 'invalid_args');
    for (const weapon of WEAPONS) {
      expect(unknown.message ?? '', weapon.id).toContain(weapon.id);
    }

    for (const command of ['weapon', 'weapon scatter extra', 'weapon Ember_Pistol']) {
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
    expect(state.weaponId).toBe(before);
    expect(state.loadout).toEqual({ quick_hands: 1 });
  });

  it('reports the active weapon in loadout and documents the verb in help', () => {
    const context = makeContext();
    dataOf(executeDevCommand('weapon needle', context));

    const loadouts = dataOf<{ players: Array<{ id: string; weaponId: string }> }>(
      executeDevCommand('loadout', context),
    );
    expect(loadouts.players.find((player) => player.id === 'p1')?.weaponId).toBe('needle');

    const help = dataOf<HelpData>(executeDevCommand('help', context));
    const entry = help.commands.find((command) => command.verb === 'weapon');
    expect(entry?.usage).toBe('weapon <id>');
    expect(entry?.summary.length).toBeGreaterThan(0);
  });
});

/**
 * FR-9 / AC-9: the DEV_TOOLS=1 dispatcher resolves ids from content, so these
 * commands must work for the new weapons and burn cards without a static list.
 */
describe('dev edits: flame wand, chain spark, and burn cards (FR-9 / AC-9)', () => {
  const newWeapons = [
    { id: 'flamewand', wireId: 4, name: 'Flame Wand' },
    { id: 'spark', wireId: 5, name: 'Chain Spark' },
  ] as const;

  const newCards = [
    { id: 'kindling', tag: 1 },
    { id: 'wildfire', tag: 1 },
    { id: 'w_flame', tag: 1, replacesWeaponId: 'flamewand' },
    { id: 'w_spark', tag: 2, replacesWeaponId: 'spark' },
  ] as const;

  it('equips flamewand and spark immediately and reports them through loadout', () => {
    for (const weapon of newWeapons) {
      const context = makeContext();
      const state = combatOf(context, 'p1');
      state.loadout = { sharpened_embers: 2 };
      state.tag = 1;

      const data = dataOf<{
        playerId: string;
        weaponId: string;
        wireId: number;
        name: string;
      }>(executeDevCommand(`weapon ${weapon.id}`, context));

      expect(data).toMatchObject({
        playerId: 'p1',
        weaponId: weapon.id,
        wireId: weapon.wireId,
        name: weapon.name,
      });
      expect(state.weaponId, weapon.id).toBe(weapon.id);
      expect(state.loadout, weapon.id).toEqual({ sharpened_embers: 2 });
      expect(state.tag, weapon.id).toBe(1);

      const loadouts = dataOf<{ players: Array<{ id: string; weaponId: string }> }>(
        executeDevCommand('loadout', context),
      );
      expect(loadouts.players.find((player) => player.id === 'p1')?.weaponId).toBe(weapon.id);
    }
  });

  it('applies kindling, wildfire, w_flame and w_spark cleanly', () => {
    for (const card of newCards) {
      const context = makeContext();
      const state = combatOf(context, 'p1');

      const data = dataOf<{ cardId: string; stacks: number; tag: number }>(
        executeDevCommand(`card ${card.id}`, context),
      );

      expect(data).toMatchObject({ cardId: card.id, stacks: 1, tag: card.tag });
      expect(state.loadout[card.id], card.id).toBe(1);
      expect(state.tag, card.id).toBe(card.tag);
      if ('replacesWeaponId' in card) {
        expect(state.weaponId, card.id).toBe(card.replacesWeaponId);
      }

      const cards = dataOf<{ cards: Array<{ id: string }> }>(executeDevCommand('cards', context));
      expect(cards.cards.map((candidate) => candidate.id)).toContain(card.id);
    }
  });

  it('stacks kindling twice and stops at the card maximum', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    expect(dataOf<{ stacks: number }>(executeDevCommand('card kindling', context)).stacks).toBe(1);
    expect(dataOf<{ stacks: number }>(executeDevCommand('card kindling', context)).stacks).toBe(2);
    expect(state.loadout.kindling).toBe(2);
    expectRejected(executeDevCommand('card kindling', context), 'invalid_phase');
    expect(state.loadout.kindling).toBe(2);
  });

  it('lists the new weapon ids in the unknown-weapon error', () => {
    const context = makeContext();
    const unknown = executeDevCommand('weapon plasma_cannon', context);
    expectRejected(unknown, 'invalid_args');
    for (const weapon of newWeapons) {
      expect(unknown.message ?? '', weapon.id).toContain(weapon.id);
    }
  });
});

describe('dev edits: state and help', () => {
  it('reports seed, collision, and per-player invulnerability in state', () => {
    const context = makeContext();
    dataOf(executeDevCommand('seed devroom', context));
    dataOf(executeDevCommand('collision off', context));
    dataOf(executeDevCommand('invuln on', context));

    const state = dataOf<StateData>(executeDevCommand('state', context));

    expect(state.seed).toBe('devroom');
    expect(state.collisionEnabled).toBe(false);
    expect(state.players[0]?.invulnerable).toBe(true);
  });

  it('lists every new verb with usage and a summary', () => {
    const context = makeContext();
    const data = dataOf<HelpData>(executeDevCommand('help', context));
    const verbs = data.commands.map((command) => command.verb);

    for (const verb of [
      'spawn',
      'spawnAt',
      'clear',
      'boss',
      'set',
      'heal',
      'down',
      'revive',
      'bleedout',
      'hp',
      'teleport',
      'invuln',
      'card',
      'clearCards',
      'embers',
      'collision',
      'seed',
      'restart',
    ]) {
      expect(verbs, verb).toContain(verb);
    }

    for (const command of data.commands) {
      expect(command.usage.length).toBeGreaterThan(0);
      expect(command.summary.length).toBeGreaterThan(0);
    }
  });

  it('keeps cards returning every content card', () => {
    const context = makeContext();
    const data = dataOf<{ cards: Array<{ id: string }> }>(executeDevCommand('cards', context));
    expect(data.cards).toHaveLength(CARDS.length);
  });
});

describe('dev edits: flare charge', () => {
  it('sets an integer charge, clears the last stoker, and reports it in state', () => {
    const context = makeContext();
    context.world.flareCharge = 10;
    context.world.flareLastStokerId = 'p1';

    const result = executeDevCommand('charge 80', context);

    expect(result.ok).toBe(true);
    expect(result.output).toBe('Charge set to 80.');
    expect(context.world.flareCharge).toBe(80);
    expect(context.world.flareLastStokerId).toBeNull();
    expect(dataOf<StateData>(executeDevCommand('state', context)).flareCharge).toBe(80);
  });

  it('rejects out-of-range, fractional, missing, and non-numeric charges', () => {
    for (const command of ['charge 101', 'charge -1', 'charge 8.5', 'charge abc', 'charge']) {
      const context = makeContext();
      context.world.flareCharge = 12;
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(context.world.flareCharge).toBe(12);
    }
  });
});
