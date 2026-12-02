import { describe, expect, it } from 'vitest';

import {
  MAX_PLAYERS,
  MAX_STRING_BYTES,
  MESSAGE_TAG,
  PROTOCOL_VERSION,
  decodeMessage,
  encodeMessage,
  type ErrorMessage,
  type JoinMessage,
  type PingMessage,
  type PongMessage,
  type ProtocolMessage,
  type SnapshotMessage,
  type StateMessage,
  type WelcomeMessage,
} from '@emberfall/shared';

const join: JoinMessage = { type: 'join', roomCode: 'K7QP', displayName: 'Ada' };
const welcome: WelcomeMessage = {
  type: 'welcome',
  playerId: 'p1',
  roomCode: 'K7QP',
  roster: [
    { id: 'p1', displayName: 'Ada' },
    { id: 'p2', displayName: 'Bo' },
  ],
};
const state: StateMessage = {
  type: 'state',
  playerId: 'p1',
  x: 12.5,
  y: -3.25,
  aim: 0.75,
  vx: 150,
  vy: 0,
};
const snapshot: SnapshotMessage = {
  type: 'snapshot',
  tick: 42,
  roomCode: 'K7QP',
  players: [{ id: 'p1', name: 'Ada', x: 1.5, y: 2.5, aim: 0.5 }],
};
const ping: PingMessage = { type: 'ping', nonce: 12345 };
const pong: PongMessage = { type: 'pong', nonce: 12345 };
const errorMessage: ErrorMessage = { type: 'error', code: 'room_full', message: 'Room is full' };

const messages: readonly ProtocolMessage[] = [
  join,
  welcome,
  state,
  snapshot,
  ping,
  pong,
  errorMessage,
];

/** Builds a frame by hand so malformed cases do not depend on the encoder. */
function rawFrame(body: readonly number[]): Uint8Array {
  const frame = new Uint8Array(4 + body.length);
  new DataView(frame.buffer).setUint32(0, body.length, true);
  frame.set(body, 4);
  return frame;
}

/** Builds a state frame whose floats bypass the encoder's validation. */
function rawStateFrame(playerId: string, x: number): Uint8Array {
  const id = new TextEncoder().encode(playerId);
  const body = new Uint8Array(2 + 2 + id.byteLength + 20);
  const view = new DataView(body.buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, MESSAGE_TAG.state);
  view.setUint16(2, id.byteLength, true);
  body.set(id, 4);

  let offset = 4 + id.byteLength;
  for (const value of [x, 0, 0, 0, 0]) {
    view.setFloat32(offset, value, true);
    offset += 4;
  }

  return rawFrame([...body]);
}

describe('protocol codec', () => {
  describe('round trip', () => {
    for (const message of messages) {
      it(`round-trips a ${message.type} message`, () => {
        const encoded = encodeMessage(message);
        const result = decodeMessage(encoded);

        expect(result.ok).toBe(true);
        if (!result.ok) {
          return;
        }
        expect(result.message).toEqual(message);
      });
    }

    it('decodes from an ArrayBuffer as well as a Uint8Array', () => {
      const encoded = encodeMessage(snapshot);
      const copy = Uint8Array.from(encoded);
      const result = decodeMessage(copy.buffer);

      expect(result.ok).toBe(true);
      if (!result.ok) {
        return;
      }
      expect(result.message).toEqual(snapshot);
    });

    it('accepts an empty roster and player list', () => {
      const emptyWelcome: WelcomeMessage = {
        type: 'welcome',
        playerId: 'p1',
        roomCode: 'K7QP',
        roster: [],
      };
      const emptySnapshot: SnapshotMessage = {
        type: 'snapshot',
        tick: 0,
        roomCode: 'K7QP',
        players: [],
      };

      expect(decodeMessage(encodeMessage(emptyWelcome))).toEqual({
        ok: true,
        message: emptyWelcome,
      });
      expect(decodeMessage(encodeMessage(emptySnapshot))).toEqual({
        ok: true,
        message: emptySnapshot,
      });
    });

    it('writes a length prefix, then the version and type tag', () => {
      const encoded = encodeMessage(join);

      expect(new DataView(encoded.buffer).getUint32(0, true)).toBe(encoded.byteLength - 4);
      expect(encoded.at(4)).toBe(PROTOCOL_VERSION);
      expect(encoded.at(5)).toBe(MESSAGE_TAG.join);
    });
  });

  describe('malformed frames', () => {
    it('rejects an empty buffer as truncated', () => {
      const result = decodeMessage(new Uint8Array(0));

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('truncated');
    });

    it('rejects a frame shorter than the header', () => {
      const result = decodeMessage(rawFrame([]));

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('truncated');
    });

    it('rejects a frame cut short of its declared length', () => {
      const encoded = encodeMessage(snapshot);
      const result = decodeMessage(encoded.slice(0, encoded.byteLength - 2));

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('truncated');
    });

    it('rejects a string that runs past the end of the frame', () => {
      const frame = rawFrame([PROTOCOL_VERSION, MESSAGE_TAG.join, 5, 0, 0x61]);
      const result = decodeMessage(frame);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('truncated');
    });

    it('rejects trailing bytes past the declared length', () => {
      const encoded = encodeMessage(join);
      const extended = new Uint8Array(encoded.byteLength + 1);
      extended.set(encoded);
      const result = decodeMessage(extended);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('invalid_payload');
    });

    it('rejects a frame larger than the cap without allocating', () => {
      const frame = new Uint8Array(6);
      new DataView(frame.buffer).setUint32(0, 0xffffffff, true);
      frame.set([PROTOCOL_VERSION, MESSAGE_TAG.join], 4);

      expect(() => decodeMessage(frame)).not.toThrow();
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('invalid_payload');
    });

    it('rejects a string longer than the protocol allows', () => {
      const frame = rawFrame([PROTOCOL_VERSION, MESSAGE_TAG.join, 0xe8, 0x03, 0x61]);
      const result = decodeMessage(frame);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('invalid_payload');
      expect(result.error.message).toContain(`${MAX_STRING_BYTES}`);
    });

    it('rejects a player count above the room cap', () => {
      const frame = rawFrame([
        PROTOCOL_VERSION,
        MESSAGE_TAG.welcome,
        2,
        0x70,
        0x31,
        2,
        0x52,
        0x4b,
        MAX_PLAYERS + 1,
      ]);
      const result = decodeMessage(frame);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('invalid_payload');
    });

    it('rejects invalid UTF-8 inside a string', () => {
      const frame = rawFrame([PROTOCOL_VERSION, MESSAGE_TAG.join, 1, 0, 0x52, 1, 0, 0xff]);
      const result = decodeMessage(frame);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('invalid_payload');
    });

    it('never throws, whatever the bytes are', () => {
      const samples: readonly Uint8Array[] = [
        new Uint8Array([0xff, 0xff, 0xff, 0xff, 0x01, 0x01]),
        new Uint8Array([0, 0, 0, 0, 0, 0]),
        new Uint8Array(32).fill(0xaa),
      ];

      for (const sample of samples) {
        expect(() => decodeMessage(sample)).not.toThrow();
        expect(decodeMessage(sample).ok).toBe(false);
      }
    });
  });

  describe('version and type validation', () => {
    it('rejects a version mismatch and reports the received version', () => {
      const encoded = encodeMessage(join);
      const nextVersion = PROTOCOL_VERSION + 1;
      encoded[4] = nextVersion;
      const result = decodeMessage(encoded);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(nextVersion);
    });

    it('rejects an unknown message tag', () => {
      const encoded = encodeMessage(join);
      encoded[5] = 99;
      const result = decodeMessage(encoded);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('unknown_type');
    });
  });

  describe('non-finite wire values', () => {
    it('rejects a state frame carrying a NaN float', () => {
      const result = decodeMessage(rawStateFrame('p1', Number.NaN));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });
  });

  describe('encode validation', () => {
    it('rejects a display name longer than the string cap', () => {
      const oversized: JoinMessage = {
        type: 'join',
        roomCode: 'K7QP',
        displayName: 'x'.repeat(MAX_STRING_BYTES + 1),
      };

      expect(() => encodeMessage(oversized)).toThrow();
    });

    it('rejects a non-finite position', () => {
      const badState: StateMessage = { ...state, x: Number.NaN };

      expect(() => encodeMessage(badState)).toThrow();
    });

    it('rejects a position that overflows float32', () => {
      expect(() => encodeMessage({ ...state, x: 1e39 })).toThrow();
    });

    it('rejects a roster above the room cap', () => {
      const full: WelcomeMessage = {
        type: 'welcome',
        playerId: 'p1',
        roomCode: 'K7QP',
        roster: Array.from({ length: MAX_PLAYERS + 1 }, (_, index) => ({
          id: `p${index}`,
          displayName: `Player ${index}`,
        })),
      };

      expect(() => encodeMessage(full)).toThrow();
    });

    it('rejects a tick or nonce outside the uint32 range', () => {
      expect(() =>
        encodeMessage({ type: 'snapshot', tick: -1, roomCode: 'K7QP', players: [] }),
      ).toThrow();
      expect(() => encodeMessage({ type: 'ping', nonce: 0xffffffff + 1 })).toThrow();
    });
  });
});
