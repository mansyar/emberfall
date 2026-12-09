/**
 * The Emberfall wire protocol. Every network message lives here so the client and
 * server cannot drift apart. Frame layouts are in `codec.ts`.
 */
import type { Vec2 } from './geometry';

/**
 * Bump when a frame layout changes; peers on another version are rejected.
 *
 * v3 adds night state, carried and dropped embers, enemy projectiles, per-player
 * tags, and the dawn offer/ready/loadout exchange. v4 adds downed bleedout,
 * revive counts, the revive and Help-ping intents, and their server events. v5
 * adds the end-of-run `restart` and `leave` intents and the `runRestarted`
 * broadcast. v6 adds the stoke intent, the dawn-flare broadcast, and the
 * snapshot's flare charge. v7 adds a server timestamp and boss block to the
 * snapshot and the immediate boss-attack event. v8 carries the active weapon's
 * one-byte wire id on shots, shot events, snapshot players, and loadouts. v9
 * carries enemy/boss burning status flags and the `chainArc` event. v10 adds
 * the `slowed` status flag, the `bellPulse` healing event, player `shield` sync,
 * and four-card dawn offers. v11 appends the run-scoped reconnect token to
 * `join` and `welcome`; an absent token is encoded as an empty string, so old
 * peers are rejected with `version_mismatch` rather than misreading frames.
 * v12 adds the explicitly away roster (a trailing snapshot list plus a
 * per-entry flag on welcome rosters) and a fresh reconnect token on
 * `runRestarted`, so a restart re-scopes every seat's token. v13 adds the
 * room-creation difficulty preset (`join`, create-only) and carries the locked
 * preset on `welcome` and `snapshot`. v14 adds the solo `pause` intent
 * (client to server, set semantics) and a trailing `paused` byte on
 * `snapshot`. v15 adds a per-entry flags byte to the snapshot's trailing
 * away list and a host bit to the welcome roster's per-entry flag byte, so
 * an away host is visible to every peer (badge, toast, late joiners).
 * v16 adds the room-creation arena (`join`, create-only) carried as the locked
 * `arenaId` on `welcome` and `snapshot`, a trailing snapshot hazards block, a
 * slowed bit on snapshot players, and a trailing slow duration on enemy
 * contact events (arena hazards, FR-2/FR-8).
 * v17 adds run-history identity: a trailing join identity string (the D103
 * token, distinct from the reconnect token), a trailing snapshot `runId`,
 * and a trailing `runId` on `runRestarted` (run history, FR-2/FR-4).
 * v18 adds the records protocol: `recordsRequest`/`clearStats` client
 * messages carrying the caller's D103 token, answered by `recordsResponse`
 * (capped history + derived bests) and `recordsCleared` (run history,
 * FR-6/FR-7).
 */
export const PROTOCOL_VERSION = 18;

/** Weapon wire ids start at one; zero would mean "no weapon". */
export const MIN_WEAPON_WIRE_ID = 1;

/** Content caps weapon wire ids at one byte. */
export const MAX_WEAPON_WIRE_ID = 0xff;

/** Longest string a frame may carry, in UTF-8 bytes. */
export const MAX_STRING_BYTES = 64;

/** Rooms cap at four players, so no message may carry more entries. */
export const MAX_PLAYERS = 4;

/** The night loop caps live trash at 40 enemies. */
export const MAX_ENEMIES = 40;

/** Dropped embers on the ground cap at 24, so the wire count stays one byte. */
export const MAX_EMBERS = 24;

/** Enemy projectiles in flight cap at 24. */
export const MAX_PROJECTILES = 24;

/** Snapshot hazard telegraphs cap at three (the debris trio or the thin-ice patches). */
export const MAX_SNAPSHOT_HAZARDS = 3;

/** A records response carries at most this many history rows (the server cap). */
export const MAX_RECORDS_RUNS = 20;

/** Largest frame the decoder will accept, in bytes (snapshots target < 2 KB). */
export const MAX_FRAME_BYTES = 8 * 1024;

/** Bit positions in the one-byte enemy/boss status field. Bits 2–7 are reserved. */
export const ENEMY_STATUS_FLAG = {
  burning: 1 << 0,
  slowed: 1 << 1,
} as const;

/**
 * Bit positions in the one-byte snapshot-player flag field. Reusing the downed
 * byte keeps the frame layout (and PROTOCOL_VERSION) unchanged. Bits 4–7 are
 * reserved.
 */
export const SNAPSHOT_PLAYER_FLAG = {
  downed: 1 << 0,
  aura: 1 << 1,
  host: 1 << 2,
  slowed: 1 << 3,
} as const;

/**
 * Bit positions in the one-byte roster flag field (welcome roster entries and
 * the snapshot's trailing away list). Bits 2-7 are reserved.
 */
export const ROSTER_FLAG = {
  away: 1 << 0,
  host: 1 << 1,
} as const;

/** Chain arcs carry at most this many points, including the origin. */
export const MAX_CHAIN_ARC_POINTS = 8;

/**
 * Wire HP ceiling. The base player has 100, and Thicker Cloak can add three
 * 20 HP stacks; 200 leaves headroom without changing the field layout.
 */
export const MAX_HP = 200;

/**
 * Wire HP ceiling for a boss, separate from the player cap: solo and scaled
 * Warden HP is far above 200, but stays well below this bound.
 */
export const MAX_BOSS_HP = 10_000;

/** The unmodified player's max HP; cards raise it, the wire cap must not. */
export const BASE_MAX_HP = 100;

/** Night phases carried by a snapshot; the number is the wire value. */
export const NIGHT_PHASE = {
  night: 0,
  dawn: 1,
  victory: 2,
  defeat: 3,
} as const;

export type NightPhase = (typeof NIGHT_PHASE)[keyof typeof NIGHT_PHASE];

/** Boss life stages carried by a snapshot. */
export const BOSS_PHASE = {
  one: 1,
  two: 2,
} as const;

export type BossPhase = (typeof BOSS_PHASE)[keyof typeof BOSS_PHASE];

/** Boss action state carried by a snapshot. */
export const BOSS_STATE = {
  warning: 0,
  active: 1,
  staggered: 2,
} as const;

export type BossState = (typeof BOSS_STATE)[keyof typeof BOSS_STATE];

/** The attack currently telegraphed by a boss; 0 means no attack. */
export const BOSS_ATTACK_KIND = {
  none: 0,
  bash: 1,
  wall: 2,
  slam: 3,
  summon: 4,
} as const;

export type BossAttackKind = (typeof BOSS_ATTACK_KIND)[keyof typeof BOSS_ATTACK_KIND];

/** Card tags. Other players only learn the tag of a pick, never the card. */
export const CARD_TAG = {
  fire: 1,
  pierce: 2,
  support: 3,
  greed: 4,
} as const;

export type CardTag = (typeof CARD_TAG)[keyof typeof CARD_TAG];

/** Difficulty presets chosen by the room creator at creation (GDD §14.3). */
export const DIFFICULTY_PRESET = {
  ember: 'ember',
  blaze: 'blaze',
  inferno: 'inferno',
} as const;

export type DifficultyPreset = (typeof DIFFICULTY_PRESET)[keyof typeof DIFFICULTY_PRESET];

/** Every valid preset, in picker order. */
export const DIFFICULTY_PRESETS: readonly DifficultyPreset[] = ['ember', 'blaze', 'inferno'];

/** A create with no preset, and any absent welcome/snapshot preset, means Blaze. */
export const DEFAULT_DIFFICULTY_PRESET: DifficultyPreset = DIFFICULTY_PRESET.blaze;

/** The schema/protocol boundary check for an untrusted preset value. */
export function isDifficultyPreset(value: unknown): value is DifficultyPreset {
  return value === 'ember' || value === 'blaze' || value === 'inferno';
}

/** Arenas chosen by the room creator at creation (GDD §17). */
export const ARENA_ID = {
  campsite: 'campsite',
  chapel: 'chapel',
  pond: 'pond',
} as const;

export type ArenaId = (typeof ARENA_ID)[keyof typeof ARENA_ID];

/** Every valid arena, in picker order. */
export const ARENA_IDS: readonly ArenaId[] = ['campsite', 'chapel', 'pond'];

/** A create with no arena, and any absent welcome/snapshot arena, means Campsite. */
export const DEFAULT_ARENA_ID: ArenaId = ARENA_ID.campsite;

/** The schema/protocol boundary check for an untrusted arena value. */
export function isArenaId(value: unknown): value is ArenaId {
  return value === 'campsite' || value === 'chapel' || value === 'pond';
}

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
  pick: 13,
  ready: 14,
  offer: 15,
  loadout: 16,
  revive: 17,
  helpPing: 18,
  revived: 19,
  reviveBurst: 20,
  helpPingEvent: 21,
  restart: 22,
  leave: 23,
  runRestarted: 24,
  stoke: 25,
  flareFired: 26,
  bossAttack: 27,
  chainArc: 28,
  bellPulse: 29,
  pause: 30,
  recordsRequest: 31,
  recordsResponse: 32,
  clearStats: 33,
  recordsCleared: 34,
} as const;

export type MessageTag = (typeof MESSAGE_TAG)[keyof typeof MESSAGE_TAG];

/** A player as listed in a `welcome` roster. */
export interface RosterEntry {
  readonly id: string;
  readonly displayName: string;
  /** True while the seat is inside its server-authoritative reconnect window. */
  readonly away?: boolean;
  /** True when this seat currently holds host. Absent means false. */
  readonly isHost?: boolean;
}

/** Client → server: ask to join a room, or rejoin with a run-scoped token. */
export interface JoinMessage {
  readonly type: 'join';
  readonly roomCode: string;
  readonly displayName: string;
  /** Absent for a new seat; a rejoin supplies the token from its last welcome. */
  readonly token?: string;
  /**
   * Create-only: the creator's difficulty preset. Absent on create defaults to
   * Blaze; present on a join by code (or a rejoin) it is ignored and the room's
   * locked preset wins.
   */
  readonly preset?: DifficultyPreset;
  /**
   * Create-only: the creator's arena. Absent on create defaults to Campsite;
   * present on a join by code (or a rejoin) it is ignored and the room's
   * locked arena wins. An unknown value is treated as absent (Campsite), so
   * a newer client's arena never breaks room creation for older peers.
   */
  readonly arenaId?: ArenaId;
  /**
   * The player's run-history identity (the D103 token from the client). Not
   * the reconnect `token`: this changes only when the player signs in as a
   * different account, and rides new-seat joins only (a rejoin keeps its
   * seat's identity). Absent/empty means the seat is not recorded.
   */
  readonly identityToken?: string;
}

/** Server → client: the join succeeded; here is the roster and a fresh token. */
export interface WelcomeMessage {
  readonly type: 'welcome';
  readonly playerId: string;
  readonly roomCode: string;
  readonly roster: readonly RosterEntry[];
  /** Run-scoped reconnect token; only its SHA-256 hash is kept server-side. */
  readonly token?: string;
  /** The room's locked difficulty preset; the server always sends it (v13). */
  readonly preset?: DifficultyPreset;
  /** The room's locked arena; the server always sends it (v16). */
  readonly arenaId?: ArenaId;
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
  /** Client-reported overshield, 0..MAX_HP. */
  readonly shield: number;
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
  /** Embers carried toward the fire, 0..3. */
  readonly embers: number;
  /** Last picked card tag (0 none, 1 fire, 2 pierce, 3 support, 4 greed). */
  readonly tag: number;
  /** Remaining bleedout in ms; 0 when alive, full 20,000 when freshly downed. */
  readonly bleedoutMs: number;
  /** Revives this player has performed during the run. */
  readonly revives: number;
  /** Active weapon's one-byte content wire id (1 pistol, 2 scatter, 3 needle). */
  readonly weaponId: number;
  /** Server-authoritative overshield, 0..MAX_HP. */
  readonly shield: number;
  /** Whether this player owns Shared Warmth; packed into the downed byte. */
  readonly aura?: boolean;
  /** Whether this player is the room's current host; packed into the downed byte. */
  readonly isHost?: boolean;
  /** Whether an arena-hazard slow currently applies; packed into the flags byte. */
  readonly slowed?: boolean;
}

/**
 * One enemy inside a server snapshot. `maxHp` is the night/player-scaled value
 * the server spawned, so the client can draw the HP bar at the right ratio;
 * `kind` is the content discriminator (1 = shade).
 */
export interface SnapshotEnemy {
  readonly id: number;
  readonly kind: number;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly maxHp: number;
  /** Whether this enemy is currently taking burn damage. */
  readonly burning: boolean;
  /** Whether this enemy is currently slowed (the Dawn Bell purple flame). */
  readonly slowed: boolean;
}

/** One ember lying on the ground, waiting to be picked up. */
export interface SnapshotEmber {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/** One enemy projectile in flight (a Spitter glob in M1b). */
export interface SnapshotProjectile {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * The boss block of a server snapshot. `id` is the runtime wire id used by
 * the hit path; `kind` is the content discriminator (6 = Warden). Timer
 * fields are remaining milliseconds, not wall-clock times.
 * The attack event carries the absolute server timestamps.
 */
export interface SnapshotBoss {
  readonly id: number;
  readonly kind: number;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: BossPhase;
  readonly state: BossState;
  readonly shieldUp: boolean;
  readonly weakPointMs: number;
  readonly enrageMs: number;
  readonly warningMs: number;
  readonly attackKind: BossAttackKind;
  readonly attackImpactMs: number;
  /** Whether the boss is currently taking burn damage. */
  readonly burning: boolean;
  /** Whether the boss is currently slowed (the Dawn Bell purple flame). */
  readonly slowed: boolean;
}

/** Server → client: the arc drawn when a chain weapon jumps between targets. */
export interface ChainArcMessage {
  readonly type: 'chainArc';
  readonly playerId: string;
  readonly seq: number;
  /** Polyline points in world space; the first one is the primary target's position. */
  readonly points: readonly Vec2[];
}

/**
 * Server → client: the Dawn Bell's pulse, used to draw the expanding ring and
 * apply the server-authoritative heal locally without guessing its radius.
 */
export interface BellPulseMessage {
  readonly type: 'bellPulse';
  readonly playerId: string;
  readonly seq: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly healAmount: number;
}

/** Arena hazard kinds carried by a snapshot telegraph. */
export const SNAPSHOT_HAZARD_KIND = {
  debris: 'debris',
  thinIce: 'thinIce',
} as const;

export type SnapshotHazardKind = (typeof SNAPSHOT_HAZARD_KIND)[keyof typeof SNAPSHOT_HAZARD_KIND];

/** Hazard telegraph phases: debris warning, thin-ice cracking, thin ice open. */
export const SNAPSHOT_HAZARD_PHASE = {
  telegraph: 'telegraph',
  crack: 'crack',
  open: 'open',
} as const;

export type SnapshotHazardPhase =
  (typeof SNAPSHOT_HAZARD_PHASE)[keyof typeof SNAPSHOT_HAZARD_PHASE];

/** One live arena-hazard telegraph inside a snapshot. */
export interface SnapshotHazard {
  readonly kind: SnapshotHazardKind;
  readonly xPx: number;
  readonly yPx: number;
  readonly radiusPx: number;
  readonly phase: SnapshotHazardPhase;
  /** Milliseconds until the telegraph phase ends (strike, opening, or closing). */
  readonly phaseRemainingMs: number;
}

/** Server → client: the room state at a tick. */
export interface SnapshotMessage {
  readonly type: 'snapshot';
  readonly tick: number;
  /** Server clock in ms, so attack events can be placed against interpolation. */
  readonly serverTimeMs: number;
  readonly roomCode: string;
  readonly night: number;
  readonly phase: number;
  readonly remainingMs: number;
  readonly lightRadius: number;
  /** Current dawn-flare charge, 0..100. */
  readonly flareCharge: number;
  readonly fireHp: number;
  readonly fireMaxHp: number;
  readonly ended: boolean;
  readonly players: readonly SnapshotPlayer[];
  readonly embers: readonly SnapshotEmber[];
  readonly enemies: readonly SnapshotEnemy[];
  readonly projectiles: readonly SnapshotProjectile[];
  readonly boss: SnapshotBoss | null;
  /** Seats inside their reconnect window: held, out of play, and still rostered. */
  readonly away?: readonly RosterEntry[];
  /** The room's locked difficulty preset; the server always sends it (v13). */
  readonly preset?: DifficultyPreset;
  /**
   * True while the server sim is frozen by the solo pause gate (v14). The byte
   * is always on the wire; decoding a false byte omits the field, so fixtures
   * that never pause stay unchanged.
   */
  readonly paused?: boolean;
  /** The room's locked arena; the server always sends it (v16). */
  readonly arenaId?: ArenaId;
  /**
   * Live arena-hazard telegraphs (at most three). Omitted when no hazard is
   * telegraphing or open, so campsite snapshots stay unchanged apart from the
   * arena byte.
   */
  readonly hazards?: readonly SnapshotHazard[];
  /**
   * The server-minted identity of the current run (v17). The server always
   * sends it when a store is configured; decoding an empty string omits the
   * field, so tokenless/dev fixtures stay unchanged.
   */
  readonly runId?: string;
}

/** Client → server: the active weapon fired; the server fans it out to the room. */
export interface ShotMessage {
  readonly type: 'shot';
  readonly playerId: string;
  readonly seq: number;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  /** One-byte content wire id of the weapon that fired. */
  readonly weaponId: number;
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
  /** One-byte content wire id of the weapon that fired. */
  readonly weaponId: number;
}

/** Server → client: a Shade's contact hitbox, for the client to resolve locally. */
export interface EnemyContactMessage {
  readonly type: 'enemyContact';
  readonly enemyId: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
  /** Hazard slow (ms) to apply when the hit resolves; absent means no slow. */
  readonly slowMs?: number;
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

/** One card in a private dawn offer, with the player's current stacks. */
export interface CardOffer {
  readonly cardId: string;
  readonly tag: number;
  readonly stacks: number;
}

/** Server → client: this player's private dawn offer. */
export interface OfferMessage {
  readonly type: 'offer';
  readonly cards: readonly CardOffer[];
  readonly catchUp: number;
  readonly expiresInMs: number;
}

/** One owned card and its stack count in a private loadout. */
export interface LoadoutCard {
  readonly cardId: string;
  readonly stacks: number;
}

/** Server → client: this player's private loadout, after a pick. */
export interface LoadoutMessage {
  readonly type: 'loadout';
  readonly playerId: string;
  /** One-byte content wire id of the player's active weapon. */
  readonly weaponId: number;
  readonly cards: readonly LoadoutCard[];
}

/** Client → server: choose one card from the private offer. */
export interface PickMessage {
  readonly type: 'pick';
  readonly playerId: string;
  readonly cardId: string;
}

/** Client → server: this player is ready to skip the rest of dawn. */
export interface ReadyMessage {
  readonly type: 'ready';
  readonly playerId: string;
  readonly ready: boolean;
}

/** Client → server: hold-E revive intent aimed at a downed ally. */
export interface ReviveMessage {
  readonly type: 'revive';
  readonly targetId: string;
}

/** Client → server: a downed player's Help ping; it carries no payload. */
export interface HelpPingMessage {
  readonly type: 'helpPing';
}

/** Server → revived client: you are back on your feet with this much HP. */
export interface RevivedMessage {
  readonly type: 'revived';
  readonly byId: string;
  readonly byName: string;
  readonly hp: number;
  /** Server-authoritative overshield granted to the revived player. */
  readonly shield: number;
}

/** Server → everyone: a revive completed, so the burst can be drawn. */
export interface ReviveBurstMessage {
  readonly type: 'reviveBurst';
  readonly byId: string;
  readonly targetId: string;
  /** Server-authoritative overshield granted to the revived player. */
  readonly shield: number;
}

/** Server → everyone: a downed player's world-anchored Help ping. */
export interface HelpPingEventMessage {
  readonly type: 'helpPingEvent';
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
}

/** Client → server: a stoke session started or ended. */
export interface StokeMessage {
  readonly type: 'stoke';
  readonly phase: 'start' | 'stop';
  /** Charge earned in this session, 0..100; always 0 on start. */
  readonly charge: number;
}

/** Server → everyone: the dawn flare resolved. */
export interface FlareFiredMessage {
  readonly type: 'flareFired';
  readonly charge: number;
  /** 0 = trash only, 1 = + Shade/Cinder, 2 = + Brute. */
  readonly tier: number;
  readonly cleared: number;
  readonly emberHeal: number;
}

/**
 * Server → everyone: a boss attack started. Sent immediately at start, with
 * server timestamps, so telegraphs are not delayed by snapshot interpolation.
 */
export interface BossAttackMessage {
  readonly type: 'bossAttack';
  readonly attackId: number;
  readonly attackKind: BossAttackKind;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly startedAtMs: number;
  readonly impactAtMs: number;
  readonly radius: number;
  readonly arcDeg: number;
  readonly damage: number;
  readonly fireDamage: number;
  readonly knockback: number;
}

/** Client → server: restart the finished run with the same room and roster. */
export interface RestartMessage {
  readonly type: 'restart';
}

/** Client → server: leave the room and return to the lobby. */
export interface LeaveMessage {
  readonly type: 'leave';
}

/**
 * Client → server: solo pause intent (v14). Set semantics: `paused` states the
 * desired state, never a toggle. The server accepts it only with exactly one
 * active player; in co-op the request is ignored and the sim keeps running.
 */
export interface PauseMessage {
  readonly type: 'pause';
  readonly paused: boolean;
}

/**
 * Client → server: fetch the identity token's own run history (v18, FR-6).
 * The token is the caller's D103 identity (the same bearer value a join may
 * carry), never a reconnect token; the server scopes strictly to it and
 * answers an unknown token with empty history, not an error.
 */
export interface RecordsRequestMessage {
  readonly type: 'recordsRequest';
  readonly identityToken: string;
}

/** One history row in a records response: the run plus the caller's counters. */
export interface RecordsRun {
  readonly runId: string;
  /** ISO timestamp of the ending. */
  readonly endedAt: string;
  readonly outcome: 'victory' | 'defeat';
  readonly difficulty: string;
  readonly arena: string;
  readonly nightsReached: number;
  readonly durationS: number;
  readonly seed: string;
  readonly kills: number;
  readonly revives: number;
  readonly damage: number;
  readonly downs: number;
}

/** Personal bests derived over all of the caller's rows (v18, FR-6). */
export interface RecordsBests {
  readonly bestNight: number;
  readonly mostRevives: number;
  /** Shortest victory in seconds; null when the caller has no victory. */
  readonly fastestVictoryS: number | null;
  readonly totalRuns: number;
}

/** Server → client: the caller's capped newest-first history plus bests. */
export interface RecordsResponseMessage {
  readonly type: 'recordsResponse';
  readonly runs: readonly RecordsRun[];
  readonly bests: RecordsBests;
}

/** Client → server: erase the identity token's footprint (v18, FR-7). */
export interface ClearStatsMessage {
  readonly type: 'clearStats';
  readonly identityToken: string;
}

/** Server → client: the clear-stats request was applied (v18, FR-7). */
export interface RecordsClearedMessage {
  readonly type: 'recordsCleared';
}

/** Server → everyone in the room: the run is back at night one. */
export interface RunRestartedMessage {
  readonly type: 'runRestarted';
  /** The recipient seat's fresh reconnect token; absent encodes as empty. */
  readonly token?: string;
  /** The fresh run's identity (v17); absent encodes as empty/unrecorded. */
  readonly runId?: string;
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
  | JoinMessage
  | StateMessage
  | ShotMessage
  | HitMessage
  | PickMessage
  | ReadyMessage
  | ReviveMessage
  | HelpPingMessage
  | StokeMessage
  | RestartMessage
  | LeaveMessage
  | PauseMessage
  | RecordsRequestMessage
  | ClearStatsMessage
  | PingMessage
  | PongMessage;

export type ServerMessage =
  | WelcomeMessage
  | SnapshotMessage
  | ShotEventMessage
  | HitResultMessage
  | EnemyContactMessage
  | OfferMessage
  | LoadoutMessage
  | RevivedMessage
  | ReviveBurstMessage
  | HelpPingEventMessage
  | FlareFiredMessage
  | BossAttackMessage
  | ChainArcMessage
  | BellPulseMessage
  | RunRestartedMessage
  | RecordsResponseMessage
  | RecordsClearedMessage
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
