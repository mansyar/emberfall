/**
 * Binary codec for the Emberfall protocol.
 *
 * Frame layout (all integers little-endian):
 *
 *   uint32  byteLength of everything after this field
 *   uint8   PROTOCOL_VERSION
 *   uint8   message tag
 *   ...     payload
 *
 * Strings are a uint16 byte length followed by UTF-8 bytes. Floats are float32.
 * Decoding returns a result object: a malformed frame never throws past
 * `decodeMessage`, so a server can drop a bad packet and keep the socket open.
 */
import {
  MAX_ENEMIES,
  MAX_FRAME_BYTES,
  MAX_HP,
  MAX_PLAYERS,
  MAX_STRING_BYTES,
  MESSAGE_TAG,
  PROTOCOL_VERSION,
  type DecodeResult,
  type ProtocolErrorCode,
  type ProtocolMessage,
  type RosterEntry,
  type SnapshotEnemy,
  type SnapshotPlayer,
} from './protocol';

const LENGTH_PREFIX_BYTES = 4;
const VERSION_BYTES = 1;
const TAG_BYTES = 1;
const HEADER_BYTES = LENGTH_PREFIX_BYTES + VERSION_BYTES + TAG_BYTES;
const MAX_UINT32 = 0xffffffff;
const MAX_UINT16 = 0xffff;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

class DecodeError extends Error {
  readonly code: ProtocolErrorCode;

  constructor(code: ProtocolErrorCode, message: string) {
    super(message);
    this.name = 'DecodeError';
    this.code = code;
  }
}

function assertNever(message: never): never {
  throw new Error(`Unhandled protocol message: ${String(message)}`);
}

function stringByteLength(value: string, field: string): number {
  const length = textEncoder.encode(value).byteLength;
  if (length > MAX_STRING_BYTES) {
    throw new Error(`${field} is ${length} bytes; the protocol allows ${MAX_STRING_BYTES}`);
  }
  return length;
}

function assertFinite(value: number, field: string): void {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
    throw new Error(`${field} must be a finite float32, received ${String(value)}`);
  }
}

function assertHp(value: number, field: string): void {
  assertFinite(value, field);
  if (value < 0 || value > MAX_HP) {
    throw new Error(`${field} must be between 0 and ${MAX_HP}, received ${String(value)}`);
  }
}

function assertNonNegative(value: number, field: string): void {
  assertFinite(value, field);
  if (value < 0) {
    throw new Error(`${field} must not be negative, received ${String(value)}`);
  }
}

function assertUint8(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new Error(`${field} must be a uint8, received ${String(value)}`);
  }
}

function assertUint16(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0 || value > MAX_UINT16) {
    throw new Error(`${field} must be a uint16, received ${String(value)}`);
  }
}

function assertUint32(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0 || value > MAX_UINT32) {
    throw new Error(`${field} must be a uint32, received ${String(value)}`);
  }
}

function assertBooleanByte(value: boolean, field: string): void {
  if (value !== true && value !== false) {
    throw new Error(`${field} must be a boolean, received ${String(value)}`);
  }
}

function assertPlayerCount(count: number): void {
  if (count > MAX_PLAYERS) {
    throw new Error(`Player count ${count} exceeds the room cap of ${MAX_PLAYERS}`);
  }
}

function assertEnemyCount(count: number): void {
  if (count > MAX_ENEMIES) {
    throw new Error(`Enemy count ${count} exceeds the cap of ${MAX_ENEMIES}`);
  }
}

function payloadByteLength(message: ProtocolMessage): number {
  switch (message.type) {
    case 'join':
      return (
        stringByteLength(message.roomCode, 'roomCode') +
        2 +
        stringByteLength(message.displayName, 'displayName') +
        2
      );
    case 'welcome': {
      assertPlayerCount(message.roster.length);
      let size = stringByteLength(message.playerId, 'playerId') + 2;
      size += stringByteLength(message.roomCode, 'roomCode') + 2;
      size += 1;
      for (const entry of message.roster) {
        size += stringByteLength(entry.id, 'roster id') + 2;
        size += stringByteLength(entry.displayName, 'roster displayName') + 2;
      }
      return size;
    }
    case 'state':
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 * 6 + 1;
    case 'snapshot': {
      assertPlayerCount(message.players.length);
      assertEnemyCount(message.enemies.length);
      let size = 4;
      size += stringByteLength(message.roomCode, 'roomCode') + 2;
      size += 4 + 4 + 1;
      size += 1;
      for (const player of message.players) {
        size += stringByteLength(player.id, 'player id') + 2;
        size += 4 * 4;
        size += 1 + 2;
        size += stringByteLength(player.name, 'player name') + 2;
      }
      size += 1;
      size += message.enemies.length * (2 + 1 + 4 * 3);
      return size;
    }
    case 'shot':
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 + 4 * 3;
    case 'hit':
      return stringByteLength(message.playerId, 'playerId') + 2 + 2 + 4 + 4;
    case 'shotEvent':
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 + 4 * 3;
    case 'hitResult':
      return 4 + 2 + 1 + 4 + 1;
    case 'enemyContact':
      return 2 + 4 * 4;
    case 'ping':
    case 'pong':
      return 4;
    case 'error':
      return (
        stringByteLength(message.code, 'error code') +
        2 +
        stringByteLength(message.message, 'error message') +
        2
      );
    default:
      return assertNever(message);
  }
}

class Writer {
  private readonly view: DataView;
  private readonly bytes: Uint8Array;
  private offset = 0;

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
  }

  get position(): number {
    return this.offset;
  }

  u8(value: number): void {
    this.view.setUint8(this.offset, value);
    this.offset += 1;
  }

  u16(value: number): void {
    this.view.setUint16(this.offset, value, true);
    this.offset += 2;
  }

  u32(value: number): void {
    this.view.setUint32(this.offset, value, true);
    this.offset += 4;
  }

  f32(value: number): void {
    this.view.setFloat32(this.offset, value, true);
    this.offset += 4;
  }

  string(value: string): void {
    const encoded = textEncoder.encode(value);
    this.u16(encoded.byteLength);
    this.bytes.set(encoded, this.offset);
    this.offset += encoded.byteLength;
  }
}

function writePayload(writer: Writer, message: ProtocolMessage): void {
  switch (message.type) {
    case 'join':
      writer.string(message.roomCode);
      writer.string(message.displayName);
      return;
    case 'welcome':
      writer.string(message.playerId);
      writer.string(message.roomCode);
      writer.u8(message.roster.length);
      for (const entry of message.roster) {
        writer.string(entry.id);
        writer.string(entry.displayName);
      }
      return;
    case 'state':
      writer.string(message.playerId);
      writer.f32(message.x);
      writer.f32(message.y);
      writer.f32(message.aim);
      writer.f32(message.vx);
      writer.f32(message.vy);
      writer.f32(message.hp);
      writer.u8(message.downed ? 1 : 0);
      return;
    case 'snapshot':
      writer.u32(message.tick);
      writer.string(message.roomCode);
      writer.f32(message.fireHp);
      writer.f32(message.fireMaxHp);
      writer.u8(message.ended ? 1 : 0);
      writer.u8(message.players.length);
      for (const player of message.players) {
        writer.string(player.id);
        writer.f32(player.x);
        writer.f32(player.y);
        writer.f32(player.aim);
        writer.f32(player.hp);
        writer.u8(player.downed ? 1 : 0);
        writer.u16(player.kills);
        writer.string(player.name);
      }
      writer.u8(message.enemies.length);
      for (const enemy of message.enemies) {
        writer.u16(enemy.id);
        writer.u8(enemy.kind);
        writer.f32(enemy.x);
        writer.f32(enemy.y);
        writer.f32(enemy.hp);
      }
      return;
    case 'shot':
      writer.string(message.playerId);
      writer.u32(message.seq);
      writer.f32(message.x);
      writer.f32(message.y);
      writer.f32(message.aim);
      return;
    case 'hit':
      writer.string(message.playerId);
      writer.u16(message.enemyId);
      writer.u32(message.seq);
      writer.f32(message.damage);
      return;
    case 'shotEvent':
      writer.string(message.playerId);
      writer.u32(message.seq);
      writer.f32(message.x);
      writer.f32(message.y);
      writer.f32(message.aim);
      return;
    case 'hitResult':
      writer.u32(message.seq);
      writer.u16(message.enemyId);
      writer.u8(message.accepted ? 1 : 0);
      writer.f32(message.enemyHp);
      writer.u8(message.killed ? 1 : 0);
      return;
    case 'enemyContact':
      writer.u16(message.enemyId);
      writer.f32(message.x);
      writer.f32(message.y);
      writer.f32(message.radius);
      writer.f32(message.damage);
      return;
    case 'ping':
    case 'pong':
      writer.u32(message.nonce);
      return;
    case 'error':
      writer.string(message.code);
      writer.string(message.message);
      return;
    default:
      assertNever(message);
  }
}

/** Encodes one message into a self-describing frame. Throws on invalid input. */
export function encodeMessage(message: ProtocolMessage): Uint8Array {
  assertUint32Fields(message);
  assertUint16Fields(message);
  assertHpFields(message);
  assertNonNegativeFields(message);
  assertBooleanFields(message);
  assertFiniteFields(message);

  const payloadBytes = payloadByteLength(message);
  const frame = new ArrayBuffer(HEADER_BYTES + payloadBytes);
  const writer = new Writer(frame);

  writer.u32(VERSION_BYTES + TAG_BYTES + payloadBytes);
  writer.u8(PROTOCOL_VERSION);
  writer.u8(MESSAGE_TAG[message.type]);
  writePayload(writer, message);

  if (writer.position !== frame.byteLength) {
    throw new Error(
      `Encoded ${message.type} to ${writer.position} bytes; expected ${frame.byteLength}`,
    );
  }

  return new Uint8Array(frame);
}

function assertUint32Fields(message: ProtocolMessage): void {
  if (message.type === 'snapshot') {
    assertUint32(message.tick, 'tick');
  }
  if (message.type === 'ping' || message.type === 'pong') {
    assertUint32(message.nonce, 'nonce');
  }
  if (
    message.type === 'shot' ||
    message.type === 'hit' ||
    message.type === 'shotEvent' ||
    message.type === 'hitResult'
  ) {
    assertUint32(message.seq, 'seq');
  }
}

function assertUint16Fields(message: ProtocolMessage): void {
  if (message.type === 'hit' || message.type === 'hitResult' || message.type === 'enemyContact') {
    assertUint16(message.enemyId, 'enemyId');
  }
  if (message.type === 'snapshot') {
    for (const player of message.players) {
      assertUint16(player.kills, 'kills');
    }
    for (const enemy of message.enemies) {
      assertUint16(enemy.id, 'enemy id');
      assertUint8(enemy.kind, 'enemy kind');
    }
  }
}

function assertHpFields(message: ProtocolMessage): void {
  if (message.type === 'state') {
    assertHp(message.hp, 'hp');
  }
  if (message.type === 'snapshot') {
    assertHp(message.fireHp, 'fireHp');
    assertHp(message.fireMaxHp, 'fireMaxHp');
    for (const player of message.players) {
      assertHp(player.hp, 'player hp');
    }
    for (const enemy of message.enemies) {
      assertHp(enemy.hp, 'enemy hp');
    }
  }
  if (message.type === 'hitResult') {
    assertHp(message.enemyHp, 'enemyHp');
  }
}

function assertNonNegativeFields(message: ProtocolMessage): void {
  if (message.type === 'hit') {
    assertNonNegative(message.damage, 'damage');
  }
  if (message.type === 'enemyContact') {
    assertNonNegative(message.radius, 'radius');
    assertNonNegative(message.damage, 'damage');
  }
}

function assertBooleanFields(message: ProtocolMessage): void {
  if (message.type === 'state') {
    assertBooleanByte(message.downed, 'downed');
  }
  if (message.type === 'snapshot') {
    assertBooleanByte(message.ended, 'ended');
    for (const player of message.players) {
      assertBooleanByte(player.downed, 'player downed');
    }
  }
  if (message.type === 'hitResult') {
    assertBooleanByte(message.accepted, 'accepted');
    assertBooleanByte(message.killed, 'killed');
  }
}

function assertFiniteFields(message: ProtocolMessage): void {
  if (message.type === 'state') {
    assertFinite(message.x, 'x');
    assertFinite(message.y, 'y');
    assertFinite(message.aim, 'aim');
    assertFinite(message.vx, 'vx');
    assertFinite(message.vy, 'vy');
  }
  if (message.type === 'snapshot') {
    for (const player of message.players) {
      assertFinite(player.x, 'snapshot x');
      assertFinite(player.y, 'snapshot y');
      assertFinite(player.aim, 'snapshot aim');
    }
    for (const enemy of message.enemies) {
      assertFinite(enemy.x, 'enemy x');
      assertFinite(enemy.y, 'enemy y');
    }
  }
  if (message.type === 'shot' || message.type === 'shotEvent') {
    assertFinite(message.x, 'x');
    assertFinite(message.y, 'y');
    assertFinite(message.aim, 'aim');
  }
  if (message.type === 'enemyContact') {
    assertFinite(message.x, 'x');
    assertFinite(message.y, 'y');
  }
}

class Reader {
  private readonly view: DataView;
  private readonly bytes: Uint8Array;
  private readonly end: number;
  private offset: number;

  constructor(bytes: Uint8Array, start: number, end: number) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.offset = start;
    this.end = end;
  }

  get remaining(): number {
    return this.end - this.offset;
  }

  u8(): number {
    this.ensure(1);
    const value = this.view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }

  u16(): number {
    this.ensure(2);
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  u32(): number {
    this.ensure(4);
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  f32(): number {
    this.ensure(4);
    const value = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    if (!Number.isFinite(value)) {
      throw new DecodeError('invalid_payload', 'Float32 fields must be finite');
    }
    return value;
  }

  string(): string {
    const length = this.u16();
    if (length > MAX_STRING_BYTES) {
      throw new DecodeError(
        'invalid_payload',
        `String length ${length} exceeds the protocol limit of ${MAX_STRING_BYTES}`,
      );
    }
    this.ensure(length);

    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;

    try {
      return textDecoder.decode(slice);
    } catch {
      throw new DecodeError('invalid_payload', 'String is not valid UTF-8');
    }
  }

  /** Reads the 0/1 byte used for booleans; anything else is a bad payload. */
  booleanByte(field: string): boolean {
    const value = this.u8();
    if (value > 1) {
      throw new DecodeError('invalid_payload', `${field} must be 0 or 1, received ${value}`);
    }
    return value === 1;
  }

  playerCount(): number {
    const count = this.u8();
    if (count > MAX_PLAYERS) {
      throw new DecodeError(
        'invalid_payload',
        `Player count ${count} exceeds the room cap of ${MAX_PLAYERS}`,
      );
    }
    return count;
  }

  enemyCount(): number {
    const count = this.u8();
    if (count > MAX_ENEMIES) {
      throw new DecodeError(
        'invalid_payload',
        `Enemy count ${count} exceeds the cap of ${MAX_ENEMIES}`,
      );
    }
    return count;
  }

  private ensure(length: number): void {
    if (this.offset + length > this.end) {
      throw new DecodeError('truncated', 'Frame ended before the message did');
    }
  }
}

function readHp(reader: Reader, field: string): number {
  const value = reader.f32();
  if (value < 0 || value > MAX_HP) {
    throw new DecodeError(
      'invalid_payload',
      `${field} must be between 0 and ${MAX_HP}, received ${value}`,
    );
  }
  return value;
}

function readNonNegative(reader: Reader, field: string): number {
  const value = reader.f32();
  if (value < 0) {
    throw new DecodeError('invalid_payload', `${field} must not be negative, received ${value}`);
  }
  return value;
}

function readPayload(reader: Reader, tag: number): ProtocolMessage {
  switch (tag) {
    case MESSAGE_TAG.join:
      return { type: 'join', roomCode: reader.string(), displayName: reader.string() };
    case MESSAGE_TAG.welcome: {
      const playerId = reader.string();
      const roomCode = reader.string();
      const count = reader.playerCount();
      const roster: RosterEntry[] = [];
      for (let index = 0; index < count; index += 1) {
        roster.push({ id: reader.string(), displayName: reader.string() });
      }
      return { type: 'welcome', playerId, roomCode, roster };
    }
    case MESSAGE_TAG.state:
      return {
        type: 'state',
        playerId: reader.string(),
        x: reader.f32(),
        y: reader.f32(),
        aim: reader.f32(),
        vx: reader.f32(),
        vy: reader.f32(),
        hp: readHp(reader, 'hp'),
        downed: reader.booleanByte('downed'),
      };
    case MESSAGE_TAG.snapshot: {
      const tick = reader.u32();
      const roomCode = reader.string();
      const fireHp = readHp(reader, 'fireHp');
      const fireMaxHp = readHp(reader, 'fireMaxHp');
      const ended = reader.booleanByte('ended');
      const count = reader.playerCount();
      const players: SnapshotPlayer[] = [];
      for (let index = 0; index < count; index += 1) {
        players.push({
          id: reader.string(),
          x: reader.f32(),
          y: reader.f32(),
          aim: reader.f32(),
          hp: readHp(reader, 'player hp'),
          downed: reader.booleanByte('player downed'),
          kills: reader.u16(),
          name: reader.string(),
        });
      }
      const enemyCount = reader.enemyCount();
      const enemies: SnapshotEnemy[] = [];
      for (let index = 0; index < enemyCount; index += 1) {
        enemies.push({
          id: reader.u16(),
          kind: reader.u8(),
          x: reader.f32(),
          y: reader.f32(),
          hp: readHp(reader, 'enemy hp'),
        });
      }
      return { type: 'snapshot', tick, roomCode, fireHp, fireMaxHp, ended, players, enemies };
    }
    case MESSAGE_TAG.shot:
      return {
        type: 'shot',
        playerId: reader.string(),
        seq: reader.u32(),
        x: reader.f32(),
        y: reader.f32(),
        aim: reader.f32(),
      };
    case MESSAGE_TAG.hit:
      return {
        type: 'hit',
        playerId: reader.string(),
        enemyId: reader.u16(),
        seq: reader.u32(),
        damage: readNonNegative(reader, 'damage'),
      };
    case MESSAGE_TAG.shotEvent:
      return {
        type: 'shotEvent',
        playerId: reader.string(),
        seq: reader.u32(),
        x: reader.f32(),
        y: reader.f32(),
        aim: reader.f32(),
      };
    case MESSAGE_TAG.hitResult:
      return {
        type: 'hitResult',
        seq: reader.u32(),
        enemyId: reader.u16(),
        accepted: reader.booleanByte('accepted'),
        enemyHp: readHp(reader, 'enemyHp'),
        killed: reader.booleanByte('killed'),
      };
    case MESSAGE_TAG.enemyContact:
      return {
        type: 'enemyContact',
        enemyId: reader.u16(),
        x: reader.f32(),
        y: reader.f32(),
        radius: readNonNegative(reader, 'radius'),
        damage: readNonNegative(reader, 'damage'),
      };
    case MESSAGE_TAG.ping:
      return { type: 'ping', nonce: reader.u32() };
    case MESSAGE_TAG.pong:
      return { type: 'pong', nonce: reader.u32() };
    case MESSAGE_TAG.error:
      return { type: 'error', code: reader.string(), message: reader.string() };
    default:
      throw new DecodeError('unknown_type', `Unknown message tag ${tag}`);
  }
}

function fail(code: ProtocolErrorCode, message: string): DecodeResult {
  return { ok: false, error: { code, message } };
}

/**
 * Decodes one frame. Never throws: short, oversized, unknown, or version-mismatched
 * input comes back as `{ ok: false }` with a reason.
 */
export function decodeMessage(buffer: ArrayBuffer | Uint8Array): DecodeResult {
  try {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

    if (bytes.byteLength < HEADER_BYTES) {
      return fail(
        'truncated',
        `Frame is ${bytes.byteLength} bytes; the header needs ${HEADER_BYTES}`,
      );
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const declaredBytes = view.getUint32(0, true);

    if (declaredBytes > MAX_FRAME_BYTES) {
      return fail(
        'invalid_payload',
        `Frame declares ${declaredBytes} bytes; the cap is ${MAX_FRAME_BYTES}`,
      );
    }

    const availableBytes = bytes.byteLength - LENGTH_PREFIX_BYTES;
    if (declaredBytes > availableBytes) {
      return fail(
        'truncated',
        `Frame declares ${declaredBytes} bytes but only ${availableBytes} arrived`,
      );
    }
    if (declaredBytes < availableBytes) {
      return fail(
        'invalid_payload',
        `Frame has ${availableBytes - declaredBytes} bytes past its declared length`,
      );
    }

    const reader = new Reader(bytes, LENGTH_PREFIX_BYTES, LENGTH_PREFIX_BYTES + declaredBytes);
    const version = reader.u8();

    if (version !== PROTOCOL_VERSION) {
      return {
        ok: false,
        error: {
          code: 'version_mismatch',
          message: `Protocol version ${version} is not supported; this build speaks ${PROTOCOL_VERSION}`,
          receivedVersion: version,
        },
      };
    }

    const message = readPayload(reader, reader.u8());

    if (reader.remaining !== 0) {
      return fail('invalid_payload', `Frame has ${reader.remaining} bytes past the message`);
    }

    return { ok: true, message };
  } catch (error) {
    if (error instanceof DecodeError) {
      return fail(error.code, error.message);
    }
    return fail('invalid_payload', 'Frame could not be decoded');
  }
}
