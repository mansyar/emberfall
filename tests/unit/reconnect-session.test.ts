/**
 * Phase 1 reconnect-server tests: token lifecycle, away transitions, frozen
 * timers, and tick-driven expiry. All clocks are injected so the 60 s window is
 * deterministic and no wall-clock wait is needed.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { CAMPSITE } from '@emberfall/content';
import { MAX_PLAYERS, NIGHT_PHASE } from '@emberfall/shared';

import { RoomRegistry, type Room } from '../../server/src/rooms.ts';
import {
  RECONNECT_WINDOW_MS,
  activePlayers,
  createSessionContext,
  expireAwaySeats,
  hashReconnectToken,
  markSeatAway,
  type SessionContext,
  type Socket,
} from '../../server/src/session.ts';
import { ensurePlayer, startCombat, stepWorld } from '../../server/src/sim/world.ts';

const OPEN = 1;

function fakeSocket(): Socket {
  return {
    data: { playerId: null, roomCode: null },
    readyState: OPEN,
    send: () => 1,
    close: () => {},
  };
}

function harness(): { readonly ctx: SessionContext; readonly room: Room } {
  const ctx = createSessionContext({ devTools: false });
  const room = ctx.registry.createRoom('Ada', 'p1').room;
  return { ctx, room };
}

function addSeat(ctx: SessionContext, roomCode: string, id: string): void {
  const room = ctx.registry.getRoom(roomCode);
  if (room === undefined) {
    throw new Error(`no room ${roomCode}`);
  }
  room.players.set(id, {
    id,
    displayName: id.toUpperCase(),
    x: CAMPSITE.fire.x,
    y: CAMPSITE.fire.y,
    aim: 0,
  });
  ctx.attach(fakeSocket(), room, id);
  const world = ctx.worldFor(room);
  ensurePlayer(world, id);
}

describe('reconnect token lifecycle (FR-1, AC-1)', () => {
  it('hashes raw tokens with SHA-256', () => {
    const raw = 'a-raw-reconnect-token';
    expect(hashReconnectToken(raw)).toBe(createHash('sha256').update(raw).digest('hex'));
  });

  it('issues an opaque token on join and stores only its hash', () => {
    const { ctx, room } = harness();
    const socket = fakeSocket();

    const token = ctx.attach(socket, room, 'p1');

    // 32 crypto-random bytes as lowercase hex: unguessable and never the stored value.
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const seat = ctx.reconnects.get('p1');
    expect(seat).toBeDefined();
    expect(seat?.roomCode).toBe(room.code);
    expect(seat?.tokenHash).toBe(hashReconnectToken(token));
    expect(seat?.tokenHash).not.toBe(token);
    expect(JSON.stringify(seat)).not.toContain(token);
    expect(socket.data.playerId).toBe('p1');
    expect(socket.data.roomCode).toBe(room.code);
  });

  it('issues a distinct token per join and replaces the stored hash', () => {
    const { ctx, room } = harness();
    const socket = fakeSocket();

    const first = ctx.attach(socket, room, 'p1');
    const firstHash = ctx.reconnects.get('p1')?.tokenHash;
    socket.data.playerId = null;
    socket.data.roomCode = null;
    const second = ctx.attach(socket, room, 'p1');

    expect(second).not.toBe(first);
    expect(ctx.reconnects.get('p1')?.tokenHash).toBe(hashReconnectToken(second));
    expect(ctx.reconnects.get('p1')?.tokenHash).not.toBe(firstHash);
  });
});

describe('away transitions (FR-2, AC-2, AC-4)', () => {
  it('reserves the seat, removes it from play, and freezes downed timers', () => {
    const { ctx, room } = harness();
    ctx.attach(fakeSocket(), room, 'p1');
    const world = ctx.worldFor(room);
    const state = ensurePlayer(world, 'p1');
    startCombat(world, room.players.values());
    state.downed = true;
    state.hp = 0;
    state.bleedoutMs = 5000;
    state.reviveGraceUntilMs = 4200;

    markSeatAway(ctx, 'p1', room.code, 1000);

    expect(ctx.reconnects.get('p1')?.awaySinceMs).toBe(1000);
    expect(room.players.has('p1')).toBe(true);
    expect(activePlayers(ctx, room)).toEqual([]);
    expect(world.ended).toBe(false);

    // The tick loop passes only active players into the sim, so bleedout and
    // revive timers do not drain while the seat is away.
    stepWorld(world, activePlayers(ctx, room), 2000, 1000);
    stepWorld(world, activePlayers(ctx, room), 3000, 1000);
    expect(state.bleedoutMs).toBe(5000);
    expect(state.reviveGraceUntilMs).toBe(4200);
    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.ended).toBe(false);
  });

  it('keeps the rest of the run live while an away seat is out of play', () => {
    const { ctx, room } = harness();
    ctx.attach(fakeSocket(), room, 'p1');
    addSeat(ctx, room.code, 'p2');
    const world = ctx.worldFor(room);
    startCombat(world, room.players.values());

    markSeatAway(ctx, 'p1', room.code, 1000);

    expect(activePlayers(ctx, room).map((player) => player.id)).toEqual(['p2']);
    const awayHp = world.players.get('p1')?.hp;
    stepWorld(world, activePlayers(ctx, room), 1100, 50);
    expect(world.ended).toBe(false);
    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.players.get('p1')?.hp).toBe(awayHp);
  });

  it('settles a held stoke session when the seat goes away', () => {
    const { ctx, room } = harness();
    ctx.attach(fakeSocket(), room, 'p1');
    const world = ctx.worldFor(room);
    const state = ensurePlayer(world, 'p1');
    startCombat(world, room.players.values());
    state.stokeStartMs = world.simTimeMs;
    world.stokeChannelStartMs = world.simTimeMs;
    world.stokeChannelReceiptMs = 1000;

    markSeatAway(ctx, 'p1', room.code, 1000);

    expect(state.stokeStartMs).toBeNull();
  });
});

describe('expiry and forfeit (FR-8, AC-6, AC-10)', () => {
  it('does not forfeit before the full 60 s window elapses', () => {
    const { ctx, room } = harness();
    ctx.attach(fakeSocket(), room, 'p1');
    markSeatAway(ctx, 'p1', room.code, 1000);

    expect(expireAwaySeats(ctx, 1000 + RECONNECT_WINDOW_MS - 1)).toEqual([]);
    expect(ctx.reconnects.get('p1')).toBeDefined();
    expect(room.players.has('p1')).toBe(true);
  });

  it('forfeits the seat, invalidates its token, and frees the scaling slot', () => {
    const { ctx, room } = harness();
    ctx.attach(fakeSocket(), room, 'p1');
    for (let seat = 2; seat <= MAX_PLAYERS; seat += 1) {
      addSeat(ctx, room.code, `p${seat}`);
    }
    const world = ctx.worldFor(room);
    startCombat(world, room.players.values());
    markSeatAway(ctx, 'p1', room.code, 1000);

    expect(ctx.registry.joinRoom(room.code, 'p5', 'Eve')).toEqual({
      ok: false,
      reason: 'room_full',
    });

    const forfeited = expireAwaySeats(ctx, 1000 + RECONNECT_WINDOW_MS);

    expect(forfeited).toEqual(['p1']);
    expect(ctx.reconnects.get('p1')).toBeUndefined();
    expect(room.players.has('p1')).toBe(false);
    expect(world.players.has('p1')).toBe(false);
    expect(expireAwaySeats(ctx, 1000 + RECONNECT_WINDOW_MS + 1)).toEqual([]);
    expect(ctx.registry.joinRoom(room.code, 'p5', 'Eve').ok).toBe(true);
  });

  it('does not end the run when another player still holds a seat', () => {
    const { ctx, room } = harness();
    ctx.attach(fakeSocket(), room, 'p1');
    addSeat(ctx, room.code, 'p2');
    const world = ctx.worldFor(room);
    startCombat(world, room.players.values());
    markSeatAway(ctx, 'p1', room.code, 1000);

    expect(expireAwaySeats(ctx, 1000 + RECONNECT_WINDOW_MS)).toEqual(['p1']);
    expect(world.ended).toBe(false);
    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.players.has('p1')).toBe(false);
    expect(world.players.has('p2')).toBe(true);
  });

  it('ends a solo run through the existing run-end flow at expiry', () => {
    const { ctx, room } = harness();
    ctx.attach(fakeSocket(), room, 'p1');
    const world = ctx.worldFor(room);
    ensurePlayer(world, 'p1');
    startCombat(world, room.players.values());
    markSeatAway(ctx, 'p1', room.code, 1000);

    expect(world.ended).toBe(false);
    expect(expireAwaySeats(ctx, 1000 + RECONNECT_WINDOW_MS)).toEqual(['p1']);
    expect(world.ended).toBe(true);
    expect(world.phase).toBe(NIGHT_PHASE.defeat);
  });
});

describe('hostless room state (FR-7)', () => {
  it('pins hostId null and emptySinceMs at the leave time after a solo host leaves', () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom('Ada', 'p1');
    expect(room.hostId).toBe('p1');
    expect(room.emptySinceMs).toBeNull();

    const left = registry.leaveRoom(room.code, 'p1', 1234);

    expect(left).toBe(room);
    expect(room.hostId).toBeNull();
    expect(room.emptySinceMs).toBe(1234);
    expect(room.players.size).toBe(0);
  });
});
