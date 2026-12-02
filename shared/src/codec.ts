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
  MAX_FRAME_BYTES,
  MAX_PLAYERS,
  MAX_STRING_BYTES,
  MESSAGE_TAG,
  PROTOCOL_VERSION,
  type DecodeResult,
  type ProtocolErrorCode,
  type ProtocolMessage,
  type RosterEntry,
  type SnapshotPlayer,
} from './protocol';

const LENGTH_PREFIX_BYTES = 4;
const VERSION_BYTES = 1;
const TAG_BYTES = 1;
const HEADER_BYTES = LENGTH_PREFIX_BYTES + VERSION_BYTES + TAG_BYTES;
const MAX_UINT32 = 0xffffffff;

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

function assertUint32(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0 || value > MAX_UINT32) {
    throw new Error(`${field} must be a uint32, received ${String(value)}`);
  }
}

function assertPlayerCount(count: number): void {
  if (count > MAX_PLAYERS) {
    throw new Error(`Player count ${count} exceeds the room cap of ${MAX_PLAYERS}`);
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
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 * 5;
    case 'snapshot': {
      assertPlayerCount(message.players.length);
      let size = 4;
      size += stringByteLength(message.roomCode, 'roomCode') + 2;
      size += 1;
      for (const player of message.players) {
        size += stringByteLength(player.id, 'player id') + 2;
        size += 4 * 3;
        size += stringByteLength(player.name, 'player name') + 2;
      }
      return size;
    }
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
      return;
    case 'snapshot':
      writer.u32(message.tick);
      writer.string(message.roomCode);
      writer.u8(message.players.length);
      for (const player of message.players) {
        writer.string(player.id);
        writer.f32(player.x);
        writer.f32(player.y);
        writer.f32(player.aim);
        writer.string(player.name);
      }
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

  private ensure(length: number): void {
    if (this.offset + length > this.end) {
      throw new DecodeError('truncated', 'Frame ended before the message did');
    }
  }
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
      };
    case MESSAGE_TAG.snapshot: {
      const tick = reader.u32();
      const roomCode = reader.string();
      const count = reader.playerCount();
      const players: SnapshotPlayer[] = [];
      for (let index = 0; index < count; index += 1) {
        players.push({
          id: reader.string(),
          x: reader.f32(),
          y: reader.f32(),
          aim: reader.f32(),
          name: reader.string(),
        });
      }
      return { type: 'snapshot', tick, roomCode, players };
    }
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
