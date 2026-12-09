import { describe, expect, it } from 'vitest';

import {
  decodeMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type ProtocolMessage,
  type ServerMessage,
} from '@emberfall/shared';

import { createHandlers } from '../../server/src/handlers.ts';
import {
  createSessionContext,
  type SessionContext,
  type Socket,
} from '../../server/src/session.ts';

const OPEN = 1;

/** A socket with only the surface session handlers use, so no cast is needed. */
function fakeSocket(): {
  readonly socket: Socket;
  readonly binary: Uint8Array[];
  readonly texts: string[];
  readonly closeCount: () => number;
} {
  const binary: Uint8Array[] = [];
  const texts: string[] = [];
  let closes = 0;
  const socket: Socket = {
    data: { playerId: null, roomCode: null },
    readyState: OPEN,
    send(data) {
      if (typeof data === 'string') {
        texts.push(data);
      } else if (data instanceof Uint8Array) {
        binary.push(data);
      }
      return 1;
    },
    close() {
      closes += 1;
    },
  };
  return { socket, binary, texts, closeCount: () => closes };
}

function harness(overrides: Partial<SessionContext> = {}): {
  readonly ctx: SessionContext;
  readonly handlers: ReturnType<typeof createHandlers>;
  readonly fake: ReturnType<typeof fakeSocket>;
  readonly sent: ServerMessage[];
  readonly broadcast: ServerMessage[];
  readonly join: () => string;
} {
  const fake = fakeSocket();
  const sent: ServerMessage[] = [];
  const broadcast: ServerMessage[] = [];
  const ctx = createSessionContext();
  // Patch the context in place: its helpers close over this same object, so a
  // spread copy would leave their outbound calls pointing at the original.
  Object.assign(ctx, overrides, {
    send(_socket: Socket, message: ServerMessage): void {
      sent.push(message);
    },
  });
  const handlers = createHandlers(ctx);

  return {
    ctx,
    handlers,
    fake,
    sent,
    broadcast,
    join() {
      handlers.handleFrame(
        fake.socket,
        encodeMessage({ type: 'join', roomCode: '', displayName: 'Ada' }),
      );
      const { playerId, roomCode } = fake.socket.data;
      if (playerId === null || roomCode === null) {
        throw new Error('join did not attach the socket to a room');
      }
      sent.length = 0;
      fake.binary.length = 0;
      return roomCode;
    },
  };
}

function decodedFrames(frames: readonly Uint8Array[]): ProtocolMessage[] {
  const messages: ProtocolMessage[] = [];
  for (const frame of frames) {
    const decoded = decodeMessage(frame);
    if (decoded.ok) {
      messages.push(decoded.message);
    }
  }
  return messages;
}

describe('session message handlers', () => {
  it('joins a new room through the context and attaches the socket', () => {
    const h = harness();

    h.handlers.handleFrame(
      h.fake.socket,
      encodeMessage({ type: 'join', roomCode: '', displayName: 'Ada' }),
    );

    expect(h.fake.socket.data.roomCode).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(h.sent).toContainEqual({
      type: 'welcome',
      playerId: expect.any(String),
      roomCode: h.fake.socket.data.roomCode,
      roster: [{ id: expect.any(String), displayName: 'Ada', isHost: true }],
      token: expect.stringMatching(/^[0-9a-f]{64}$/),
      preset: 'blaze',
      arenaId: 'campsite',
    });
    expect(h.sent.some((message) => message.type === 'loadout')).toBe(true);
  });

  it('rejects an invalid join before touching the registry', () => {
    const h = harness();

    h.handlers.handleFrame(
      h.fake.socket,
      encodeMessage({ type: 'join', roomCode: '', displayName: '   ' }),
    );

    expect(h.sent).toEqual([
      { type: 'error', code: 'invalid_join', message: 'A display name is required.' },
    ]);
    expect(h.ctx.registry.roomCount).toBe(0);
  });

  it('forfeits the seat on leave and closes the socket', () => {
    const h = harness();

    const roomCode = h.join();
    const playerId = h.fake.socket.data.playerId;
    if (playerId === null) {
      throw new Error('join did not assign a player id');
    }

    h.handlers.handleClientMessage(h.fake.socket, { type: 'leave' });

    // Explicit leave is not a drop: the seat and its token die at once rather
    // than going away for the reconnect window.
    expect(h.ctx.reconnects.has(playerId)).toBe(false);
    expect(h.ctx.registry.getRoom(roomCode)?.players.has(playerId)).toBe(false);
    expect(h.fake.closeCount()).toBe(1);
  });

  it('answers a hit report with exactly one verdict through the context', () => {
    const h = harness();
    const roomCode = h.join();
    const playerId = h.fake.socket.data.playerId;
    if (playerId === null) {
      throw new Error('join did not assign a player id');
    }

    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'hit',
      playerId,
      enemyId: 1,
      seq: 7,
      damage: 5,
    });

    const verdicts = h.sent.filter((message) => message.type === 'hitResult');
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0]).toMatchObject({ seq: 7, enemyId: 1, killed: false });
    expect(h.ctx.worlds.has(roomCode)).toBe(true);
  });

  it('answers a hit from an unknown room with a rejected verdict', () => {
    const h = harness();
    h.fake.socket.data.playerId = 'p1';
    h.fake.socket.data.roomCode = 'NOPE';

    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'hit',
      playerId: 'p1',
      enemyId: 3,
      seq: 9,
      damage: 5,
    });

    expect(h.sent).toEqual([
      { type: 'hitResult', seq: 9, enemyId: 3, accepted: false, enemyHp: 0, killed: false },
    ]);
  });

  it('restarts an ended run once and broadcasts the restart to the room', () => {
    const h = harness();
    const roomCode = h.join();
    const world = h.ctx.worlds.get(roomCode);
    if (world === undefined) {
      throw new Error('join did not create a world');
    }

    h.handlers.handleClientMessage(h.fake.socket, { type: 'restart' });
    expect(h.sent).toEqual([
      { type: 'error', code: 'invalid_phase', message: 'The run has not ended yet.' },
    ]);

    h.sent.length = 0;
    world.ended = true;
    h.handlers.handleClientMessage(h.fake.socket, { type: 'restart' });

    expect(decodedFrames(h.fake.binary).some((message) => message.type === 'snapshot')).toBe(true);
    expect(h.ctx.restartedRooms.has(roomCode)).toBe(true);
    // The restart notice goes out per socket with that seat's fresh token.
    expect(h.sent).toContainEqual(
      expect.objectContaining({
        type: 'runRestarted',
        token: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    );
  });

  it('reports an unknown binary tag with the codec error code', () => {
    const h = harness();

    // A well-framed header with a tag the codec has never heard of.
    h.handlers.handleFrame(h.fake.socket, new Uint8Array([2, 0, 0, 0, PROTOCOL_VERSION, 0xff]));

    expect(h.sent).toEqual([
      {
        type: 'error',
        code: 'unknown_type',
        message: 'Unknown message tag 255',
      },
    ]);
  });

  it('rejects a server-only message in the dispatch default branch', () => {
    const h = harness();

    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'welcome',
      playerId: 'p1',
      roomCode: 'ABCD',
      roster: [],
    });

    expect(h.sent).toEqual([
      {
        type: 'error',
        code: 'invalid_message',
        message: 'The server does not accept that message.',
      },
    ]);
  });

  it('answers a ping with a pong without joining a room', () => {
    const h = harness();

    h.handlers.handleClientMessage(h.fake.socket, { type: 'ping', nonce: 42 });

    expect(h.sent).toEqual([{ type: 'pong', nonce: 42 }]);
  });

  it('rejects text frames unless the dev channel is enabled at creation', () => {
    const h = harness();

    h.handlers.handleFrame(h.fake.socket, '{"type":"devCommand"}');

    expect(h.sent).toEqual([
      { type: 'error', code: 'protocol_error', message: 'Frames must be binary.' },
    ]);
  });

  it('routes dev text through the dev channel when the gate is open', () => {
    const h = harness({ devTools: true });

    h.handlers.handleFrame(h.fake.socket, '{"type":"devCommand","command":{}}');

    const [text] = h.fake.texts;
    if (text === undefined) {
      throw new Error('the dev channel did not answer');
    }
    expect(JSON.parse(text)).toMatchObject({ type: 'devResult', ok: false });
  });

  it('requires a join before reporting state, and stores a finite report afterwards', () => {
    const h = harness();

    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'state',
      playerId: 'p1',
      x: 12,
      y: 34,
      aim: 0,
      vx: 0,
      vy: 0,
      hp: 100,
      downed: false,
      shield: 0,
    });
    expect(h.sent).toEqual([
      { type: 'error', code: 'invalid_message', message: 'Join a room before sending state.' },
    ]);

    const roomCode = h.join();
    const playerId = h.fake.socket.data.playerId;
    if (playerId === null) {
      throw new Error('join did not assign a player id');
    }
    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'state',
      playerId,
      x: 12,
      y: 34,
      aim: 0.5,
      vx: 0,
      vy: 0,
      hp: 100,
      downed: false,
      shield: 0,
    });
    expect(h.ctx.registry.getRoom(roomCode)?.players.get(playerId)?.x).toBe(12);
  });

  it('rejects a non-finite state report without moving the player', () => {
    const h = harness();
    h.join();
    const playerId = h.fake.socket.data.playerId;
    if (playerId === null) {
      throw new Error('join did not assign a player id');
    }

    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'state',
      playerId,
      x: Number.NaN,
      y: 0,
      aim: 0,
      vx: 0,
      vy: 0,
      hp: 100,
      downed: false,
      shield: 0,
    });

    expect(h.sent).toEqual([
      { type: 'error', code: 'protocol_error', message: 'State coordinates must be finite.' },
    ]);
  });

  it('joins an existing room from a second socket and refuses a duplicate join', () => {
    const h = harness();
    const roomCode = h.join();

    h.handlers.handleFrame(
      h.fake.socket,
      encodeMessage({ type: 'join', roomCode, displayName: 'Ada' }),
    );
    expect(h.sent).toEqual([
      {
        type: 'error',
        code: 'invalid_message',
        message: 'This connection has already joined a room.',
      },
    ]);

    const other = fakeSocket();
    h.handlers.handleFrame(
      other.socket,
      encodeMessage({ type: 'join', roomCode, displayName: 'Grace' }),
    );
    expect(other.socket.data.roomCode).toBe(roomCode);
    expect(other.socket.data.playerId).not.toBeNull();
    expect(h.ctx.registry.getRoom(roomCode)?.players.size).toBe(2);
  });

  it('reports a missing room code as a join rejection', () => {
    const h = harness();

    h.handlers.handleFrame(
      h.fake.socket,
      encodeMessage({ type: 'join', roomCode: 'ZZZZ', displayName: 'Grace' }),
    );

    expect(h.sent).toEqual([
      { type: 'error', code: 'room_not_found', message: 'No room has that code.' },
    ]);
  });

  it('ignores state and revive reports that do not belong to the sender', () => {
    const h = harness();
    h.join();
    const playerId = h.fake.socket.data.playerId;
    if (playerId === null) {
      throw new Error('join did not assign a player id');
    }

    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'state',
      playerId: 'somebody-else',
      x: 1,
      y: 2,
      aim: 0,
      vx: 0,
      vy: 0,
      hp: 100,
      downed: false,
      shield: 0,
    });
    h.handlers.handleClientMessage(h.fake.socket, { type: 'revive', targetId: playerId });
    h.handlers.handleClientMessage(h.fake.socket, { type: 'helpPing' });
    h.handlers.handleClientMessage(h.fake.socket, { type: 'ready', playerId, ready: true });
    h.handlers.handleClientMessage(h.fake.socket, { type: 'pick', playerId, cardId: 'missing' });

    expect([...h.ctx.registry.all()][0]?.players.get(playerId)?.x).toBe(0);
    expect(h.sent).toEqual([
      { type: 'error', code: 'invalid_message', message: 'That card is not in this dawn offer.' },
    ]);
  });

  it('requires a join before restarting or reporting a hit', () => {
    const h = harness();

    h.handlers.handleClientMessage(h.fake.socket, { type: 'restart' });
    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'hit',
      playerId: 'p1',
      enemyId: 1,
      seq: 1,
      damage: 1,
    });

    expect(h.sent).toEqual([
      { type: 'error', code: 'invalid_message', message: 'Join a room before restarting.' },
      { type: 'error', code: 'invalid_message', message: 'Join a room before reporting a hit.' },
    ]);
  });

  it('requires a join before stoking and stoking or firing', () => {
    const h = harness();

    h.handlers.handleClientMessage(h.fake.socket, { type: 'stoke', phase: 'start', charge: 0 });
    h.handlers.handleClientMessage(h.fake.socket, {
      type: 'shot',
      playerId: 'p1',
      seq: 1,
      x: 0,
      y: 0,
      aim: 0,
      weaponId: 0,
    });
    h.handlers.handleClientMessage(h.fake.socket, { type: 'pick', playerId: 'p1', cardId: 'card' });
    h.handlers.handleClientMessage(h.fake.socket, { type: 'ready', playerId: 'p1', ready: true });

    expect(
      h.sent.map((message) => (message.type === 'error' ? message.code : message.type)),
    ).toEqual(['invalid_message', 'invalid_message', 'invalid_message', 'invalid_message']);
  });
});
