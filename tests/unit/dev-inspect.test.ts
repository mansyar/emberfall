import { describe, expect, it } from 'vitest';

import { CARDS } from '@emberfall/content';
import { NIGHT_PHASE, createRng } from '@emberfall/shared';

import {
  DevLog,
  executeDevCommand,
  type DevContext,
  type DevResult,
} from '../../server/src/dev.ts';
import type { Room } from '../../server/src/rooms.ts';
import {
  createWorld,
  ensurePlayer,
  startCombat,
  type PlayerCombatState,
} from '../../server/src/sim/world.ts';
import { statsFor } from '../../server/src/sim/loadout.ts';

interface PlayerSummary {
  id: string;
  name: string;
  x: number;
  y: number;
  aim: number;
  hp: number;
  downed: boolean;
  invulnerable: boolean;
  kills: number;
  embers: number;
  loadout: Record<string, number>;
  weaponId: string;
  tag: number;
  picksRemaining: number;
  ready: boolean;
}

interface EnemySummary {
  id: number;
  kind: number;
  behavior: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
}

interface StateData {
  roomCode: string;
  night: number;
  phase: number;
  remainingMs: number;
  fireHp: number;
  fireMaxHp: number;
  lightRadius: number;
  ended: boolean;
  started: boolean;
  carriedPoints: number;
  spawnQueue: number[];
  players: PlayerSummary[];
  enemies: EnemySummary[];
  projectiles: unknown[];
  droppedEmbers: unknown[];
}

interface PlayersData {
  players: PlayerSummary[];
}

interface EnemiesData {
  enemies: EnemySummary[];
}

interface CardsData {
  cards: Array<{
    id: string;
    name: string;
    tag: number;
    maxStacks: number;
    description: string;
  }>;
}

interface LoadoutData {
  players: Array<{
    id: string;
    loadout: Record<string, number>;
    weaponId: string;
    tag: number;
    picksRemaining: number;
    ready: boolean;
    stats: ReturnType<typeof statsFor>;
  }>;
}

interface LogData {
  entries: Array<{ at: string; playerId: string; verb: string; ok: boolean; error?: string }>;
}

interface HelpData {
  commands: Array<{ verb: string; usage: string; summary: string }>;
}

function makeContext(): { context: DevContext; combat: PlayerCombatState } {
  const world = createWorld(createRng(7));
  const room: Room = { code: 'TEST', preset: 'blaze', players: new Map(), emptySinceMs: null };
  room.players.set('p1', { id: 'p1', displayName: 'Ada', x: 120, y: 140, aim: 1.5 });

  const combat = ensurePlayer(world, 'p1');
  combat.loadout = { quick_hands: 2 };
  combat.tag = 1;
  combat.picksRemaining = 1;
  combat.ready = true;
  startCombat(world, room.players.values());

  return {
    context: { playerId: 'p1', roomCode: room.code, room, world, log: new DevLog() },
    combat,
  };
}

function dataOf<T>(result: DevResult): T {
  expect(result.ok).toBe(true);
  // The result data is the documented shape under test; narrow it once here.
  return result.data as T;
}

describe('executeDevCommand', () => {
  it('reports the current room and world for state', () => {
    const { context } = makeContext();
    const data = dataOf<StateData>(executeDevCommand('state', context));

    expect(data.roomCode).toBe('TEST');
    expect(data.night).toBe(1);
    expect(data.phase).toBe(NIGHT_PHASE.night);
    expect(data.remainingMs).toBe(Math.ceil(context.world.nightRemainingMs));
    expect(data.fireHp).toBe(context.world.fireHp);
    expect(data.fireMaxHp).toBe(context.world.fireMaxHp);
    expect(data.lightRadius).toBe(context.world.lightRadius);
    expect(data.ended).toBe(false);
    expect(data.started).toBe(true);
    expect(data.carriedPoints).toBe(context.world.carriedPoints);
    expect(data.spawnQueue).toEqual(context.world.spawnQueue);
    expect(data.players).toHaveLength(context.room.players.size);
    expect(data.players).toHaveLength(context.world.players.size);
    expect(data.enemies).toHaveLength(context.world.enemies.length);
    expect(data.enemies.length).toBeGreaterThan(0);
    expect(data.projectiles).toEqual([]);
    expect(data.droppedEmbers).toEqual([]);
  });

  it('uses the dawn timer during dawn and zero otherwise', () => {
    const { context } = makeContext();
    context.world.phase = NIGHT_PHASE.dawn;
    context.world.nightRemainingMs = 999;
    context.world.dawnRemainingMs = 1234.5;

    const dawn = dataOf<StateData>(executeDevCommand('state', context));
    expect(dawn.phase).toBe(NIGHT_PHASE.dawn);
    expect(dawn.remainingMs).toBe(1235);

    context.world.phase = NIGHT_PHASE.victory;
    context.world.ended = true;
    const victory = dataOf<StateData>(executeDevCommand('state', context));
    expect(victory.remainingMs).toBe(0);
  });

  it('reports player state with the server-owned combat fields', () => {
    const { context, combat } = makeContext();
    combat.hp = 77;
    combat.kills = 4;
    combat.embers = 2;

    const data = dataOf<PlayersData>(executeDevCommand('players', context));

    expect(data.players).toHaveLength(1);
    expect(data.players[0]).toEqual({
      id: 'p1',
      name: 'Ada',
      x: 120,
      y: 140,
      aim: 1.5,
      hp: 77,
      downed: false,
      invulnerable: false,
      kills: 4,
      embers: 2,
      loadout: { quick_hands: 2 },
      weaponId: combat.weaponId,
      tag: 1,
      picksRemaining: 1,
      ready: true,
    });
  });

  it('reports enemies with kind, behaviour, and HP', () => {
    const { context } = makeContext();
    const data = dataOf<EnemiesData>(executeDevCommand('enemies', context));

    expect(data.enemies).toHaveLength(context.world.enemies.length);
    const first = data.enemies[0];
    const source = context.world.enemies[0];
    expect(source).toBeDefined();
    expect(first).toEqual({
      id: source?.id,
      kind: source?.kind,
      behavior: source?.behavior,
      x: source?.x,
      y: source?.y,
      hp: source?.hp,
      maxHp: source?.maxHp,
    });
  });

  it('lists all content cards', () => {
    const { context } = makeContext();
    const data = dataOf<CardsData>(executeDevCommand('cards', context));

    expect(data.cards).toHaveLength(CARDS.length);
    expect(data.cards[0]).toEqual({
      id: CARDS[0]?.id,
      name: CARDS[0]?.name,
      tag: CARDS[0]?.tag,
      maxStacks: CARDS[0]?.maxStacks,
      description: CARDS[0]?.description,
    });
  });

  it('mirrors every player loadout', () => {
    const { context, combat } = makeContext();
    const data = dataOf<LoadoutData>(executeDevCommand('loadout', context));

    expect(data.players).toHaveLength(1);
    expect(data.players[0]).toEqual({
      id: 'p1',
      loadout: combat.loadout,
      weaponId: combat.weaponId,
      tag: combat.tag,
      picksRemaining: combat.picksRemaining,
      ready: combat.ready,
      stats: statsFor(combat.loadout, CARDS, combat.weaponId),
    });
  });

  it('returns the bounded command log', () => {
    const { context } = makeContext();
    context.log.record({ at: '2026-12-03T00:00:00.000Z', playerId: 'p1', verb: 'help', ok: true });

    const data = dataOf<LogData>(executeDevCommand('log', context));
    expect(data.entries).toEqual(context.log.entries());
  });

  it('describes only the verbs implemented in this phase', () => {
    const { context } = makeContext();
    const result = executeDevCommand('help', context);
    const data = dataOf<HelpData>(result);

    expect(result.output).toContain('state');
    expect(data.commands.map((command) => command.verb)).toEqual([
      'help',
      'state',
      'players',
      'enemies',
      'cards',
      'loadout',
      'log',
      'night',
      'skip',
      'phase',
      'clock',
      'pause',
      'timescale',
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
      'weapon',
      'clearCards',
      'embers',
      'collision',
      'seed',
      'restart',
      'charge',
    ]);
    for (const command of data.commands) {
      expect(command.usage.length).toBeGreaterThan(0);
      expect(command.summary.length).toBeGreaterThan(0);
    }
  });

  it('returns a structured error for an unknown or empty verb', () => {
    const { context } = makeContext();

    for (const command of ['bogus', '', 'fly away']) {
      const result = executeDevCommand(command, context);
      expect(result.ok, command).toBe(false);
      expect(result.error, command).toBe('unknown_command');
      expect(result.message, command).toBeTruthy();
    }
  });
});
