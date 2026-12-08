import { describe, expect, it } from 'vitest';

import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  ENEMY_STATUS_FLAG,
  MAX_BOSS_HP,
  MAX_CHAIN_ARC_POINTS,
  MAX_EMBERS,
  MAX_ENEMIES,
  MAX_FRAME_BYTES,
  MAX_HP,
  MAX_PLAYERS,
  MAX_PROJECTILES,
  MAX_STRING_BYTES,
  MESSAGE_TAG,
  NIGHT_PHASE,
  PROTOCOL_VERSION,
  decodeMessage,
  encodeMessage,
  type BellPulseMessage,
  type BossAttackMessage,
  type ChainArcMessage,
  type ErrorMessage,
  type EnemyContactMessage,
  type FlareFiredMessage,
  type HelpPingEventMessage,
  type HelpPingMessage,
  type HitMessage,
  type HitResultMessage,
  type JoinMessage,
  type LoadoutMessage,
  type OfferMessage,
  type PickMessage,
  type PingMessage,
  type PongMessage,
  type ProtocolMessage,
  type ReadyMessage,
  type ReviveBurstMessage,
  type RevivedMessage,
  type ReviveMessage,
  type ShotEventMessage,
  type ShotMessage,
  type SnapshotBoss,
  type SnapshotMessage,
  type StokeMessage,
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
  shield: 0,
};
const snapshot: SnapshotMessage = {
  type: 'snapshot',
  tick: 42,
  serverTimeMs: 1000,
  roomCode: 'K7QP',
  night: 3,
  phase: NIGHT_PHASE.night,
  remainingMs: 32000,
  lightRadius: 150,
  flareCharge: 0,
  fireHp: 100,
  fireMaxHp: 100,
  ended: false,
  players: [
    {
      id: 'p1',
      name: 'Ada',
      x: 1.5,
      y: 2.5,
      aim: 0.5,
      hp: 90,
      downed: false,
      kills: 3,
      embers: 2,
      tag: 1,
      bleedoutMs: 12000,
      revives: 1,
      weaponId: 3,
      shield: 0,
    },
  ],
  embers: [{ id: 4, x: 700, y: 300 }],
  enemies: [{ id: 7, kind: 1, x: 640, y: 360, hp: 24, maxHp: 24, burning: false, slowed: false }],
  projectiles: [{ id: 11, x: 500, y: 400, radius: 4 }],
  boss: null,
};
const shot: ShotMessage = {
  type: 'shot',
  playerId: 'p1',
  seq: 9,
  x: 1.5,
  y: 2.5,
  aim: 0.5,
  weaponId: 2,
};
const hit: HitMessage = { type: 'hit', playerId: 'p1', enemyId: 7, seq: 10, damage: 8 };
const shotEvent: ShotEventMessage = {
  type: 'shotEvent',
  playerId: 'p1',
  seq: 9,
  x: 1.5,
  y: 2.5,
  aim: 0.5,
  weaponId: 3,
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
const pick: PickMessage = { type: 'pick', playerId: 'p1', cardId: 'sharpened_embers' };
const ready: ReadyMessage = { type: 'ready', playerId: 'p1', ready: true };
const revive: ReviveMessage = { type: 'revive', targetId: 'p2' };
const helpPing: HelpPingMessage = { type: 'helpPing' };
const revived: RevivedMessage = {
  type: 'revived',
  byId: 'p1',
  byName: 'Ada',
  hp: 50,
  shield: 20,
};
const reviveBurst: ReviveBurstMessage = {
  type: 'reviveBurst',
  byId: 'p1',
  targetId: 'p2',
  shield: 20,
};
const helpPingEvent: HelpPingEventMessage = {
  type: 'helpPingEvent',
  playerId: 'p2',
  x: 640,
  y: 360,
};
const offer: OfferMessage = {
  type: 'offer',
  cards: [
    { cardId: 'sharpened_embers', tag: 1, stacks: 2 },
    { cardId: 'quick_step', tag: 4, stacks: 0 },
    { cardId: 'thicker_cloak', tag: 3, stacks: 3 },
    { cardId: 'dawn_bell', tag: 2, stacks: 1 },
  ],
  catchUp: 1,
  expiresInMs: 20000,
};
const loadout: LoadoutMessage = {
  type: 'loadout',
  playerId: 'p1',
  weaponId: 2,
  cards: [
    { cardId: 'sharpened_embers', stacks: 2 },
    { cardId: 'wider_hearth', stacks: 1 },
  ],
};
const errorMessage: ErrorMessage = { type: 'error', code: 'room_full', message: 'Room is full' };
const stokeStart: StokeMessage = { type: 'stoke', phase: 'start', charge: 0 };
const stokeStop: StokeMessage = { type: 'stoke', phase: 'stop', charge: 67 };
const flareFired: FlareFiredMessage = {
  type: 'flareFired',
  charge: 67,
  tier: 2,
  cleared: 9,
  emberHeal: 45,
};
const chainArc: ChainArcMessage = {
  type: 'chainArc',
  playerId: 'p1',
  seq: 31,
  points: [
    { x: 100, y: 200 },
    { x: 260, y: 180 },
    { x: 420, y: 160 },
  ],
};
const bellPulse: BellPulseMessage = {
  type: 'bellPulse',
  playerId: 'p1',
  seq: 32,
  x: 640,
  y: 360,
  radius: 180,
  healAmount: 45,
};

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
  pick,
  ready,
  revive,
  helpPing,
  revived,
  reviveBurst,
  helpPingEvent,
  offer,
  loadout,
  ping,
  pong,
  errorMessage,
  stokeStart,
  stokeStop,
  flareFired,
  chainArc,
  bellPulse,
];

/** Builds a frame by hand so malformed cases do not depend on the encoder. */
function rawFrame(body: readonly number[]): Uint8Array {
  const frame = new Uint8Array(4 + body.length);
  new DataView(frame.buffer).setUint32(0, body.length, true);
  frame.set(body, 4);
  return frame;
}

/** Minimal little-endian writer for hand-built frames. */
class RawWriter {
  private readonly bytes: number[] = [];

  u8(value: number): void {
    this.bytes.push(value & 0xff);
  }

  u16(value: number): void {
    this.u8(value);
    this.u8(value >>> 8);
  }

  u32(value: number): void {
    this.u16(value);
    this.u16(value >>> 16);
  }

  f32(value: number): void {
    const buffer = new Uint8Array(4);
    new DataView(buffer.buffer).setFloat32(0, value, true);
    for (const byte of buffer) {
      this.bytes.push(byte);
    }
  }

  string(value: string): void {
    const encoded = new TextEncoder().encode(value);
    this.u16(encoded.byteLength);
    for (const byte of encoded) {
      this.bytes.push(byte);
    }
  }

  frame(): Uint8Array {
    return rawFrame(this.bytes);
  }
}

interface RawSnapshotOptions {
  readonly night?: number;
  readonly phase?: number;
  readonly remainingMs?: number;
  readonly lightRadius?: number;
  readonly flareCharge?: number;
  readonly ended?: number;
  readonly carriedEmbers?: number;
  readonly tag?: number;
  readonly bleedoutMs?: number;
  readonly revives?: number;
  readonly weaponId?: number;
  readonly shield?: number;
  readonly emberCount?: number;
  readonly enemyCount?: number;
  readonly enemyHp?: number;
  readonly enemyMaxHp?: number;
  readonly enemyStatusFlags?: number;
  readonly projectileCount?: number;
  readonly serverTimeMs?: number;
  readonly withBoss?: boolean;
  readonly bossId?: number;
  readonly bossX?: number;
  readonly bossY?: number;
  readonly bossHp?: number;
  readonly bossMaxHp?: number;
  readonly bossPhase?: number;
  readonly bossState?: number;
  readonly bossShieldUp?: number;
  readonly bossStatusFlags?: number;
  readonly bossAttackKind?: number;
}

/** Builds a one-player snapshot frame whose ranges bypass the encoder. */
function rawSnapshotFrame(options: RawSnapshotOptions = {}): Uint8Array {
  const writer = new RawWriter();
  writer.u8(PROTOCOL_VERSION);
  writer.u8(MESSAGE_TAG.snapshot);
  writer.u32(7);
  writer.u32(options.serverTimeMs ?? 1000);
  writer.string('K7QP');
  writer.u16(options.night ?? 1);
  writer.u8(options.phase ?? 0);
  writer.u32(options.remainingMs ?? 1000);
  writer.f32(100);
  writer.f32(100);
  writer.f32(options.lightRadius ?? 160);
  writer.u8(options.flareCharge ?? 0);
  writer.u8(options.ended ?? 0);
  writer.u8(1);
  writer.string('p1');
  writer.f32(0);
  writer.f32(0);
  writer.f32(0);
  writer.f32(100);
  writer.u8(0);
  writer.u16(0);
  writer.u8(options.carriedEmbers ?? 0);
  writer.u8(options.tag ?? 0);
  writer.u16(options.bleedoutMs ?? 12000);
  writer.u8(options.revives ?? 0);
  writer.string('Ada');
  writer.u8(options.weaponId ?? 1);
  writer.u8(options.shield ?? 0);

  const emberCount = options.emberCount ?? 0;
  writer.u8(emberCount);
  for (let index = 0; index < emberCount; index += 1) {
    writer.u16(index);
    writer.f32(0);
    writer.f32(0);
  }

  const enemyCount = options.enemyCount ?? 0;
  writer.u8(enemyCount);
  for (let index = 0; index < enemyCount; index += 1) {
    writer.u16(index);
    writer.u8(1);
    writer.f32(0);
    writer.f32(0);
    writer.f32(options.enemyHp ?? 24);
    writer.f32(options.enemyMaxHp ?? 24);
    writer.u8(options.enemyStatusFlags ?? 0);
  }

  const projectileCount = options.projectileCount ?? 0;
  writer.u8(projectileCount);
  for (let index = 0; index < projectileCount; index += 1) {
    writer.u16(index);
    writer.f32(0);
    writer.f32(0);
    writer.f32(4);
  }

  writer.u8(options.withBoss ? 1 : 0);
  if (options.withBoss) {
    // Values beyond u16 are written as u32 so the decoder sees a malformed field.
    const bossId = options.bossId ?? 1;
    if (bossId > 0xffff) {
      writer.u32(bossId);
    } else {
      writer.u16(bossId);
    }
    writer.u8(6);
    writer.f32(options.bossX ?? 640);
    writer.f32(options.bossY ?? 360);
    writer.f32(options.bossHp ?? 1600);
    writer.f32(options.bossMaxHp ?? 1600);
    writer.u8(options.bossPhase ?? 1);
    writer.u8(options.bossState ?? 0);
    writer.u8(options.bossShieldUp ?? 1);
    writer.u8(options.bossStatusFlags ?? 0);
    writer.u32(0);
    writer.u32(0);
    writer.u32(0);
    writer.u8(options.bossAttackKind ?? 0);
    writer.u32(0);
  }

  return writer.frame();
}

/** Builds a state frame whose floats bypass the encoder's validation. */
function rawStateFrame(
  playerId: string,
  values: {
    readonly x: number;
    readonly hp: number;
    readonly downed: number;
    readonly shield?: number;
  },
): Uint8Array {
  const id = new TextEncoder().encode(playerId);
  const body = new Uint8Array(2 + 2 + id.byteLength + 24 + 1 + 1);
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
  view.setUint8(offset + 1, values.shield ?? 0);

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

/** Builds an offer frame with hand-picked card count and payload fields. */
function rawOfferFrame(cardCount: number, stacks = 0): Uint8Array {
  const writer = new RawWriter();
  writer.u8(PROTOCOL_VERSION);
  writer.u8(MESSAGE_TAG.offer);
  writer.u8(cardCount);
  for (let index = 0; index < cardCount; index += 1) {
    writer.string('sharpened_embers');
    writer.u8(1);
    writer.u8(stacks);
  }
  writer.u8(0);
  writer.u32(20000);
  return writer.frame();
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

    it('accepts an empty roster, player list, enemy list, and ember list', () => {
      const emptyWelcome: WelcomeMessage = {
        type: 'welcome',
        playerId: 'p1',
        roomCode: 'K7QP',
        roster: [],
      };
      const emptySnapshot: SnapshotMessage = {
        type: 'snapshot',
        tick: 0,
        serverTimeMs: 0,
        boss: null,
        roomCode: 'K7QP',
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
});

describe('night loop message tags', () => {
  it('uses tags 13 through 16 for pick, ready, offer, and loadout', () => {
    expect(encodeMessage(pick).at(5)).toBe(13);
    expect(encodeMessage(ready).at(5)).toBe(14);
    expect(encodeMessage(offer).at(5)).toBe(15);
    expect(encodeMessage(loadout).at(5)).toBe(16);
  });

  it('round-trips an offer with catch-up picks and expiry', () => {
    const result = decodeMessage(encodeMessage(offer));

    expect(result).toEqual({ ok: true, message: offer });
  });

  it('round-trips a private loadout', () => {
    const result = decodeMessage(encodeMessage(loadout));

    expect(result).toEqual({ ok: true, message: loadout });
  });

  it('round-trips a ten-card loadout with its weapon id', () => {
    const tenCards: LoadoutMessage = {
      type: 'loadout',
      playerId: 'p1',
      weaponId: 2,
      cards: Array.from({ length: 10 }, (_, index) => ({ cardId: `card_${index}`, stacks: 1 })),
    };

    expect(decodeMessage(encodeMessage(tenCards))).toEqual({ ok: true, message: tenCards });
  });

  it('rejects a loadout with more than 32 cards', () => {
    const tooMany: LoadoutMessage = {
      type: 'loadout',
      playerId: 'p1',
      weaponId: 1,
      cards: Array.from({ length: 33 }, (_, index) => ({ cardId: `card_${index}`, stacks: 1 })),
    };

    expect(() => encodeMessage(tooMany)).toThrow(/at most 32 cards/);
  });

  it('round-trips a ready toggle', () => {
    expect(decodeMessage(encodeMessage({ ...ready, ready: false }))).toEqual({
      ok: true,
      message: { ...ready, ready: false },
    });
  });

  it('rejects an empty card id on the wire', () => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.pick);
    writer.string('p1');
    writer.string('');

    const result = decodeMessage(writer.frame());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects an offer tag outside 0..4 on the wire', () => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.offer);
    writer.u8(1);
    writer.string('sharpened_embers');
    writer.u8(5);
    writer.u8(0);
    writer.u8(0);
    writer.u32(20000);

    const result = decodeMessage(writer.frame());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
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

describe('v4 revive and help ping messages', () => {
  it('keeps the v4 tags under protocol version 10', () => {
    expect(PROTOCOL_VERSION).toBe(10);
  });

  it('uses tags 17 through 21 for the revive intents and events', () => {
    expect(encodeMessage(revive).at(5)).toBe(17);
    expect(encodeMessage(helpPing).at(5)).toBe(18);
    expect(encodeMessage(revived).at(5)).toBe(19);
    expect(encodeMessage(reviveBurst).at(5)).toBe(20);
    expect(encodeMessage(helpPingEvent).at(5)).toBe(21);
  });

  it('writes the documented payload sizes', () => {
    const declared = (encoded: Uint8Array): number =>
      new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

    // The declared length includes the version and tag bytes, then the payload.
    expect(declared(encodeMessage(revive))).toBe(2 + (2 + 2));
    expect(declared(encodeMessage(helpPing))).toBe(2);
    expect(declared(encodeMessage(revived))).toBe(2 + (2 + 2 + 3 + 2 + 4 + 1));
    expect(declared(encodeMessage(reviveBurst))).toBe(2 + (2 + 2 + 2 + 2 + 1));
    expect(declared(encodeMessage(helpPingEvent))).toBe(2 + (2 + 2 + 4 * 2));
  });

  it('round-trips both new snapshot fields at their wire limits', () => {
    const player = {
      id: 'p1',
      name: 'Ada',
      x: 0,
      y: 0,
      aim: 0,
      hp: 0,
      downed: true,
      kills: 0,
      embers: 0,
      tag: 0,
      bleedoutMs: 20000,
      revives: 255,
      weaponId: 255,
      shield: MAX_HP,
    };
    const message: SnapshotMessage = { ...snapshot, players: [player] };

    expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });

  it('rejects a bleedout outside uint16 or revives outside uint8 before encoding', () => {
    const [player] = snapshot.players;
    if (player === undefined) {
      throw new Error('The snapshot fixture must carry a player.');
    }

    expect(() =>
      encodeMessage({ ...snapshot, players: [{ ...player, bleedoutMs: 0x10000 }] }),
    ).toThrow();
    expect(() =>
      encodeMessage({ ...snapshot, players: [{ ...player, bleedoutMs: -1 }] }),
    ).toThrow();
    expect(() => encodeMessage({ ...snapshot, players: [{ ...player, revives: 256 }] })).toThrow();
  });

  it('rejects a revived message whose HP is outside the wire range', () => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.revived);
    writer.string('p1');
    writer.string('Ada');
    writer.f32(-1);
    writer.u8(0);

    const result = decodeMessage(writer.frame());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects a revived message whose names run past the frame', () => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.revived);
    writer.string('p1');
    writer.u16(5);
    writer.u8(0x41);

    const result = decodeMessage(writer.frame());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('truncated');
    }
  });

  it('rejects an unknown tag after the v10 range', () => {
    const result = decodeMessage(rawFrame([PROTOCOL_VERSION, 30]));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('unknown_type');
    }
  });
});

describe('v5 end-of-run messages', () => {
  it('uses tags 22 through 24 for restart, leave, and runRestarted', () => {
    expect(encodeMessage({ type: 'restart' }).at(5)).toBe(22);
    expect(encodeMessage({ type: 'leave' }).at(5)).toBe(23);
    expect(encodeMessage({ type: 'runRestarted' }).at(5)).toBe(24);
  });

  it('writes the documented two-byte frames', () => {
    const declared = (encoded: Uint8Array): number =>
      new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

    for (const message of [
      { type: 'restart' } as const,
      { type: 'leave' } as const,
      { type: 'runRestarted' } as const,
    ]) {
      const encoded = encodeMessage(message);
      expect(declared(encoded)).toBe(2);
      expect(encoded.byteLength).toBe(6);
    }
  });

  it('round-trips restart and leave', () => {
    expect(decodeMessage(encodeMessage({ type: 'restart' }))).toEqual({
      ok: true,
      message: { type: 'restart' },
    });
    expect(decodeMessage(encodeMessage({ type: 'leave' }))).toEqual({
      ok: true,
      message: { type: 'leave' },
    });
  });

  it('round-trips the runRestarted broadcast', () => {
    expect(decodeMessage(encodeMessage({ type: 'runRestarted' }))).toEqual({
      ok: true,
      message: { type: 'runRestarted' },
    });
  });

  it('rejects a v4-tagged restart with version_mismatch', () => {
    const result = decodeMessage(rawFrame([4, MESSAGE_TAG.restart]));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(4);
    }
  });
});

describe('v6 stoke and dawn flare messages', () => {
  const declared = (encoded: Uint8Array): number =>
    new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

  const stokeFrame = (phase: number, charge: number): Uint8Array => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.stoke);
    writer.u8(phase);
    writer.u8(charge);
    return writer.frame();
  };

  const flareFrame = (
    charge: number,
    tier: number,
    cleared: number,
    emberHeal: number,
  ): Uint8Array => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.flareFired);
    writer.u8(charge);
    writer.u8(tier);
    writer.u16(cleared);
    writer.u8(emberHeal);
    return writer.frame();
  };

  it('uses tags 25 and 26', () => {
    expect(MESSAGE_TAG.stoke).toBe(25);
    expect(MESSAGE_TAG.flareFired).toBe(26);
    expect(encodeMessage(stokeStart).at(5)).toBe(25);
    expect(encodeMessage(flareFired).at(5)).toBe(26);
  });

  it('writes the documented payload sizes', () => {
    expect(declared(encodeMessage(stokeStart))).toBe(2 + 2);
    expect(declared(encodeMessage(stokeStop))).toBe(2 + 2);
    expect(declared(encodeMessage(flareFired))).toBe(2 + 5);
  });

  it('round-trips stoke start, stoke stop, and flareFired', () => {
    for (const message of [stokeStart, stokeStop, flareFired]) {
      expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
    }
  });

  it('rejects out-of-range stoke phase and charge before encoding', () => {
    expect(() =>
      encodeMessage({ ...stokeStart, phase: 2 as unknown as StokeMessage['phase'] }),
    ).toThrow();
    expect(() => encodeMessage({ ...stokeStop, charge: 101 })).toThrow();
    expect(() => encodeMessage({ ...stokeStop, charge: -1 })).toThrow();
  });

  it('rejects out-of-range flare fields before encoding', () => {
    expect(() => encodeMessage({ ...flareFired, charge: 101 })).toThrow();
    expect(() => encodeMessage({ ...flareFired, tier: 3 })).toThrow();
    expect(() => encodeMessage({ ...flareFired, cleared: -1 })).toThrow();
    expect(() => encodeMessage({ ...flareFired, emberHeal: 256 })).toThrow();
    expect(() => encodeMessage({ ...snapshot, flareCharge: 101 })).toThrow();
  });

  it('rejects out-of-range stoke, flare, and snapshot fields on the wire', () => {
    for (const frame of [
      stokeFrame(2, 0),
      stokeFrame(0, 101),
      flareFrame(101, 2, 9, 45),
      flareFrame(67, 3, 9, 45),
      rawSnapshotFrame({ flareCharge: 101 }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });
});

describe('v7 boss snapshot and attack messages', () => {
  const boss: SnapshotBoss = {
    id: 1,
    kind: 6,
    x: 640,
    y: 360,
    hp: 1600,
    maxHp: 2400,
    phase: BOSS_PHASE.two,
    state: BOSS_STATE.active,
    shieldUp: false,
    weakPointMs: 4000,
    enrageMs: 120000,
    warningMs: 1000,
    attackKind: BOSS_ATTACK_KIND.slam,
    attackImpactMs: 150,
    burning: false,
    slowed: false,
  };
  const bossSnapshot: SnapshotMessage = {
    ...snapshot,
    tick: 99,
    serverTimeMs: 12_345,
    night: 5,
    boss,
  };
  const bossAttack: BossAttackMessage = {
    type: 'bossAttack',
    attackId: 1,
    attackKind: BOSS_ATTACK_KIND.bash,
    x: 640,
    y: 360,
    angle: 0.75,
    startedAtMs: 10_000,
    impactAtMs: 10_700,
    radius: 70,
    arcDeg: 90,
    damage: 18,
    fireDamage: 10,
    knockback: 80,
  };
  const declared = (encoded: Uint8Array): number =>
    new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

  /** Builds a boss attack frame whose enum and floats bypass the encoder. */
  function rawBossAttackFrame(
    overrides: {
      readonly attackKind?: number;
      readonly x?: number;
      readonly y?: number;
      readonly angle?: number;
      readonly radius?: number;
      readonly arcDeg?: number;
      readonly damage?: number;
      readonly fireDamage?: number;
      readonly knockback?: number;
    } = {},
  ): Uint8Array {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.bossAttack);
    writer.u16(1);
    writer.u8(overrides.attackKind ?? BOSS_ATTACK_KIND.bash);
    writer.f32(overrides.x ?? 640);
    writer.f32(overrides.y ?? 360);
    writer.f32(overrides.angle ?? 0.75);
    writer.u32(10_000);
    writer.u32(10_700);
    writer.f32(overrides.radius ?? 70);
    writer.f32(overrides.arcDeg ?? 90);
    writer.f32(overrides.damage ?? 18);
    writer.f32(overrides.fireDamage ?? 10);
    writer.f32(overrides.knockback ?? 80);
    return writer.frame();
  }

  it('uses tag 27 under protocol version 10', () => {
    expect(PROTOCOL_VERSION).toBe(10);
    expect(MESSAGE_TAG.bossAttack).toBe(27);
    expect(encodeMessage(bossAttack).at(4)).toBe(PROTOCOL_VERSION);
    expect(encodeMessage(bossAttack).at(5)).toBe(27);
  });

  it('writes the documented payload sizes', () => {
    expect(declared(encodeMessage(bossAttack))).toBe(45);
    expect(declared(encodeMessage(bossSnapshot))).toBe(
      declared(encodeMessage({ ...bossSnapshot, boss: null })) + 40,
    );
  });

  it('round-trips a populated boss snapshot', () => {
    expect(decodeMessage(encodeMessage(bossSnapshot))).toEqual({ ok: true, message: bossSnapshot });
  });

  it('round-trips a nonzero boss id', () => {
    const message = { ...bossSnapshot, boss: { ...boss, id: 7 } };

    expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });

  it('round-trips a boss attack event', () => {
    expect(decodeMessage(encodeMessage(bossAttack))).toEqual({ ok: true, message: bossAttack });
  });

  it('rejects a boss id beyond u16 before encoding', () => {
    expect(() => encodeMessage({ ...bossSnapshot, boss: { ...boss, id: 0x10000 } })).toThrow(
      /boss id must be a uint16/,
    );
  });

  it('rejects a boss id that does not fit the u16 wire field', () => {
    const result = decodeMessage(rawSnapshotFrame({ withBoss: true, bossId: 0x10000 }));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects a v6 header with version_mismatch', () => {
    const encoded = encodeMessage(bossSnapshot);
    encoded[4] = 6;
    const result = decodeMessage(encoded);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(6);
    }
  });

  it('rejects invalid boss fields before encoding', () => {
    expect(() =>
      encodeMessage({ ...bossSnapshot, boss: { ...boss, hp: MAX_BOSS_HP + 1 } }),
    ).toThrow();
    expect(() =>
      encodeMessage({
        ...bossSnapshot,
        boss: { ...boss, phase: 3 as unknown as SnapshotBoss['phase'] },
      }),
    ).toThrow();
    expect(() =>
      encodeMessage({
        ...bossSnapshot,
        boss: { ...boss, state: 3 as unknown as SnapshotBoss['state'] },
      }),
    ).toThrow();
    expect(() =>
      encodeMessage({
        ...bossSnapshot,
        boss: { ...boss, attackKind: 5 as unknown as SnapshotBoss['attackKind'] },
      }),
    ).toThrow();
    expect(() => encodeMessage({ ...bossSnapshot, serverTimeMs: -1 })).toThrow();
  });

  it('rejects invalid boss attack fields before encoding', () => {
    expect(() =>
      encodeMessage({ ...bossAttack, attackKind: 5 as unknown as BossAttackMessage['attackKind'] }),
    ).toThrow();
    expect(() => encodeMessage({ ...bossAttack, attackId: 0x10000 })).toThrow();
    expect(() => encodeMessage({ ...bossAttack, damage: -1 })).toThrow();
    expect(() => encodeMessage({ ...bossAttack, impactAtMs: -1 })).toThrow();
    expect(() => encodeMessage({ ...bossAttack, x: Number.NaN })).toThrow();
  });

  it('rejects invalid boss fields on the wire', () => {
    for (const frame of [
      rawSnapshotFrame({ withBoss: true, bossHp: MAX_BOSS_HP + 1 }),
      rawSnapshotFrame({ withBoss: true, bossPhase: 3 }),
      rawSnapshotFrame({ withBoss: true, bossState: 3 }),
      rawSnapshotFrame({ withBoss: true, bossAttackKind: 5 }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });

  it('rejects non-finite boss fields on the wire', () => {
    for (const frame of [
      rawSnapshotFrame({ withBoss: true, bossX: Number.NaN }),
      rawSnapshotFrame({ withBoss: true, bossY: Number.NaN }),
      rawSnapshotFrame({ withBoss: true, bossHp: Number.NaN }),
      rawSnapshotFrame({ withBoss: true, bossMaxHp: Number.NaN }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });

  it('still accepts attackKind 0 in a boss snapshot', () => {
    const result = decodeMessage(rawSnapshotFrame({ withBoss: true, bossAttackKind: 0 }));

    expect(result.ok).toBe(true);
  });

  it('rejects attackKind 0 in a boss attack event', () => {
    const result = decodeMessage(rawBossAttackFrame({ attackKind: BOSS_ATTACK_KIND.none }));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects non-finite boss attack fields on the wire', () => {
    for (const frame of [
      rawBossAttackFrame({ x: Number.NaN }),
      rawBossAttackFrame({ y: Number.NaN }),
      rawBossAttackFrame({ angle: Number.NaN }),
      rawBossAttackFrame({ radius: Number.NaN }),
      rawBossAttackFrame({ arcDeg: Number.NaN }),
      rawBossAttackFrame({ damage: Number.NaN }),
      rawBossAttackFrame({ fireDamage: Number.NaN }),
      rawBossAttackFrame({ knockback: Number.NaN }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });
});

describe('v9 burning and chain arcs', () => {
  it('uses tag 28 for chainArc under protocol version 10', () => {
    expect(PROTOCOL_VERSION).toBe(10);
    expect(MESSAGE_TAG.chainArc).toBe(28);
    expect(ENEMY_STATUS_FLAG.burning).toBe(1);
    expect(ENEMY_STATUS_FLAG.slowed).toBe(2);
    expect(MAX_CHAIN_ARC_POINTS).toBe(8);
    expect(encodeMessage(chainArc).at(4)).toBe(PROTOCOL_VERSION);
    expect(encodeMessage(chainArc).at(5)).toBe(28);
  });

  it('round-trips burning status on enemies and the boss', () => {
    const burningBoss: SnapshotBoss = {
      id: 1,
      kind: 6,
      x: 640,
      y: 360,
      hp: 1600,
      maxHp: 2400,
      phase: BOSS_PHASE.two,
      state: BOSS_STATE.active,
      shieldUp: false,
      burning: true,
      slowed: false,
      weakPointMs: 4000,
      enrageMs: 120000,
      warningMs: 1000,
      attackKind: BOSS_ATTACK_KIND.slam,
      attackImpactMs: 150,
    };
    const message: SnapshotMessage = {
      ...snapshot,
      enemies: [
        { ...snapshot.enemies[0]!, burning: true },
        { id: 8, kind: 2, x: 10, y: 20, hp: 12, maxHp: 12, burning: false, slowed: false },
      ],
      boss: burningBoss,
    };

    expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });

  it('masks reserved status flag bits on decode', () => {
    const enemyFrame = decodeMessage(rawSnapshotFrame({ enemyCount: 1, enemyStatusFlags: 0xff }));
    expect(enemyFrame.ok).toBe(true);
    if (enemyFrame.ok && enemyFrame.message.type === 'snapshot') {
      expect(enemyFrame.message.enemies[0]?.burning).toBe(true);
      expect(enemyFrame.message.enemies[0]?.slowed).toBe(true);
    }

    const bossFrame = decodeMessage(rawSnapshotFrame({ withBoss: true, bossStatusFlags: 0xfe }));
    expect(bossFrame.ok).toBe(true);
    if (bossFrame.ok && bossFrame.message.type === 'snapshot') {
      expect(bossFrame.message.boss?.burning).toBe(false);
      expect(bossFrame.message.boss?.slowed).toBe(true);
    }
  });

  /** Builds a chainArc frame whose fields bypass the encoder's validation. */
  function rawChainArcFrame(
    overrides: { readonly seq?: number; readonly pointCount?: number; readonly x?: number } = {},
  ): Uint8Array {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.chainArc);
    writer.string('p1');
    writer.u32(overrides.seq ?? 1);
    const count = overrides.pointCount ?? 2;
    writer.u8(count);
    for (let index = 0; index < count; index += 1) {
      writer.f32(overrides.x ?? index * 10);
      writer.f32(0);
    }
    return writer.frame();
  }

  it('round-trips chain arcs from two to eight points', () => {
    for (const pointCount of [2, 4, MAX_CHAIN_ARC_POINTS]) {
      const message: ChainArcMessage = {
        type: 'chainArc',
        playerId: 'p1',
        seq: 7,
        points: Array.from({ length: pointCount }, (_, index) => ({ x: index * 10, y: index * 5 })),
      };

      expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
      expect(decodeMessage(rawChainArcFrame({ pointCount })).ok).toBe(true);
    }
  });

  it('rejects chain arcs with too few or too many points', () => {
    const tooFew: ChainArcMessage = { ...chainArc, points: [{ x: 0, y: 0 }] };
    const tooMany: ChainArcMessage = {
      ...chainArc,
      points: Array.from({ length: MAX_CHAIN_ARC_POINTS + 1 }, () => ({ x: 0, y: 0 })),
    };

    expect(() => encodeMessage(tooFew)).toThrow();
    expect(() => encodeMessage(tooMany)).toThrow();
    for (const frame of [
      rawChainArcFrame({ pointCount: 1 }),
      rawChainArcFrame({ pointCount: MAX_CHAIN_ARC_POINTS + 1 }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });

  it('rejects a chain arc with a non-positive seq or non-finite point', () => {
    expect(() => encodeMessage({ ...chainArc, seq: 0 })).toThrow();
    expect(() => encodeMessage({ ...chainArc, seq: -1 })).toThrow();
    expect(() =>
      encodeMessage({
        ...chainArc,
        points: [
          { x: Number.NaN, y: 0 },
          { x: 1, y: 2 },
        ],
      }),
    ).toThrow();

    for (const frame of [rawChainArcFrame({ seq: 0 }), rawChainArcFrame({ x: Number.NaN })]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });
});

describe('v10 dawn bell wire additions', () => {
  const declared = (encoded: Uint8Array): number =>
    new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

  it('uses tag 29 for bellPulse and bit 1 for slowed under protocol version 10', () => {
    expect(PROTOCOL_VERSION).toBe(10);
    expect(MESSAGE_TAG.bellPulse).toBe(29);
    expect(ENEMY_STATUS_FLAG.slowed).toBe(1 << 1);
    expect(encodeMessage(bellPulse).at(4)).toBe(PROTOCOL_VERSION);
    expect(encodeMessage(bellPulse).at(5)).toBe(29);
  });

  it('writes the documented bell pulse payload size', () => {
    expect(declared(encodeMessage(bellPulse))).toBe(2 + (2 + 2 + 4 + 4 * 4));
  });

  it('round-trips a bell pulse and a four-card offer', () => {
    expect(offer.cards).toHaveLength(4);
    for (const message of [bellPulse, offer]) {
      expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
    }
  });

  it('rejects invalid bell pulse fields before encoding', () => {
    expect(() => encodeMessage({ ...bellPulse, seq: 0 })).toThrow();
    expect(() => encodeMessage({ ...bellPulse, radius: -1 })).toThrow();
    expect(() => encodeMessage({ ...bellPulse, healAmount: -1 })).toThrow();
    expect(() => encodeMessage({ ...bellPulse, x: Number.NaN })).toThrow();
  });

  it('rejects invalid bell pulse fields on the wire', () => {
    const rawPulse = (radius: number, healAmount: number, seq = 1): Uint8Array => {
      const writer = new RawWriter();
      writer.u8(PROTOCOL_VERSION);
      writer.u8(MESSAGE_TAG.bellPulse);
      writer.string('p1');
      writer.u32(seq);
      writer.f32(640);
      writer.f32(360);
      writer.f32(radius);
      writer.f32(healAmount);
      return writer.frame();
    };

    for (const frame of [
      rawPulse(-1, 45),
      rawPulse(180, -1),
      rawPulse(Number.NaN, 45),
      rawPulse(180, 45, 0),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });

  it('round-trips shield on state, snapshot players, and revive messages', () => {
    const shieldedSnapshot: SnapshotMessage = {
      ...snapshot,
      players: [{ ...snapshot.players[0]!, shield: MAX_HP }],
    };
    for (const message of [state, shieldedSnapshot, revived, reviveBurst]) {
      expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
    }
  });

  it('round-trips the aura bit in the existing player downed byte', () => {
    const auraSnapshot: SnapshotMessage = {
      ...snapshot,
      players: [{ ...snapshot.players[0]!, aura: true }],
    };
    const encoded = encodeMessage(auraSnapshot);
    expect(encoded.byteLength).toBe(encodeMessage(snapshot).byteLength);
    expect(decodeMessage(encoded)).toEqual({ ok: true, message: auraSnapshot });

    // False is the absence of the bit: senders that omit it round-trip unchanged.
    expect(
      decodeMessage(
        encodeMessage({
          ...snapshot,
          players: [{ ...snapshot.players[0]!, aura: false }],
        }),
      ),
    ).toEqual({ ok: true, message: snapshot });
  });

  it('bounds shields to 0..MAX_HP before encoding and on the wire', () => {
    expect(() => encodeMessage({ ...state, shield: MAX_HP + 1 })).toThrow();
    expect(() => encodeMessage({ ...state, shield: -1 })).toThrow();
    expect(() =>
      encodeMessage({ ...snapshot, players: [{ ...snapshot.players[0]!, shield: 201 }] }),
    ).toThrow();
    expect(decodeMessage(rawStateFrame('p1', { x: 0, hp: 100, downed: 0, shield: 201 })).ok).toBe(
      false,
    );
    expect(decodeMessage(rawSnapshotFrame({ shield: 201 })).ok).toBe(false);
  });

  it('round-trips slowed on enemies and the boss in the existing status byte', () => {
    const slowedBoss: SnapshotBoss = {
      id: 1,
      kind: 6,
      x: 640,
      y: 360,
      hp: 1600,
      maxHp: 2400,
      phase: BOSS_PHASE.two,
      state: BOSS_STATE.active,
      shieldUp: false,
      burning: true,
      slowed: true,
      weakPointMs: 4000,
      enrageMs: 120000,
      warningMs: 1000,
      attackKind: BOSS_ATTACK_KIND.slam,
      attackImpactMs: 150,
    };
    const message: SnapshotMessage = {
      ...snapshot,
      enemies: [{ ...snapshot.enemies[0]!, burning: false, slowed: true }],
      boss: slowedBoss,
    };

    // The slowed bit reuses the burning status byte: 20 bytes per enemy and
    // 40 bytes for the boss, with no extra field for the flag.
    expect(declared(encodeMessage(message))).toBe(
      declared(encodeMessage({ ...message, boss: null, enemies: [] })) + (20 + 40),
    );
    expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });
});
