import { describe, expect, it } from 'vitest';
import {
  MAX_EMBERS,
  MAX_ENEMIES,
  MAX_FRAME_BYTES,
  MAX_HP,
  MAX_PLAYERS,
  MAX_PROJECTILES,
  MAX_SNAPSHOT_HAZARDS,
  MAX_STRING_BYTES,
  MESSAGE_TAG,
  NIGHT_PHASE,
  PROTOCOL_VERSION,
  decodeMessage,
  encodeMessage,
  type ArenaId,
  type JoinMessage,
  type ProtocolMessage,
  type ReadyMessage,
  type SnapshotHazard,
  type SnapshotMessage,
  type StateMessage,
  type WelcomeMessage,
} from '@emberfall/shared';
import {
  join,
  state,
  snapshot,
  welcome,
  shot,
  hit,
  shotEvent,
  hitResult,
  enemyContact,
  pick,
  ready,
  offer,
  loadout,
  messages,
  RawWriter,
  rawFrame,
  rawSnapshotFrame,
  rawStateFrame,
  rawHitFrame,
  rawHitResultFrame,
  rawOfferFrame,
} from './protocol-fixtures.ts';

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

    it('accepts an empty roster, player list, enemy list, and ember list', () => {
      const emptyWelcome: WelcomeMessage = {
        type: 'welcome',
        playerId: 'p1',
        roomCode: 'K7QP',
        preset: 'blaze',
        arenaId: 'campsite',
        roster: [],
      };
      const emptySnapshot: SnapshotMessage = {
        type: 'snapshot',
        tick: 0,
        serverTimeMs: 0,
        boss: null,
        roomCode: 'K7QP',
        preset: 'blaze',
        arenaId: 'campsite',
        night: 1,
        phase: NIGHT_PHASE.dawn,
        remainingMs: 0,
        lightRadius: 160,
        flareCharge: 0,
        fireHp: 100,
        fireMaxHp: 100,
        ended: false,
        players: [],
        embers: [],
        enemies: [],
        projectiles: [],
        away: [],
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

    it('round-trips a flagged away host on snapshot and welcome rosters', () => {
      const awayHostSnapshot: SnapshotMessage = {
        ...snapshot,
        away: [
          { id: 'p9', displayName: 'Away Ada', away: true, isHost: true },
          { id: 'p10', displayName: 'Bo', away: true },
        ],
      };
      expect(decodeMessage(encodeMessage(awayHostSnapshot))).toEqual({
        ok: true,
        message: awayHostSnapshot,
      });

      const awayHostWelcome: WelcomeMessage = {
        ...welcome,
        roster: [
          { id: 'p1', displayName: 'Ada', isHost: true },
          { id: 'p2', displayName: 'Bo', away: true, isHost: true },
          { id: 'p3', displayName: 'Cy', away: true },
        ],
      };
      expect(decodeMessage(encodeMessage(awayHostWelcome))).toEqual({
        ok: true,
        message: awayHostWelcome,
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
          embers: 3,
          tag: 4,
          bleedoutMs: 0,
          revives: index,
          weaponId: 1,
          shield: 0,
        })),
        embers: Array.from({ length: MAX_EMBERS }, (_, index) => ({
          id: index,
          x: index * 10,
          y: index * 10,
        })),
        enemies: Array.from({ length: MAX_ENEMIES }, (_, index) => ({
          id: index,
          kind: 1,
          x: index * 10,
          y: index * 10,
          hp: 24,
          maxHp: 24,
          burning: false,
          slowed: false,
        })),
        projectiles: Array.from({ length: MAX_PROJECTILES }, (_, index) => ({
          id: index,
          x: index * 10,
          y: index * 10,
          radius: 4,
        })),
      };

      const encoded = encodeMessage(full);

      expect(encoded.byteLength).toBeLessThan(MAX_FRAME_BYTES);
      expect(decodeMessage(encoded)).toEqual({ ok: true, message: full });
    });

    it('keeps a worst-case four-player, forty-enemy snapshot under the frame cap', () => {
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
          embers: 3,
          tag: 4,
          bleedoutMs: 20000,
          revives: 255,
          weaponId: 1,
          shield: MAX_HP,
        })),
        embers: [],
        enemies: Array.from({ length: MAX_ENEMIES }, (_, index) => ({
          id: index + 1,
          kind: 5,
          x: index * 10,
          y: index * 10,
          hp: 24,
          maxHp: 24,
          burning: false,
          slowed: false,
        })),
        projectiles: [],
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

    it('keeps all tags 1 through 24 encoding under the current protocol version', () => {
      const legacy: readonly ProtocolMessage[] = [
        ...messages.filter(
          (message) =>
            message.type !== 'stoke' &&
            message.type !== 'flareFired' &&
            message.type !== 'chainArc' &&
            message.type !== 'bellPulse',
        ),
        { type: 'restart' },
        { type: 'leave' },
        { type: 'runRestarted' },
      ];

      expect(legacy).toHaveLength(24);
      for (const message of legacy) {
        expect(encodeMessage(message).at(4)).toBe(PROTOCOL_VERSION);
      }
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
      const result = decodeMessage(rawSnapshotFrame({ enemyCount: MAX_ENEMIES + 1 }));

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('invalid_payload');
    });

    it('rejects an ember or projectile count above the cap', () => {
      const embers = decodeMessage(rawSnapshotFrame({ emberCount: MAX_EMBERS + 1 }));
      const projectiles = decodeMessage(rawSnapshotFrame({ projectileCount: MAX_PROJECTILES + 1 }));

      expect(embers.ok).toBe(false);
      expect(projectiles.ok).toBe(false);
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
    it('rejects a v3 server talking to a v2 peer with version_mismatch', () => {
      const encoded = encodeMessage(join);
      encoded[4] = 2;
      const result = decodeMessage(encoded);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(2);
    });

    it('rejects a v7 frame with version_mismatch', () => {
      // Protocol v8 added the one-byte weapon id; old peers must be refused.
      const encoded = encodeMessage(shot);
      encoded[4] = 7;
      const result = decodeMessage(encoded);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(7);
    });

    it('rejects a v8 frame with version_mismatch', () => {
      // Protocol v9 added burning status flags and the chainArc message.
      const encoded = encodeMessage(shot);
      encoded[4] = 8;
      const result = decodeMessage(encoded);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(8);
    });

    it('rejects a v9 frame with version_mismatch', () => {
      // Protocol v10 added slowed, bellPulse, shield sync, and four-card offers.
      const encoded = encodeMessage(shot);
      encoded[4] = 9;
      const result = decodeMessage(encoded);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(9);
    });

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

    it('rejects a v5-tagged frame with version_mismatch', () => {
      const encoded = encodeMessage(join);
      encoded[4] = 5;
      const result = decodeMessage(encoded);

      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(5);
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
      const result = decodeMessage(rawSnapshotFrame({ ended: 2 }));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('rejects a night outside 1..10 on the wire', () => {
      for (const night of [0, 11]) {
        const result = decodeMessage(rawSnapshotFrame({ night }));

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe('invalid_payload');
        }
      }
    });

    it('rejects a phase outside 0..3 on the wire', () => {
      const result = decodeMessage(rawSnapshotFrame({ phase: 4 }));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('rejects non-finite or negative light radius on the wire', () => {
      for (const lightRadius of [Number.NaN, -1]) {
        const result = decodeMessage(rawSnapshotFrame({ lightRadius }));

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe('invalid_payload');
        }
      }
    });

    it('rejects a NaN enemy hp on the wire', () => {
      const result = decodeMessage(rawSnapshotFrame({ enemyCount: 1, enemyHp: Number.NaN }));

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    });

    it('accepts enemy hp above the player cap on the wire', () => {
      const result = decodeMessage(
        rawSnapshotFrame({ enemyCount: 1, enemyHp: 600, enemyMaxHp: 600 }),
      );

      expect(result.ok).toBe(true);
      if (result.ok && result.message.type === 'snapshot') {
        expect(result.message.enemies[0]?.hp).toBe(600);
      }
    });

    it('rejects carried embers above three or an unknown tag', () => {
      const embers = decodeMessage(rawSnapshotFrame({ carriedEmbers: 4 }));
      const tag = decodeMessage(rawSnapshotFrame({ tag: 5 }));

      expect(embers.ok).toBe(false);
      expect(tag.ok).toBe(false);
    });

    it('rejects an offer with no cards or more than four', () => {
      for (const cardCount of [0, 5]) {
        const result = decodeMessage(rawOfferFrame(cardCount));

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe('invalid_payload');
        }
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

    it('bounds every weapon id to one nonzero byte', () => {
      for (const weaponId of [-1, 0, 1.5, 256]) {
        expect(() => encodeMessage({ ...shot, weaponId })).toThrow();
        expect(() => encodeMessage({ ...shotEvent, weaponId })).toThrow();
        expect(() => encodeMessage({ ...loadout, weaponId })).toThrow();
        expect(() =>
          encodeMessage({
            ...snapshot,
            players: snapshot.players.map((player) => ({ ...player, weaponId })),
          }),
        ).toThrow();
      }
      expect(() => encodeMessage({ ...shot, weaponId: 255 })).not.toThrow();
    });

    it('accepts HP up to 200 and rejects beyond it', () => {
      expect(() => encodeMessage({ ...state, hp: 200 })).not.toThrow();
      expect(() => encodeMessage({ ...state, hp: 201 })).toThrow();
      expect(() => encodeMessage({ ...state, hp: -1 })).toThrow();
      expect(() => encodeMessage({ ...snapshot, fireHp: 201 })).toThrow();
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
      const enemy = {
        id: 7,
        kind: 1,
        x: 0,
        y: 0,
        hp: 24,
        maxHp: 24,
        burning: false,
        slowed: false,
      };

      expect(() => encodeMessage({ ...snapshot, enemies: [{ ...enemy, id: 70000 }] })).toThrow(
        /uint16/,
      );
      expect(() => encodeMessage({ ...snapshot, enemies: [{ ...enemy, kind: 300 }] })).toThrow(
        /uint8/,
      );
    });

    it('rejects a scaled enemy maxHp outside the wire range', () => {
      const enemy = {
        id: 7,
        kind: 1,
        x: 0,
        y: 0,
        hp: 24,
        maxHp: 24,
        burning: false,
        slowed: false,
      };

      expect(() => encodeMessage({ ...snapshot, enemies: [{ ...enemy, maxHp: 0 }] })).toThrow(
        /positive/,
      );
      expect(() => encodeMessage({ ...snapshot, enemies: [{ ...enemy, maxHp: 10_001 }] })).toThrow(
        /10000/,
      );
    });

    it('carries enemy hp above the player cap', () => {
      const enemy = {
        id: 7,
        kind: 5,
        x: 0,
        y: 0,
        hp: 600,
        maxHp: 600,
        burning: false,
        slowed: false,
      };
      const scaled = { ...snapshot, enemies: [enemy] };
      const decoded = decodeMessage(encodeMessage(scaled));
      expect(decoded).toEqual({ ok: true, message: scaled });

      const hitResult = {
        type: 'hitResult' as const,
        seq: 1,
        enemyId: 7,
        accepted: true,
        enemyHp: 600,
        killed: false,
      };
      expect(decodeMessage(encodeMessage(hitResult))).toEqual({ ok: true, message: hitResult });
    });

    it('rejects enemy hp beyond the enemy cap', () => {
      const enemy = {
        id: 7,
        kind: 5,
        x: 0,
        y: 0,
        hp: 600,
        maxHp: 600,
        burning: false,
        slowed: false,
      };

      expect(() => encodeMessage({ ...snapshot, enemies: [{ ...enemy, hp: 10_001 }] })).toThrow(
        /10000/,
      );
      expect(() =>
        encodeMessage({
          type: 'hitResult',
          seq: 1,
          enemyId: 7,
          accepted: true,
          enemyHp: 10_001,
          killed: false,
        }),
      ).toThrow(/10000/);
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
            maxHp: 24,
            burning: false,
            slowed: false,
          })),
        }),
      ).toThrow();
    });

    it('rejects an ember or projectile list above the cap', () => {
      expect(() =>
        encodeMessage({
          ...snapshot,
          embers: Array.from({ length: MAX_EMBERS + 1 }, (_, index) => ({
            id: index,
            x: 0,
            y: 0,
          })),
        }),
      ).toThrow();
      expect(() =>
        encodeMessage({
          ...snapshot,
          projectiles: Array.from({ length: MAX_PROJECTILES + 1 }, (_, index) => ({
            id: index,
            x: 0,
            y: 0,
            radius: 4,
          })),
        }),
      ).toThrow();
    });

    it('rejects a night, phase, carried ember count, or tag outside its range', () => {
      const [player] = snapshot.players;
      if (player === undefined) {
        throw new Error('The snapshot fixture must carry a player.');
      }

      expect(() => encodeMessage({ ...snapshot, night: 0 })).toThrow();
      expect(() => encodeMessage({ ...snapshot, night: 11 })).toThrow();
      expect(() => encodeMessage({ ...snapshot, phase: 4 })).toThrow();
      expect(() => encodeMessage({ ...snapshot, players: [{ ...player, embers: 4 }] })).toThrow();
      expect(() => encodeMessage({ ...snapshot, players: [{ ...player, tag: 5 }] })).toThrow();
    });

    it('rejects a non-positive or non-finite light radius', () => {
      expect(() => encodeMessage({ ...snapshot, lightRadius: 0 })).toThrow();
      expect(() => encodeMessage({ ...snapshot, lightRadius: -1 })).toThrow();
      expect(() => encodeMessage({ ...snapshot, lightRadius: Number.NaN })).toThrow();
    });

    it('rejects card stacks above 255 and empty card ids', () => {
      expect(() =>
        encodeMessage({
          type: 'loadout',
          playerId: 'p1',
          weaponId: 1,
          cards: [{ cardId: 'sharpened_embers', stacks: 256 }],
        }),
      ).toThrow();
      expect(() => encodeMessage({ ...pick, cardId: '' })).toThrow();
      expect(() =>
        encodeMessage({
          type: 'loadout',
          playerId: 'p1',
          weaponId: 1,
          cards: [{ cardId: '', stacks: 1 }],
        }),
      ).toThrow();
    });

    it('rejects an offer outside one to four cards or a catch-up above three', () => {
      expect(() => encodeMessage({ ...offer, cards: [] })).toThrow();
      expect(() =>
        encodeMessage({
          ...offer,
          cards: [
            ...offer.cards,
            { cardId: 'quick_hands', tag: 1, stacks: 0 },
            { cardId: 'night_eyes', tag: 4, stacks: 0 },
          ],
        }),
      ).toThrow();
      expect(() => encodeMessage({ ...offer, catchUp: 4 })).toThrow();
      expect(() => encodeMessage({ ...offer, expiresInMs: -1 })).toThrow();
    });

    it('rejects a boolean field that is not a boolean', () => {
      const invalidState = { ...state, downed: 2 } as unknown as StateMessage;
      const invalidReady = { ...ready, ready: 2 } as unknown as ReadyMessage;

      expect(() => encodeMessage(invalidState)).toThrow();
      expect(() => encodeMessage(invalidReady)).toThrow();
    });
  });

  describe('v16 arena and hazard bytes', () => {
    const hazards: SnapshotHazard[] = [
      {
        kind: 'debris',
        xPx: 864,
        yPx: 380,
        radiusPx: 24,
        phase: 'telegraph',
        phaseRemainingMs: 1500,
      },
      { kind: 'thinIce', xPx: 200, yPx: 200, radiusPx: 32, phase: 'crack', phaseRemainingMs: 900 },
      { kind: 'thinIce', xPx: 300, yPx: 250, radiusPx: 32, phase: 'open', phaseRemainingMs: 3000 },
    ];

    it('round-trips every locked arena on snapshot and welcome', () => {
      for (const arenaId of ['campsite', 'chapel', 'pond'] as const) {
        const snap: SnapshotMessage = { ...snapshot, arenaId, hazards };
        expect(decodeMessage(encodeMessage(snap))).toEqual({ ok: true, message: snap });
        const wel: WelcomeMessage = { ...welcome, arenaId };
        expect(decodeMessage(encodeMessage(wel))).toEqual({ ok: true, message: wel });
      }
    });

    it('defaults an absent locked arena to the campsite', () => {
      const snap: SnapshotMessage = { ...snapshot, arenaId: undefined };
      const decoded = decodeMessage(encodeMessage(snap));
      expect(decoded.ok).toBe(true);
      if (decoded.ok && decoded.message.type === 'snapshot') {
        expect(decoded.message.arenaId).toBe('campsite');
      }
    });

    it('rejects an unknown locked arena on encode', () => {
      const bad = 'volcano' as ArenaId;
      expect(() => encodeMessage({ ...snapshot, arenaId: bad, hazards })).toThrow(
        /arena must be campsite, chapel, or pond/,
      );
      expect(() => encodeMessage({ ...welcome, arenaId: bad })).toThrow(
        /arena must be campsite, chapel, or pond/,
      );
    });

    it('encodes an unknown join arena as absent, decoding as undefined', () => {
      const decoded = decodeMessage(encodeMessage({ ...join, arenaId: 'volcano' as ArenaId }));
      expect(decoded.ok).toBe(true);
      if (decoded.ok && decoded.message.type === 'join') {
        expect(decoded.message.arenaId).toBeUndefined();
      }
    });

    it('round-trips a hazard sentinel contact with its slow', () => {
      const contact = { ...enemyContact, enemyId: 0, slowMs: 2000 };
      expect(decodeMessage(encodeMessage(contact))).toEqual({ ok: true, message: contact });
      expect(() => encodeMessage({ ...contact, slowMs: -1 })).toThrow(/uint32/);
    });

    it('rejects hazard kinds, phases, radii, positions, and timings it cannot encode', () => {
      const [first] = hazards;
      if (first === undefined) {
        throw new Error('hazard fixture must carry a hazard');
      }
      const withHazard = (hazard: SnapshotHazard): SnapshotMessage => ({
        ...snapshot,
        arenaId: 'chapel',
        hazards: [hazard],
      });
      expect(() =>
        encodeMessage(withHazard({ ...first, kind: 'hail' as SnapshotHazard['kind'] })),
      ).toThrow(/hazard kind must be debris or thinIce/);
      expect(() =>
        encodeMessage(withHazard({ ...first, phase: 'falling' as SnapshotHazard['phase'] })),
      ).toThrow(/hazard phase must be telegraph, crack, or open/);
      expect(() => encodeMessage(withHazard({ ...first, radiusPx: 0 }))).toThrow(
        /hazard radius must be positive/,
      );
      expect(() => encodeMessage(withHazard({ ...first, xPx: Number.NaN }))).toThrow(
        /hazard x must be a finite float32/,
      );
      expect(() => encodeMessage(withHazard({ ...first, phaseRemainingMs: -1 }))).toThrow(/uint32/);
    });

    it('rejects a hazard list above the snapshot cap on encode', () => {
      const overCap: SnapshotMessage = {
        ...snapshot,
        arenaId: 'chapel',
        hazards: [...hazards, hazards[0] as SnapshotHazard],
      };
      expect(overCap.hazards).toHaveLength(MAX_SNAPSHOT_HAZARDS + 1);
      expect(() => encodeMessage(overCap)).toThrow(/Hazard count/);
    });

    it('decodes locked arena bytes 0-3 and rejects any other byte', () => {
      const expected = { 0: 'campsite', 1: 'campsite', 2: 'chapel', 3: 'pond' } as const;
      for (const [byte, arenaId] of Object.entries(expected)) {
        const decoded = decodeMessage(rawSnapshotFrame({ arenaByte: Number(byte) }));
        expect(decoded.ok).toBe(true);
        if (decoded.ok && decoded.message.type === 'snapshot') {
          expect(decoded.message.arenaId).toBe(arenaId);
        }
      }
      const invalid = decodeMessage(rawSnapshotFrame({ arenaByte: 9 }));
      expect(invalid.ok).toBe(false);
      if (!invalid.ok) {
        expect(invalid.error.code).toBe('invalid_payload');
      }

      // The welcome arena byte is the frame's last byte; mutate it directly.
      const encodedWelcome = encodeMessage(welcome);
      encodedWelcome[encodedWelcome.length - 1] = 9;
      expect(decodeMessage(encodedWelcome).ok).toBe(false);
    });

    it('reads an unknown join arena byte as absent, never a decode error', () => {
      const rawJoin = (arenaByte: number): Uint8Array => {
        const writer = new RawWriter();
        writer.u8(PROTOCOL_VERSION);
        writer.u8(MESSAGE_TAG.join);
        writer.string('');
        writer.string('Ada');
        writer.string('');
        writer.u8(0);
        writer.u8(arenaByte);
        writer.string(''); // v17 identity token
        return writer.frame();
      };
      for (const arenaByte of [0, 9]) {
        const decoded = decodeMessage(rawJoin(arenaByte));
        expect(decoded.ok).toBe(true);
        if (decoded.ok && decoded.message.type === 'join') {
          expect(decoded.message.arenaId).toBeUndefined();
        }
      }
      const chapel = decodeMessage(rawJoin(2));
      expect(chapel.ok).toBe(true);
      if (chapel.ok && chapel.message.type === 'join') {
        expect(chapel.message.arenaId).toBe('chapel');
      }
    });

    it('decodes raw hazard entries and rejects bad counts, kinds, and phases', () => {
      const decoded = decodeMessage(
        rawSnapshotFrame({
          arenaByte: 2,
          hazards: [
            { kind: 1, phase: 1 },
            { kind: 2, phase: 2 },
            { kind: 2, phase: 3 },
          ],
        }),
      );
      expect(decoded.ok).toBe(true);
      if (decoded.ok && decoded.message.type === 'snapshot') {
        expect(decoded.message.arenaId).toBe('chapel');
        expect(decoded.message.hazards).toEqual([
          {
            kind: 'debris',
            xPx: 100,
            yPx: 200,
            radiusPx: 24,
            phase: 'telegraph',
            phaseRemainingMs: 1500,
          },
          {
            kind: 'thinIce',
            xPx: 100,
            yPx: 200,
            radiusPx: 24,
            phase: 'crack',
            phaseRemainingMs: 1500,
          },
          {
            kind: 'thinIce',
            xPx: 100,
            yPx: 200,
            radiusPx: 24,
            phase: 'open',
            phaseRemainingMs: 1500,
          },
        ]);
      }

      const overCap = decodeMessage(
        rawSnapshotFrame({ hazardCountByte: MAX_SNAPSHOT_HAZARDS + 1 }),
      );
      expect(overCap.ok).toBe(false);
      if (!overCap.ok) {
        expect(overCap.error.code).toBe('invalid_payload');
      }

      for (const hazards of [
        [{ kind: 0, phase: 1 }],
        [{ kind: 9, phase: 1 }],
        [{ kind: 1, phase: 0 }],
        [{ kind: 2, phase: 9 }],
      ]) {
        const result = decodeMessage(rawSnapshotFrame({ hazards }));
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe('invalid_payload');
        }
      }
    });

    it('rejects hazard entries cut short of the frame end', () => {
      const missingEntry = decodeMessage(rawSnapshotFrame({ hazardCountByte: 1 }));
      expect(missingEntry.ok).toBe(false);
      if (!missingEntry.ok) {
        expect(missingEntry.error.code).toBe('truncated');
      }

      const encoded = encodeMessage({ ...snapshot, arenaId: 'pond', hazards });
      const cut = decodeMessage(encoded.slice(0, encoded.byteLength - 2));
      expect(cut.ok).toBe(false);
      if (!cut.ok) {
        expect(cut.error.code).toBe('truncated');
      }
    });
  });
});
