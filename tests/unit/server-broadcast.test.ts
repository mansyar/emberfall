import { afterEach, describe, expect, it, vi } from 'vitest';

import { decodeMessage, encodeMessage, type ServerMessage } from '@emberfall/shared';

import {
  broadcast,
  type BroadcastSocket,
  type BroadcastSockets,
  type BroadcastSpec,
} from '../../server/src/broadcast.ts';

const OPEN = 1;
const CLOSED = 3;
const ROOM_CODE = 'ABCD';

type SentFrame = string | ArrayBufferLike | Blob | ArrayBufferView;

function fakeSocket(
  readyState: number,
  onSend?: (data: SentFrame) => number,
): { readonly socket: BroadcastSocket; readonly sent: SentFrame[] } {
  const sent: SentFrame[] = [];
  const socket: BroadcastSocket = {
    readyState,
    send(data) {
      sent.push(data);
      return onSend?.(data) ?? 1;
    },
  };
  return { socket, sent };
}

const pong: ServerMessage = { type: 'pong', nonce: 42 };

function specFor(
  socketsByRoom: BroadcastSockets,
  overrides: Partial<BroadcastSpec> = {},
): BroadcastSpec {
  return {
    socketsByRoom,
    roomCode: ROOM_CODE,
    label: 'a pong',
    encode: () => encodeMessage(pong),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('room broadcast', () => {
  it('encodes once and sends the identical frame to every open socket', () => {
    const first = fakeSocket(OPEN);
    const second = fakeSocket(OPEN);
    const encode = vi.fn(() => encodeMessage(pong));

    broadcast(specFor(new Map([[ROOM_CODE, new Set([first.socket, second.socket])]]), { encode }));

    expect(encode).toHaveBeenCalledTimes(1);
    expect(first.sent).toHaveLength(1);
    expect(second.sent).toHaveLength(1);
    expect(first.sent[0]).toBe(second.sent[0]);
    expect(decodeMessage(first.sent[0] as Uint8Array)).toEqual({ ok: true, message: pong });
  });

  it('does nothing when the room has no socket set', () => {
    const encode = vi.fn(() => encodeMessage(pong));

    broadcast(specFor(new Map(), { encode }));

    expect(encode).not.toHaveBeenCalled();
  });

  it('does nothing when the room socket set is empty', () => {
    const encode = vi.fn(() => encodeMessage(pong));

    broadcast(specFor(new Map([[ROOM_CODE, new Set()]]), { encode }));

    expect(encode).not.toHaveBeenCalled();
  });

  it('skips a closed socket and still sends to an open one', () => {
    const closed = fakeSocket(CLOSED, () => {
      throw new Error('send on a closed socket');
    });
    const open = fakeSocket(OPEN);

    broadcast(specFor(new Map([[ROOM_CODE, new Set([closed.socket, open.socket])]])));

    expect(closed.sent).toHaveLength(0);
    expect(open.sent).toHaveLength(1);
  });

  it('skips a throwing socket without aborting the remaining sends', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const throwing = fakeSocket(OPEN, () => {
      throw new Error('broken socket');
    });
    const first = fakeSocket(OPEN);
    const second = fakeSocket(OPEN);

    broadcast(
      specFor(new Map([[ROOM_CODE, new Set([throwing.socket, first.socket, second.socket])]])),
    );

    expect(first.sent).toHaveLength(1);
    expect(second.sent).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain(`a pong for room ${ROOM_CODE}`);
  });

  it('skips an excluded socket, as a shot does for its sender', () => {
    const sender = fakeSocket(OPEN);
    const observer = fakeSocket(OPEN);

    broadcast(
      specFor(new Map([[ROOM_CODE, new Set([sender.socket, observer.socket])]]), {
        exclude: sender.socket,
      }),
    );

    expect(sender.sent).toHaveLength(0);
    expect(observer.sent).toHaveLength(1);
  });

  it('drops the frame when encoding throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const socket = fakeSocket(OPEN);

    broadcast(
      specFor(new Map([[ROOM_CODE, new Set([socket.socket])]]), {
        encode: () => {
          throw new Error('bad message');
        },
      }),
    );

    expect(socket.sent).toHaveLength(0);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toContain(`a pong for room ${ROOM_CODE}`);
  });

  it('sends a pre-built JSON frame unchanged', () => {
    const frame = JSON.stringify({ type: 'devEvent', event: 'invulnerable', on: true });
    const socket = fakeSocket(OPEN);

    broadcast(specFor(new Map([[ROOM_CODE, new Set([socket.socket])]]), { encode: () => frame }));

    expect(socket.sent).toEqual([frame]);
  });
});
