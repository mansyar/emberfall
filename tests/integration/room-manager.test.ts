import { describe, expect, it } from 'vitest';

import { MAX_PLAYERS } from '@emberfall/shared';

import {
  EMPTY_ROOM_TTL_MS,
  MAX_DISPLAY_NAME_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  RoomRegistry,
  normalizeRoomCode,
  validateJoin,
} from '../../server/src/rooms.ts';

const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}$/;

function accept(roomCode: string, displayName: string): { roomCode: string; displayName: string } {
  const result = validateJoin(roomCode, displayName);
  if (!result.ok) {
    throw new Error(`Expected a valid join, got: ${result.message}`);
  }
  return result;
}

function reject(roomCode: string, displayName: string): string {
  const result = validateJoin(roomCode, displayName);
  if (result.ok) {
    throw new Error('Expected the join to be rejected');
  }
  return result.message;
}

describe('validateJoin', () => {
  it('trims the display name and uppercases the room code', () => {
    const result = accept('  ab2h  ', '  Ada  ');
    expect(result.roomCode).toBe('AB2H');
    expect(result.displayName).toBe('Ada');
  });

  it('treats an empty code as create', () => {
    expect(accept('', 'Ada').roomCode).toBe('');
    expect(accept('   ', 'Ada').roomCode).toBe('');
  });

  it('rejects a blank name', () => {
    expect(reject('', '')).toContain('display name');
    expect(reject('', '   ')).toContain('display name');
  });

  it('rejects a name over the limit', () => {
    expect(reject('', 'x'.repeat(MAX_DISPLAY_NAME_LENGTH + 1))).toContain('16');
  });

  it('accepts a name exactly at the limit', () => {
    expect(accept('', 'x'.repeat(MAX_DISPLAY_NAME_LENGTH)).displayName).toHaveLength(16);
  });

  it('rejects a code that is not four characters', () => {
    expect(reject('ABC', 'Ada')).toContain('4');
    expect(reject('ABCDE', 'Ada')).toContain('4');
  });
});

describe('room codes', () => {
  it('uses the unambiguous four-symbol alphabet', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');

    expect(room.code).toHaveLength(ROOM_CODE_LENGTH);
    expect(room.code).toMatch(ROOM_CODE_PATTERN);
    for (const character of room.code) {
      expect(ROOM_CODE_ALPHABET).toContain(character);
    }
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[IO01]/);
  });

  it('generates unique codes across many rooms', () => {
    const registry = new RoomRegistry();
    const codes = new Set<string>();

    for (let index = 0; index < 200; index += 1) {
      codes.add(registry.createRoom(`Player ${index}`, `p${index}`).room.code);
    }

    expect(codes.size).toBe(200);
    expect(registry.roomCount).toBe(200);
  });

  it('normalizes a code for lookup', () => {
    expect(normalizeRoomCode('  ab2h ')).toBe('AB2H');
  });
});

describe('RoomRegistry', () => {
  it('rejects an unknown preset or arena when creating a room', () => {
    const registry = new RoomRegistry();

    expect(() => registry.createRoom('Ada', 'p1', 'volcano' as never)).toThrow(
      /Unknown difficulty preset/,
    );
    expect(() => registry.createRoom('Ada', 'p1', 'blaze', 'volcano' as never)).toThrow(
      /Unknown arena/,
    );
    expect(registry.roomCount).toBe(0);
  });

  it('passes host to the earliest join sequence, not insertion order', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');
    registry.joinRoom(room.code, 'p2', 'Bo');
    registry.joinRoom(room.code, 'p3', 'Cy');

    const p3 = room.players.get('p3');
    if (p3 === undefined) {
      throw new Error('p3 must be in the room');
    }
    room.players.set('p3', { ...p3, joinSeq: 0 });

    registry.leaveRoom(room.code, 'p1', 0);
    expect(room.hostId).toBe('p3');
  });

  it('starts a created room with only its creator', () => {
    const registry = new RoomRegistry();
    const { room, player } = registry.createRoom('Ada', 'p1');

    expect(player).toMatchObject({ id: 'p1', displayName: 'Ada', x: 0, y: 0, aim: 0 });
    expect(room.players.size).toBe(1);
    expect(room.emptySinceMs).toBeNull();
    expect(registry.playerCount).toBe(1);
  });

  it('joins an existing room in any case', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');

    const joined = registry.joinRoom(room.code.toLowerCase(), 'p2', 'Bo');
    expect(joined.ok).toBe(true);
    if (!joined.ok) {
      return;
    }
    expect(joined.room).toBe(room);
    expect([...room.players.keys()]).toEqual(['p1', 'p2']);
    expect(registry.playerCount).toBe(2);
  });

  it('reports an unknown room', () => {
    const registry = new RoomRegistry();
    expect(registry.joinRoom('ZZZZ', 'p1', 'Ada')).toEqual({
      ok: false,
      reason: 'room_not_found',
    });
  });

  it('rejects the fifth player', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');

    for (let index = 2; index <= MAX_PLAYERS; index += 1) {
      expect(registry.joinRoom(room.code, `p${index}`, `Player ${index}`).ok).toBe(true);
    }

    expect(registry.joinRoom(room.code, 'p5', 'Fifth')).toEqual({
      ok: false,
      reason: 'room_full',
    });
    expect(room.players.size).toBe(MAX_PLAYERS);
  });

  it('marks a room empty when its last player leaves', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');

    registry.leaveRoom(room.code, 'p1', 5_000);
    expect(room.emptySinceMs).toBe(5_000);
    expect(registry.getRoom(room.code)).toBe(room);
    expect(registry.playerCount).toBe(0);
  });

  it('clears the empty mark when someone rejoins', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');

    registry.leaveRoom(room.code, 'p1', 5_000);
    expect(registry.joinRoom(room.code, 'p2', 'Bo').ok).toBe(true);
    expect(room.emptySinceMs).toBeNull();
  });

  it('ignores a leave from a player who is not in the room', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');

    registry.leaveRoom(room.code, 'stranger', 5_000);
    expect(room.players.size).toBe(1);
    expect(room.emptySinceMs).toBeNull();
    expect(registry.leaveRoom('ZZZZ', 'p1', 5_000)).toBeUndefined();
  });

  it('sweeps a room only after the TTL', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');
    registry.leaveRoom(room.code, 'p1', 0);

    expect(registry.sweep(EMPTY_ROOM_TTL_MS - 1)).toEqual([]);
    expect(registry.roomCount).toBe(1);

    expect(registry.sweep(EMPTY_ROOM_TTL_MS)).toEqual([room.code]);
    expect(registry.roomCount).toBe(0);
    expect(registry.getRoom(room.code)).toBeUndefined();
  });

  it('never sweeps an occupied room', () => {
    const registry = new RoomRegistry();
    registry.createRoom('Ada', 'p1');

    expect(registry.sweep(EMPTY_ROOM_TTL_MS * 10)).toEqual([]);
    expect(registry.roomCount).toBe(1);
  });
});
