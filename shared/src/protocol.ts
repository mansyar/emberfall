/**
 * The Emberfall wire protocol. Every network message lives here so the client and
 * server cannot drift apart. Frame layouts are in `codec.ts`.
 */

/**
 * Bump when a frame layout changes; peers on another version are rejected.
 *
 * Tag 12 (`enemyContact`) was added inside v2 as an additive-only message: a v2
 * peer that predates it drops the unknown frame and keeps the room running.
 */
export const PROTOCOL_VERSION = 2;

/** Longest string a frame may carry, in UTF-8 bytes. */
export const MAX_STRING_BYTES = 64;

/** Rooms cap at four players, so no message may carry more entries. */
export const MAX_PLAYERS = 4;

/** The arena caps at six Shades; the frame cap leaves room for eight. */
export const MAX_ENEMIES = 8;

/** Largest frame the decoder will accept, in bytes (snapshots target < 2 KB). */
export const MAX_FRAME_BYTES = 8 * 1024;

/** Player, fire, and enemy health share one wire range. */
export const MAX_HP = 100;

/** One-byte type tags. They are never sent without the version byte before them. */
export const MESSAGE_TAG = {
  join: 1,
  welcome: 2,
  state: 3,
  snapshot: 4,
  ping: 5,
  pong: 6,
  error: 7,
  shot: 8,
  hit: 9,
  shotEvent: 10,
  hitResult: 11,
  enemyContact: 12,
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
  readonly hp: number;
  readonly downed: boolean;
}

/** One player inside a server snapshot. */
export interface SnapshotPlayer {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  readonly hp: number;
  readonly downed: boolean;
  readonly kills: number;
}

/**
 * One enemy inside a server snapshot. Max HP is content-owned, so it never
 * travels; `kind` is the content discriminator (1 = shade).
 */
export interface SnapshotEnemy {
  readonly id: number;
  readonly kind: number;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
}

/** Server → client: the room state at a tick. */
export interface SnapshotMessage {
  readonly type: 'snapshot';
  readonly tick: number;
  readonly roomCode: string;
  readonly fireHp: number;
  readonly fireMaxHp: number;
  readonly ended: boolean;
  readonly players: readonly SnapshotPlayer[];
  readonly enemies: readonly SnapshotEnemy[];
}

/** Client → server: the pistol fired; the server fans it out to the room. */
export interface ShotMessage {
  readonly type: 'shot';
  readonly playerId: string;
  readonly seq: number;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
}

/** Client → server: a locally detected projectile hit, for server validation. */
export interface HitMessage {
  readonly type: 'hit';
  readonly playerId: string;
  readonly enemyId: number;
  readonly seq: number;
  readonly damage: number;
}

/** Server → other clients: a validated shot, so trails appear everywhere. */
export interface ShotEventMessage {
  readonly type: 'shotEvent';
  readonly playerId: string;
  readonly seq: number;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
}

/** Server → client: a Shade's contact hitbox, for the client to resolve locally. */
export interface EnemyContactMessage {
  readonly type: 'enemyContact';
  readonly enemyId: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
}

/** Server → reporting client: the verdict on a hit report. */
export interface HitResultMessage {
  readonly type: 'hitResult';
  readonly seq: number;
  readonly enemyId: number;
  readonly accepted: boolean;
  readonly enemyHp: number;
  readonly killed: boolean;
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

export type ClientMessage =
  JoinMessage | StateMessage | ShotMessage | HitMessage | PingMessage | PongMessage;

export type ServerMessage =
  | WelcomeMessage
  | SnapshotMessage
  | ShotEventMessage
  | HitResultMessage
  | EnemyContactMessage
  | PingMessage
  | PongMessage
  | ErrorMessage;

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
