/**
 * The Emberfall wire protocol. Every network message lives here so the client and
 * server cannot drift apart. Frame layouts are in `codec.ts`.
 */

/** Bump when a frame layout changes; peers on another version are rejected. */
export const PROTOCOL_VERSION = 1;

/** Longest string a frame may carry, in UTF-8 bytes. */
export const MAX_STRING_BYTES = 64;

/** Rooms cap at four players, so no message may carry more entries. */
export const MAX_PLAYERS = 4;

/** Largest frame the decoder will accept, in bytes (snapshots target < 2 KB). */
export const MAX_FRAME_BYTES = 8 * 1024;

/** One-byte type tags. They are never sent without the version byte before them. */
export const MESSAGE_TAG = {
  join: 1,
  welcome: 2,
  state: 3,
  snapshot: 4,
  ping: 5,
  pong: 6,
  error: 7,
} as const;

export type MessageTag = (typeof MESSAGE_TAG)[keyof typeof MESSAGE_TAG];

/** A player as listed in a `welcome` roster. */
export interface RosterEntry {
  readonly id: string;
  readonly displayName: string;
}

/** Client → server: ask to join a room. */
export interface JoinMessage {
  readonly type: 'join';
  readonly roomCode: string;
  readonly displayName: string;
}

/** Server → client: the join succeeded; here is the roster. */
export interface WelcomeMessage {
  readonly type: 'welcome';
  readonly playerId: string;
  readonly roomCode: string;
  readonly roster: readonly RosterEntry[];
}

/** Client → server: the client-owned avatar state, sent at 20 Hz. */
export interface StateMessage {
  readonly type: 'state';
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  readonly vx: number;
  readonly vy: number;
}

/** One player inside a server snapshot. */
export interface SnapshotPlayer {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
}

/** Server → client: the room state at a tick. */
export interface SnapshotMessage {
  readonly type: 'snapshot';
  readonly tick: number;
  readonly roomCode: string;
  readonly players: readonly SnapshotPlayer[];
}

/** Latency and clock probe. */
export interface PingMessage {
  readonly type: 'ping';
  readonly nonce: number;
}

/** Reply to a ping, echoing its nonce. */
export interface PongMessage {
  readonly type: 'pong';
  readonly nonce: number;
}

/** Server → client: a plain, user-presentable failure. */
export interface ErrorMessage {
  readonly type: 'error';
  readonly code: string;
  readonly message: string;
}

export type ClientMessage = JoinMessage | StateMessage | PingMessage | PongMessage;

export type ServerMessage =
  WelcomeMessage | SnapshotMessage | PingMessage | PongMessage | ErrorMessage;

export type ProtocolMessage = ClientMessage | ServerMessage;

export type ProtocolErrorCode =
  'truncated' | 'unknown_type' | 'version_mismatch' | 'invalid_payload';

/** Why a frame was rejected. Decoding never throws past this boundary. */
export interface ProtocolError {
  readonly code: ProtocolErrorCode;
  readonly message: string;
  readonly receivedVersion?: number;
}

export type DecodeResult =
  | { readonly ok: true; readonly message: ProtocolMessage }
  | { readonly ok: false; readonly error: ProtocolError };
