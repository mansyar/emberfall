import { describe, expect, it } from 'vitest';

import {
  MAX_ENEMIES,
  MAX_FRAME_BYTES,
  MAX_PLAYERS,
  MAX_STRING_BYTES,
  MESSAGE_TAG,
  PROTOCOL_VERSION,
  decodeMessage,
  encodeMessage,
  type ErrorMessage,
  type EnemyContactMessage,
  type HitMessage,
  type HitResultMessage,
  type JoinMessage,
  type PingMessage,
  type PongMessage,
  type ProtocolMessage,
  type ShotEventMessage,
  type ShotMessage,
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
  hp: 100,
  downed: false,
};
const snapshot: SnapshotMessage = {
  type: 'snapshot',
  tick: 42,
  roomCode: 'K7QP',
  fireHp: 100,
  fireMaxHp: 100,
  ended: false,
  players: [{ id: 'p1', name: 'Ada', x: 1.5, y: 2.5, aim: 0.5, hp: 90, downed: false, kills: 3 }],
  enemies: [{ id: 7, kind: 1, x: 640, y: 360, hp: 24 }],
};
const shot: ShotMessage = { type: 'shot', playerId: 'p1', seq: 9, x: 1.5, y: 2.5, aim: 0.5 };
const hit: HitMessage = { type: 'hit', playerId: 'p1', enemyId: 7, seq: 10, damage: 8 };
const shotEvent: ShotEventMessage = {
  type: 'shotEvent',
  playerId: 'p1',
  seq: 9,
  x: 1.5,
  y: 2.5,
  aim: 0.5,
};
const hitResult: HitResultMessage = {
  type: 'hitResult',
  seq: 10,
  enemyId: 7,
  accepted: true,
  enemyHp: 16,
  killed: false,
};
const ping: PingMessage = { type: 'ping', nonce: 12345 };
const pong: PongMessage = { type: 'pong', nonce: 12345 };
const enemyContact: EnemyContactMessage = {
  type: 'enemyContact',
  enemyId: 7,
  x: 640,
  y: 360,
  radius: 16,
  damage: 10,
};
const errorMessage: ErrorMessage = { type: 'error', code: 'room_full', message: 'Room is full' };

const messages: readonly ProtocolMessage[] = [
  join,
  welcome,
  state,
  snapshot,
  shot,
  hit,
  shotEvent,
  hitResult,
  enemyContact,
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
function rawStateFrame(
  playerId: string,
  values: { readonly x: number; readonly hp: number; readonly downed: number },
): Uint8Array {
  const id = new TextEncoder().encode(playerId);
  const body = new Uint8Array(2 + 2 + id.byteLength + 24 + 1);
  const view = new DataView(body.buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, MESSAGE_TAG.state);
  view.setUint16(2, id.byteLength, true);
  body.set(id, 4);

  let offset = 4 + id.byteLength;
  for (const value of [values.x, 0, 0, 0, 0, values.hp]) {
    view.setFloat32(offset, value, true);
    offset += 4;
  }
  view.setUint8(offset, values.downed);

  return rawFrame([...body]);
}

/** Builds a snapshot frame that stops right after its counts. */
function rawSnapshotHeaderFrame(enemyCount: number, ended: number): Uint8Array {
  const roomCode = new TextEncoder().encode('K7QP');
  const body = new Uint8Array(2 + 4 + 2 + roomCode.byteLength + 4 + 4 + 1 + 1 + 1);
  const view = new DataView(body.buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, MESSAGE_TAG.snapshot);
  view.setUint32(2, 7, true);
  view.setUint16(6, roomCode.byteLength, true);
  body.set(roomCode, 8);

  let offset = 8 + roomCode.byteLength;
  view.setFloat32(offset, 100, true);
  offset += 4;
  view.setFloat32(offset, 100, true);
  offset += 4;
  view.setUint8(offset, ended);
  offset += 1;
  view.setUint8(offset, 0);
  offset += 1;
  view.setUint8(offset, enemyCount);

  return rawFrame([...body]);
}

/** Builds a hit frame whose payload bypasses the encoder's validation. */
function rawHitFrame(damage: number): Uint8Array {
  const id = new TextEncoder().encode('p1');
  const body = new Uint8Array(2 + 2 + id.byteLength + 2 + 4 + 4);
  const view = new DataView(body.buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, MESSAGE_TAG.hit);
  view.setUint16(2, id.byteLength, true);
  body.set(id, 4);

  let offset = 4 + id.byteLength;
  view.setUint16(offset, 7, true);
  offset += 2;
  view.setUint32(offset, 1, true);
  offset += 4;
  view.setFloat32(offset, damage, true);

  return rawFrame([...body]);
}

/** Builds a hitResult frame with hand-picked boolean bytes. */
function rawHitResultFrame(accepted: number, killed: number): Uint8Array {
  const body = new Uint8Array(2 + 4 + 2 + 1 + 4 + 1);
  const view = new DataView(body.buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, MESSAGE_TAG.hitResult);
  view.setUint32(2, 10, true);
  view.setUint16(6, 7, true);
  view.setUint8(8, accepted);
  view.setFloat32(9, 16, true);
  view.setUint8(13, killed);

  return rawFrame([...body]);
}

/** Builds an enemyContact frame whose floats bypass the encoder's validation. */
function rawEnemyContactFrame(values: {
  readonly x: number;
  readonly radius: number;
  readonly damage: number;
}): Uint8Array {
  const body = new Uint8Array(2 + 2 + 4 * 4);
  const view = new DataView(body.buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, MESSAGE_TAG.enemyContact);
  view.setUint16(2, 7, true);
  view.setFloat32(4, values.x, true);
  view.setFloat32(8, 360, true);
  view.setFloat32(12, values.radius, true);
  view.setFloat32(16, values.damage, true);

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

    it('accepts an empty roster, player list, and enemy list', () => {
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
        fireHp: 100,
        fireMaxHp: 100,
        ended: false,
        players: [],
        enemies: [],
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

    it('keeps a full snapshot under the frame cap', () => {
      const full: SnapshotMessage = {
        ...snapshot,
        players: Array.from({ length: MAX_PLAYERS }, (_, index) => ({
          id: `p${index}`,
          name: `Player ${index}`,
          x: index * 10,
          y: index * 10,
          aim: 0,
          hp: 100,
          downed: false,
          kills: index,
        })),
        enemies: Array.from({ length: MAX_ENEMIES }, (_, index) => ({
          id: index,
          kind: 1,
          x: index * 10,
          y: index * 10,
          hp: 24,
        })),
      };

      const encoded = encodeMessage(full);

      expect(encoded.byteLength).toBeLessThan(MAX_FRAME_BYTES);
      expect(decodeMessage(encoded)).toEqual({ ok: true, message: full });
    });

    it('keeps a worst-case four-player, six-Shade snapshot under the frame cap', () => {
      const longName = 'n'.repeat(MAX_STRING_BYTES);
      const budget: SnapshotMessage = {
        ...snapshot,
        players: Array.from({ length: MAX_PLAYERS }, (_, index) => ({
          id: `p${index}`,
          name: longName,
          x: index * 100,
          y: index * 100,
          aim: index,
          hp: 100,
          downed: false,
          kills: 99,
        })),
        enemies: Array.from({ length: 6 }, (_, index) => ({
          id: index + 1,
          kind: 1,
          x: index * 10,
          y: index * 10,
          hp: 24,
        })),
      };

      const encoded = encodeMessage(budget);

      expect(encoded.byteLength).toBeLessThan(MAX_FRAME_BYTES);
      expect(decodeMessage(encoded)).toEqual({ ok: true, message: budget });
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
        0,
        0x70,
        0x31,
        2,
        0,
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

    it('rejects an enemy count above the cap', () => {
      const result = decodeMessage(rawSnapshotHeaderFrame(MAX_ENEMIES + 1, 0));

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

    it('rejects a version-1 frame with the version error path', () => {
      const frame = rawFrame([1, MESSAGE_TAG.join, 2, 0, 0x52, 0x4b, 1, 0, 0x41]);
      const result = decodeMessage(frame);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(1);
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

  describe('range validation on the wire', () => {
    it('rejects a state frame carrying a NaN float', () => {
      const result = decodeMessage(rawStateFrame('p1', { x: Number.NaN, hp: 100, downed: 0 }));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('rejects a negative HP in a state frame', () => {
      const result = decodeMessage(rawStateFrame('p1', { x: 0, hp: -1, downed: 0 }));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('rejects a downed byte that is not 0 or 1', () => {
      const result = decodeMessage(rawStateFrame('p1', { x: 0, hp: 100, downed: 2 }));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('rejects an ended byte that is not 0 or 1', () => {
      const result = decodeMessage(rawSnapshotHeaderFrame(0, 2));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('rejects a negative damage in a hit frame', () => {
      const result = decodeMessage(rawHitFrame(-8));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('rejects a hitResult accepted byte that is not 0 or 1', () => {
      const result = decodeMessage(rawHitResultFrame(2, 0));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('rejects a hitResult killed byte that is not 0 or 1', () => {
      const result = decodeMessage(rawHitResultFrame(1, 2));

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
      expect(() => encodeMessage({ ...snapshot, tick: -1 })).toThrow();
      expect(() => encodeMessage({ type: 'ping', nonce: 0xffffffff + 1 })).toThrow();
    });

    it('rejects HP outside 0..100', () => {
      expect(() => encodeMessage({ ...state, hp: 101 })).toThrow();
      expect(() => encodeMessage({ ...state, hp: -1 })).toThrow();
      expect(() => encodeMessage({ ...snapshot, fireHp: 101 })).toThrow();
      expect(() => encodeMessage({ ...snapshot, fireMaxHp: -1 })).toThrow();
    });

    it('rejects a negative or non-finite damage', () => {
      expect(() => encodeMessage({ ...hit, damage: -1 })).toThrow();
      expect(() => encodeMessage({ ...hit, damage: Number.NaN })).toThrow();
    });

    it('rejects a kill count outside uint16', () => {
      const [player] = snapshot.players;
      if (player === undefined) {
        throw new Error('The snapshot fixture must carry a player.');
      }

      expect(() =>
        encodeMessage({ ...snapshot, players: [{ ...player, kills: 0x10000 }] }),
      ).toThrow();
    });

    it('rejects an enemy id outside uint16', () => {
      expect(() => encodeMessage({ ...hit, enemyId: 0x10000 })).toThrow();
      expect(() => encodeMessage({ ...hitResult, enemyId: -1 })).toThrow();
    });

    it('rejects an enemy id or kind the wire cannot carry', () => {
      const enemy = { id: 7, kind: 1, x: 0, y: 0, hp: 24 };

      expect(() => encodeMessage({ ...snapshot, enemies: [{ ...enemy, id: 70000 }] })).toThrow(
        /uint16/,
      );
      expect(() => encodeMessage({ ...snapshot, enemies: [{ ...enemy, kind: 300 }] })).toThrow(
        /uint8/,
      );
    });

    it('rejects an enemy list above the cap', () => {
      expect(() =>
        encodeMessage({
          ...snapshot,
          enemies: Array.from({ length: MAX_ENEMIES + 1 }, (_, index) => ({
            id: index,
            kind: 1,
            x: 0,
            y: 0,
            hp: 24,
          })),
        }),
      ).toThrow();
    });

    it('rejects a boolean field that is not a boolean', () => {
      const invalidState = { ...state, downed: 2 } as unknown as StateMessage;

      expect(() => encodeMessage(invalidState)).toThrow();
    });
  });
});

describe('enemy contact frames', () => {
  it('uses tag 12 and an 18-byte payload', () => {
    const encoded = encodeMessage(enemyContact);
    const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);

    expect(encoded.at(5)).toBe(12);
    expect(view.getUint32(0, true)).toBe(2 + 18);
  });

  it('round-trips an enemy id, position, radius, and damage', () => {
    const result = decodeMessage(encodeMessage(enemyContact));

    expect(result).toEqual({ ok: true, message: enemyContact });
  });

  it('rejects a contact frame that stops early', () => {
    const encoded = encodeMessage(enemyContact);
    const result = decodeMessage(encoded.slice(0, encoded.byteLength - 1));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('truncated');
    }
  });

  it('rejects a non-finite contact float', () => {
    const frame = rawEnemyContactFrame({ x: Number.NaN, radius: 16, damage: 10 });
    const result = decodeMessage(frame);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects a negative radius or damage on the wire', () => {
    const radiusFrame = rawEnemyContactFrame({ x: 0, radius: -1, damage: 10 });
    const damageFrame = rawEnemyContactFrame({ x: 0, radius: 16, damage: -1 });

    expect(decodeMessage(radiusFrame).ok).toBe(false);
    expect(decodeMessage(damageFrame).ok).toBe(false);
  });

  it('rejects an invalid contact before encoding', () => {
    expect(() => encodeMessage({ ...enemyContact, enemyId: 0x10000 })).toThrow();
    expect(() => encodeMessage({ ...enemyContact, radius: -1 })).toThrow();
    expect(() => encodeMessage({ ...enemyContact, damage: -1 })).toThrow();
    expect(() => encodeMessage({ ...enemyContact, x: Number.NaN })).toThrow();
  });
});
