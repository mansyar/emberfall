import { expect } from 'vitest';
import { createRng, type ArenaId } from '@emberfall/shared';
import { DevLog, type DevContext, type DevResult } from '../../server/src/dev.ts';
import type { Room, RoomPlayer } from '../../server/src/rooms.ts';
import { createWorld, ensurePlayer, startCombat } from '../../server/src/sim/world.ts';

export interface StateData {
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

export interface SpawnData {
  kind: string;
  kindNumber: number;
  spawned: number;
  skipped: number;
  liveEnemies: number;
}

export interface SpawnAtData {
  enemyId: number;
  kind: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
}

export interface HelpData {
  commands: Array<{ verb: string; usage: string; summary: string }>;
}

export function roomPlayer(id: string, displayName: string, x = 120, y = 140): RoomPlayer {
  return { id, displayName, x, y, aim: 1.5 };
}

export function makeContext(
  names: readonly [string, string][] = [['p1', 'Ada']],
  arenaId?: ArenaId,
): DevContext {
  const world = createWorld(createRng(7), {
    seed: 'TEST',
    ...(arenaId === undefined ? {} : { arenaId }),
  });
  const room: Room = { code: 'TEST', preset: 'blaze', players: new Map(), emptySinceMs: null };

  for (const [id, displayName] of names) {
    room.players.set(id, roomPlayer(id, displayName));
    ensurePlayer(world, id);
  }
  startCombat(world, room.players.values());

  return { playerId: names[0]?.[0] ?? 'p1', roomCode: room.code, room, world, log: new DevLog() };
}

export function dataOf<T>(result: DevResult): T {
  expect(result.ok).toBe(true);
  return result.data as T;
}

export function expectRejected(result: DevResult, error: string): void {
  expect(result.ok).toBe(false);
  expect(result.error).toBe(error);
  expect(result.message).toBeTruthy();
}

export function combatOf(context: DevContext, id: string) {
  const state = context.world.players.get(id);
  if (state === undefined) {
    throw new Error(`missing combat state for ${id}`);
  }
  return state;
}

export function enemyIds(context: DevContext): number[] {
  return context.world.enemies.map((enemy) => enemy.id);
}

/**
 * FR-9 / AC-9: the DEV_TOOLS=1 dispatcher resolves ids from content, so these
 * commands must work for the new weapons and burn cards without a static list.
 */
