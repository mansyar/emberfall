import {
  MESSAGE_TAG,
  NIGHT_PHASE,
  PROTOCOL_VERSION,
  type BellPulseMessage,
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
  type SnapshotMessage,
  type StokeMessage,
  type StateMessage,
  type WelcomeMessage,
} from '@emberfall/shared';

export const join: JoinMessage = { type: 'join', roomCode: 'K7QP', displayName: 'Ada' };
export const welcome: WelcomeMessage = {
  type: 'welcome',
  playerId: 'p1',
  roomCode: 'K7QP',
  preset: 'blaze',
  arenaId: 'campsite',
  roster: [
    { id: 'p1', displayName: 'Ada' },
    { id: 'p2', displayName: 'Bo' },
  ],
};
export const state: StateMessage = {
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
export const snapshot: SnapshotMessage = {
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
  away: [{ id: 'p9', displayName: 'Away Ada', away: true }],
  preset: 'blaze',
  arenaId: 'campsite',
};
export const shot: ShotMessage = {
  type: 'shot',
  playerId: 'p1',
  seq: 9,
  x: 1.5,
  y: 2.5,
  aim: 0.5,
  weaponId: 2,
};
export const hit: HitMessage = { type: 'hit', playerId: 'p1', enemyId: 7, seq: 10, damage: 8 };
export const shotEvent: ShotEventMessage = {
  type: 'shotEvent',
  playerId: 'p1',
  seq: 9,
  x: 1.5,
  y: 2.5,
  aim: 0.5,
  weaponId: 3,
};
export const hitResult: HitResultMessage = {
  type: 'hitResult',
  seq: 10,
  enemyId: 7,
  accepted: true,
  enemyHp: 16,
  killed: false,
};
export const ping: PingMessage = { type: 'ping', nonce: 12345 };
export const pong: PongMessage = { type: 'pong', nonce: 12345 };
export const enemyContact: EnemyContactMessage = {
  type: 'enemyContact',
  enemyId: 7,
  x: 640,
  y: 360,
  radius: 16,
  damage: 10,
};
export const pick: PickMessage = { type: 'pick', playerId: 'p1', cardId: 'sharpened_embers' };
export const ready: ReadyMessage = { type: 'ready', playerId: 'p1', ready: true };
export const revive: ReviveMessage = { type: 'revive', targetId: 'p2' };
export const helpPing: HelpPingMessage = { type: 'helpPing' };
export const revived: RevivedMessage = {
  type: 'revived',
  byId: 'p1',
  byName: 'Ada',
  hp: 50,
  shield: 20,
};
export const reviveBurst: ReviveBurstMessage = {
  type: 'reviveBurst',
  byId: 'p1',
  targetId: 'p2',
  shield: 20,
};
export const helpPingEvent: HelpPingEventMessage = {
  type: 'helpPingEvent',
  playerId: 'p2',
  x: 640,
  y: 360,
};
export const offer: OfferMessage = {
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
export const loadout: LoadoutMessage = {
  type: 'loadout',
  playerId: 'p1',
  weaponId: 2,
  cards: [
    { cardId: 'sharpened_embers', stacks: 2 },
    { cardId: 'wider_hearth', stacks: 1 },
  ],
};
export const errorMessage: ErrorMessage = {
  type: 'error',
  code: 'room_full',
  message: 'Room is full',
};
export const stokeStart: StokeMessage = { type: 'stoke', phase: 'start', charge: 0 };
export const stokeStop: StokeMessage = { type: 'stoke', phase: 'stop', charge: 67 };
export const flareFired: FlareFiredMessage = {
  type: 'flareFired',
  charge: 67,
  tier: 2,
  cleared: 9,
  emberHeal: 45,
};
export const chainArc: ChainArcMessage = {
  type: 'chainArc',
  playerId: 'p1',
  seq: 31,
  points: [
    { x: 100, y: 200 },
    { x: 260, y: 180 },
    { x: 420, y: 160 },
  ],
};
export const bellPulse: BellPulseMessage = {
  type: 'bellPulse',
  playerId: 'p1',
  seq: 32,
  x: 640,
  y: 360,
  radius: 180,
  healAmount: 45,
};

export const messages: readonly ProtocolMessage[] = [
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
export function rawFrame(body: readonly number[]): Uint8Array {
  const frame = new Uint8Array(4 + body.length);
  new DataView(frame.buffer).setUint32(0, body.length, true);
  frame.set(body, 4);
  return frame;
}

/** Minimal little-endian writer for hand-built frames. */
export class RawWriter {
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

export interface RawSnapshotOptions {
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
  readonly preset?: 'ember' | 'blaze' | 'inferno';
  readonly presetByte?: number;
  readonly paused?: boolean;
  readonly arenaByte?: number;
  /** Raw hazard entries written after the count byte (kind/phase are raw bytes). */
  readonly hazards?: readonly {
    readonly kind: number;
    readonly phase: number;
    readonly xPx?: number;
    readonly yPx?: number;
    readonly radiusPx?: number;
    readonly phaseRemainingMs?: number;
  }[];
  /** Overrides the hazard count byte without writing entries (cap/truncation cases). */
  readonly hazardCountByte?: number;
  /** Trailing v17 run identity string (empty = omitted on decode). */
  readonly runId?: string;
}

/** Builds a one-player snapshot frame whose ranges bypass the encoder. */
export function rawSnapshotFrame(options: RawSnapshotOptions = {}): Uint8Array {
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

  writer.u8(0); // away count: decoder expects the trailing away list
  writer.u8(
    options.presetByte ?? (options.preset === 'ember' ? 1 : options.preset === 'inferno' ? 3 : 2),
  );
  writer.u8(options.paused ? 1 : 0); // v14 paused byte
  writer.u8(options.arenaByte ?? 1); // v16 locked arena byte (1 = campsite)
  if (options.hazards !== undefined) {
    writer.u8(options.hazardCountByte ?? options.hazards.length); // v16 hazard count
    for (const hazard of options.hazards) {
      writer.u8(hazard.kind);
      writer.u8(hazard.phase);
      writer.f32(hazard.xPx ?? 100);
      writer.f32(hazard.yPx ?? 200);
      writer.f32(hazard.radiusPx ?? 24);
      writer.u32(hazard.phaseRemainingMs ?? 1500);
    }
  } else {
    writer.u8(options.hazardCountByte ?? 0); // v16 hazard count
  }
  // Truncation-case frames (hazardCountByte override) omit the trailing string.
  if (options.hazardCountByte === undefined) {
    writer.string(options.runId ?? ''); // v17 trailing run identity
  }

  return writer.frame();
}

/** Builds a state frame whose floats bypass the encoder's validation. */
export function rawStateFrame(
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
export function rawHitFrame(damage: number): Uint8Array {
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
export function rawHitResultFrame(accepted: number, killed: number): Uint8Array {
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
export function rawEnemyContactFrame(values: {
  readonly x: number;
  readonly radius: number;
  readonly damage: number;
}): Uint8Array {
  // Trailing 4 bytes are the v16 slowMs (0 = no slow).
  const body = new Uint8Array(2 + 2 + 4 * 4 + 4);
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
export function rawOfferFrame(cardCount: number, stacks = 0): Uint8Array {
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
