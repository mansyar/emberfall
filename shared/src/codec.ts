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
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  DEFAULT_ARENA_ID,
  DEFAULT_DIFFICULTY_PRESET,
  ENEMY_STATUS_FLAG,
  MAX_BOSS_HP,
  MAX_CHAIN_ARC_POINTS,
  MAX_EMBERS,
  MAX_ENEMIES,
  MAX_FRAME_BYTES,
  MAX_HP,
  MAX_PLAYERS,
  MAX_PROJECTILES,
  MAX_RECORDS_RUNS,
  MAX_SNAPSHOT_HAZARDS,
  MAX_STRING_BYTES,
  MAX_WEAPON_WIRE_ID,
  MESSAGE_TAG,
  MIN_WEAPON_WIRE_ID,
  PROTOCOL_VERSION,
  ROSTER_FLAG,
  isArenaId,
  isDifficultyPreset,
  SNAPSHOT_PLAYER_FLAG,
  SNAPSHOT_HAZARD_KIND,
  SNAPSHOT_HAZARD_PHASE,
  type ArenaId,
  type BossPhase,
  type BossState,
  type BossAttackKind,
  type CardOffer,
  type DifficultyPreset,
  type ChainArcMessage,
  type DecodeResult,
  type LoadoutCard,
  type ProtocolErrorCode,
  type RecordsRun,
  type ProtocolMessage,
  type RosterEntry,
  type SnapshotBoss,
  type SnapshotEmber,
  type SnapshotEnemy,
  type SnapshotHazard,
  type SnapshotHazardKind,
  type SnapshotHazardPhase,
  type SnapshotPlayer,
  type SnapshotProjectile,
} from './protocol';
import type { Vec2 } from './geometry';

const LENGTH_PREFIX_BYTES = 4;
const VERSION_BYTES = 1;
const TAG_BYTES = 1;
const HEADER_BYTES = LENGTH_PREFIX_BYTES + VERSION_BYTES + TAG_BYTES;
const MAX_UINT32 = 0xffffffff;
const MAX_UINT16 = 0xffff;
const MAX_NIGHT = 10;
const MAX_PHASE = 3;
const MAX_TAG = 4;
const MAX_CARRIED_EMBERS = 3;
const MAX_OFFER_CARDS = 4;
const MAX_LOADOUT_CARDS = 32;
const MAX_CATCH_UP = 3;
const MAX_CHARGE = 100;
const MAX_FLARE_TIER = 2;
const MAX_STOKE_PHASE = 1;
/** A scaled enemy max is a float32 in `(0, 10000]`; base HP is far below this. */
const MAX_ENEMY_MAX_HP = 10_000;
const MAX_BOSS_PHASE = 2;
const MAX_BOSS_STATE = 2;
const MAX_BOSS_ATTACK_KIND = 4;
const MAX_ATTACK_ARC_DEG = 360;
/**
 * Snapshot boss block after the presence byte: id, kind, x, y, hp, maxHp,
 * phase, state, shield, status flags, three u32 timers, attack kind and impact
 * timer.
 */
const BOSS_BLOCK_BYTES = 2 + 1 + 4 * 4 + 1 + 1 + 1 + 1 + 4 * 3 + 1 + 4;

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

/** Wire preset byte: 0 absent (join only), then 1/2/3 for ember/blaze/inferno. */
const PRESET_BYTE: Readonly<Record<DifficultyPreset, number>> = {
  ember: 1,
  blaze: 2,
  inferno: 3,
};

function presetByte(preset: DifficultyPreset | undefined, field: string): number {
  if (preset === undefined) {
    throw new Error(`${field} preset must be a known difficulty preset`);
  }
  if (!isDifficultyPreset(preset)) {
    throw new Error(`${field} preset must be ember, blaze, or inferno, received ${String(preset)}`);
  }
  return PRESET_BYTE[preset];
}

/** Encodes an optional welcome/snapshot preset; absent means Blaze (v13 default). */
function lockedPresetByte(preset: DifficultyPreset | undefined): number {
  return presetByte(preset ?? DEFAULT_DIFFICULTY_PRESET, 'locked');
}

/** Wire arena byte: 0 absent (join only), then 1/2/3 for campsite/chapel/pond. */
const ARENA_BYTE: Readonly<Record<ArenaId, number>> = {
  campsite: 1,
  chapel: 2,
  pond: 3,
};

function arenaByte(arenaId: ArenaId | undefined, field: string): number {
  if (arenaId === undefined) {
    throw new Error(`${field} arena must be a known arena`);
  }
  if (!isArenaId(arenaId)) {
    throw new Error(
      `${field} arena must be campsite, chapel, or pond, received ${String(arenaId)}`,
    );
  }
  return ARENA_BYTE[arenaId];
}

/** Encodes an optional welcome/snapshot arena; absent means Campsite (v16 default). */
function lockedArenaByte(arenaId: ArenaId | undefined): number {
  return arenaByte(arenaId ?? DEFAULT_ARENA_ID, 'locked');
}

/**
 * Encodes the create-only join arena. Unlike the preset byte, an unknown
 * value here reads as absent (a newer client's arena must not break room
 * creation), so it encodes as 0 and the server defaults to Campsite.
 */
function joinArenaByte(arenaId: ArenaId | undefined): number {
  if (arenaId === undefined || !isArenaId(arenaId)) {
    return 0;
  }
  return ARENA_BYTE[arenaId];
}

/** Wire hazard bytes: kind 1 debris / 2 thin ice; phase 1 telegraph, 2 crack, 3 open. */
const HAZARD_KIND_BYTE: Readonly<Record<SnapshotHazardKind, number>> = {
  [SNAPSHOT_HAZARD_KIND.debris]: 1,
  [SNAPSHOT_HAZARD_KIND.thinIce]: 2,
};

const HAZARD_PHASE_BYTE: Readonly<Record<SnapshotHazardPhase, number>> = {
  [SNAPSHOT_HAZARD_PHASE.telegraph]: 1,
  [SNAPSHOT_HAZARD_PHASE.crack]: 2,
  [SNAPSHOT_HAZARD_PHASE.open]: 3,
};

/** Wire outcome byte: 0 defeat, 1 victory (records history, v18). */
function outcomeByte(outcome: RecordsRun['outcome'], field: string): number {
  if (outcome !== 'victory' && outcome !== 'defeat') {
    throw new Error(`${field} outcome must be victory or defeat, received ${String(outcome)}`);
  }
  return outcome === 'victory' ? 1 : 0;
}

/** Bytes per snapshot hazard entry: kind, phase, x, y, radius, phaseRemainingMs. */
const HAZARD_ENTRY_BYTES = 1 + 1 + 4 + 4 + 4 + 4;

function hazardKindByte(kind: SnapshotHazardKind, field: string): number {
  if (kind !== SNAPSHOT_HAZARD_KIND.debris && kind !== SNAPSHOT_HAZARD_KIND.thinIce) {
    throw new Error(`${field} hazard kind must be debris or thinIce, received ${String(kind)}`);
  }
  return HAZARD_KIND_BYTE[kind];
}

function hazardPhaseByte(phase: SnapshotHazardPhase, field: string): number {
  if (
    phase !== SNAPSHOT_HAZARD_PHASE.telegraph &&
    phase !== SNAPSHOT_HAZARD_PHASE.crack &&
    phase !== SNAPSHOT_HAZARD_PHASE.open
  ) {
    throw new Error(
      `${field} hazard phase must be telegraph, crack, or open, received ${String(phase)}`,
    );
  }
  return HAZARD_PHASE_BYTE[phase];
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

function assertPositive(value: number, field: string): void {
  assertFinite(value, field);
  if (value <= 0) {
    throw new Error(`${field} must be positive, received ${String(value)}`);
  }
}

function assertEnemyHp(value: number, field: string): void {
  assertFinite(value, field);
  if (value < 0 || value > MAX_ENEMY_MAX_HP) {
    throw new Error(
      `${field} must be between 0 and ${MAX_ENEMY_MAX_HP}, received ${String(value)}`,
    );
  }
}

function assertEnemyMaxHp(value: number, field: string): void {
  assertPositive(value, field);
  if (value > MAX_ENEMY_MAX_HP) {
    throw new Error(`${field} must be at most ${MAX_ENEMY_MAX_HP}, received ${String(value)}`);
  }
}

function assertBossHp(value: number, field: string): void {
  assertFinite(value, field);
  if (value < 0 || value > MAX_BOSS_HP) {
    throw new Error(`${field} must be between 0 and ${MAX_BOSS_HP}, received ${String(value)}`);
  }
}

function assertBossMaxHp(value: number, field: string): void {
  assertPositive(value, field);
  if (value > MAX_BOSS_HP) {
    throw new Error(`${field} must be at most ${MAX_BOSS_HP}, received ${String(value)}`);
  }
}

function assertUint8(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new Error(`${field} must be a uint8, received ${String(value)}`);
  }
}

function assertWeaponId(value: number, field: string): void {
  assertIntInRange(value, MIN_WEAPON_WIRE_ID, MAX_WEAPON_WIRE_ID, field);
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

function assertIntInRange(value: number, min: number, max: number, field: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(
      `${field} must be an integer between ${min} and ${max}, received ${String(value)}`,
    );
  }
}

function assertCardId(value: string, field: string): number {
  const length = stringByteLength(value, field);
  if (length === 0) {
    throw new Error(`${field} must not be empty`);
  }
  return length;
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

function assertEmberCount(count: number): void {
  if (count > MAX_EMBERS) {
    throw new Error(`Ember count ${count} exceeds the cap of ${MAX_EMBERS}`);
  }
}

function assertProjectileCount(count: number): void {
  if (count > MAX_PROJECTILES) {
    throw new Error(`Projectile count ${count} exceeds the cap of ${MAX_PROJECTILES}`);
  }
}

function assertRecordsRunCount(count: number): void {
  if (count > MAX_RECORDS_RUNS) {
    throw new Error(`Records run count ${count} exceeds the cap of ${MAX_RECORDS_RUNS}`);
  }
}

function assertHazardCount(count: number): void {
  if (count > MAX_SNAPSHOT_HAZARDS) {
    throw new Error(`Hazard count ${count} exceeds the cap of ${MAX_SNAPSHOT_HAZARDS}`);
  }
}

function assertOfferCardCount(count: number): void {
  if (count < 1 || count > MAX_OFFER_CARDS) {
    throw new Error(`An offer carries 1 to ${MAX_OFFER_CARDS} cards, received ${count}`);
  }
}

function assertLoadoutCardCount(count: number): void {
  if (count > MAX_LOADOUT_CARDS) {
    throw new Error(`A loadout carries at most ${MAX_LOADOUT_CARDS} cards, received ${count}`);
  }
}

/** A chain arc is a polyline: an origin plus at least one hop. */
function assertChainArcPoints(points: readonly Vec2[]): void {
  if (points.length < 2 || points.length > MAX_CHAIN_ARC_POINTS) {
    throw new Error(
      `A chain arc carries 2 to ${MAX_CHAIN_ARC_POINTS} points, received ${points.length}`,
    );
  }
  for (const point of points) {
    assertFinite(point.x, 'chain arc point x');
    assertFinite(point.y, 'chain arc point y');
  }
}

function payloadByteLength(message: ProtocolMessage): number {
  switch (message.type) {
    case 'join':
      return (
        stringByteLength(message.roomCode, 'roomCode') +
        2 +
        stringByteLength(message.displayName, 'displayName') +
        2 +
        stringByteLength(message.token ?? '', 'token') +
        2 +
        1 + // create-only preset byte (0 absent)
        1 + // create-only arena byte (0 absent)
        stringByteLength(message.identityToken ?? '', 'identityToken') +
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
        size += 1; // roster flags (away + host)
      }
      size += stringByteLength(message.token ?? '', 'token') + 2;
      size += 1; // locked preset
      size += 1; // locked arena (v16)
      return size;
    }
    case 'state':
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 * 6 + 1 + 1;
    case 'snapshot': {
      assertPlayerCount(message.players.length);
      assertEnemyCount(message.enemies.length);
      assertEmberCount(message.embers.length);
      assertProjectileCount(message.projectiles.length);
      let size = 4 + 4; // tick and serverTimeMs
      size += stringByteLength(message.roomCode, 'roomCode') + 2;
      size += 2 + 1 + 4;
      size += 4 + 4 + 4 + 1;
      size += 1 + 1;
      for (const player of message.players) {
        size += stringByteLength(player.id, 'player id') + 2;
        size += 4 * 4;
        size += 1 + 2 + 1 + 1 + 2 + 1;
        size += stringByteLength(player.name, 'player name') + 2;
        size += 1; // weapon id
        size += 1; // shield
      }
      size += 1;
      size += message.embers.length * (2 + 4 * 2);
      size += 1;
      size += message.enemies.length * (2 + 1 + 4 * 4 + 1);
      size += 1;
      size += message.projectiles.length * (2 + 4 * 3);
      size += 1 + (message.boss === null ? 0 : BOSS_BLOCK_BYTES);
      const away = message.away ?? [];
      assertPlayerCount(away.length);
      size += 1;
      for (const entry of away) {
        size += stringByteLength(entry.id, 'away id') + 2;
        size += stringByteLength(entry.displayName, 'away displayName') + 2;
        size += 1; // away flags (away + host)
      }
      size += 1; // locked preset
      size += 1; // paused (v14, always on the wire)
      size += 1; // locked arena (v16)
      const hazards = message.hazards ?? [];
      assertHazardCount(hazards.length);
      size += 1; // hazard count (v16)
      size += hazards.length * HAZARD_ENTRY_BYTES;
      size += stringByteLength(message.runId ?? '', 'runId') + 2; // run identity (v17)
      return size;
    }
    case 'bossAttack':
      return 2 + 1 + 4 * 3 + 4 * 2 + 4 * 5;
    case 'chainArc': {
      assertChainArcPoints(message.points);
      return (
        stringByteLength(message.playerId, 'playerId') + 2 + 4 + 1 + message.points.length * 4 * 2
      );
    }
    case 'bellPulse':
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 + 4 * 4;
    case 'shot':
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 + 4 * 3 + 1;
    case 'hit':
      return stringByteLength(message.playerId, 'playerId') + 2 + 2 + 4 + 4;
    case 'shotEvent':
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 + 4 * 3 + 1;
    case 'hitResult':
      return 4 + 2 + 1 + 4 + 1;
    case 'enemyContact':
      return 2 + 4 * 4 + 4; // trailing slowMs (v16; 0 means no slow)
    case 'pick':
      return (
        stringByteLength(message.playerId, 'playerId') +
        2 +
        assertCardId(message.cardId, 'cardId') +
        2
      );
    case 'ready':
      return stringByteLength(message.playerId, 'playerId') + 2 + 1;
    case 'offer': {
      assertOfferCardCount(message.cards.length);
      let size = 1;
      for (const card of message.cards) {
        size += assertCardId(card.cardId, 'offer cardId') + 2;
        size += 1 + 1;
      }
      size += 1 + 4;
      return size;
    }
    case 'loadout': {
      assertLoadoutCardCount(message.cards.length);
      let size = stringByteLength(message.playerId, 'playerId') + 2 + 1;
      for (const card of message.cards) {
        size += assertCardId(card.cardId, 'loadout cardId') + 2;
        size += 1;
      }
      size += 1; // weapon id
      return size;
    }
    case 'ping':
    case 'pong':
      return 4;
    case 'revive':
      return stringByteLength(message.targetId, 'targetId') + 2;
    case 'helpPing':
      return 0;
    case 'restart':
    case 'leave':
      return 0;
    case 'runRestarted':
      return (
        stringByteLength(message.token ?? '', 'token') +
        2 +
        stringByteLength(message.runId ?? '', 'runId') +
        2
      );
    case 'revived':
      return (
        stringByteLength(message.byId, 'byId') +
        2 +
        stringByteLength(message.byName, 'byName') +
        2 +
        4 +
        1
      );
    case 'reviveBurst':
      return (
        stringByteLength(message.byId, 'byId') +
        2 +
        stringByteLength(message.targetId, 'targetId') +
        2 +
        1
      );
    case 'helpPingEvent':
      return stringByteLength(message.playerId, 'playerId') + 2 + 4 * 2;
    case 'stoke':
      return 2;
    case 'pause':
      return 1;
    case 'recordsRequest':
    case 'clearStats':
      return stringByteLength(message.identityToken, 'identityToken') + 2;
    case 'recordsCleared':
      return 0;
    case 'recordsResponse': {
      assertRecordsRunCount(message.runs.length);
      let size = 1; // run count
      for (const run of message.runs) {
        size += stringByteLength(run.runId, 'runId') + 2;
        size += stringByteLength(run.endedAt, 'endedAt') + 2;
        size += 1; // outcome
        size += stringByteLength(run.difficulty, 'difficulty') + 2;
        size += stringByteLength(run.arena, 'arena') + 2;
        assertUint16(run.nightsReached, 'nightsReached');
        size += 2;
        assertUint32(run.durationS, 'durationS');
        size += 4;
        size += stringByteLength(run.seed, 'seed') + 2;
        assertUint32(run.kills, 'kills');
        size += 4;
        assertUint16(run.revives, 'revives');
        size += 2;
        assertUint32(run.damage, 'damage');
        size += 4;
        assertUint16(run.downs, 'downs');
        size += 2;
      }
      assertUint16(message.bests.bestNight, 'bestNight');
      size += 2;
      assertUint16(message.bests.mostRevives, 'mostRevives');
      size += 2;
      size += 1; // fastest-victory presence byte
      if (message.bests.fastestVictoryS !== null) {
        assertUint32(message.bests.fastestVictoryS, 'fastestVictoryS');
        size += 4;
      }
      assertUint32(message.bests.totalRuns, 'totalRuns');
      size += 4;
      return size;
    }
    case 'flareFired':
      return 1 + 1 + 2 + 1;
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

function writeBoss(writer: Writer, boss: SnapshotBoss): void {
  writer.u16(boss.id);
  writer.u8(boss.kind);
  writer.f32(boss.x);
  writer.f32(boss.y);
  writer.f32(boss.hp);
  writer.f32(boss.maxHp);
  writer.u8(boss.phase);
  writer.u8(boss.state);
  writer.u8(boss.shieldUp ? 1 : 0);
  writer.u8(
    (boss.burning ? ENEMY_STATUS_FLAG.burning : 0) | (boss.slowed ? ENEMY_STATUS_FLAG.slowed : 0),
  );
  writer.u32(boss.weakPointMs);
  writer.u32(boss.enrageMs);
  writer.u32(boss.warningMs);
  writer.u8(boss.attackKind);
  writer.u32(boss.attackImpactMs);
}

function writePayload(writer: Writer, message: ProtocolMessage): void {
  switch (message.type) {
    case 'join':
      writer.string(message.roomCode);
      writer.string(message.displayName);
      writer.string(message.token ?? '');
      writer.u8(message.preset === undefined ? 0 : presetByte(message.preset, 'join'));
      writer.u8(joinArenaByte(message.arenaId));
      writer.string(message.identityToken ?? '');
      return;
    case 'welcome':
      writer.string(message.playerId);
      writer.string(message.roomCode);
      writer.u8(message.roster.length);
      for (const entry of message.roster) {
        writer.string(entry.id);
        writer.string(entry.displayName);
        writer.u8(
          (entry.away === true ? ROSTER_FLAG.away : 0) |
            (entry.isHost === true ? ROSTER_FLAG.host : 0),
        );
      }
      writer.string(message.token ?? '');
      writer.u8(lockedPresetByte(message.preset));
      writer.u8(lockedArenaByte(message.arenaId));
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
      writer.u8(message.shield);
      return;
    case 'snapshot':
      writer.u32(message.tick);
      writer.u32(message.serverTimeMs);
      writer.string(message.roomCode);
      writer.u16(message.night);
      writer.u8(message.phase);
      writer.u32(message.remainingMs);
      writer.f32(message.fireHp);
      writer.f32(message.fireMaxHp);
      writer.f32(message.lightRadius);
      writer.u8(message.flareCharge);
      writer.u8(message.ended ? 1 : 0);
      writer.u8(message.players.length);
      for (const player of message.players) {
        writer.string(player.id);
        writer.f32(player.x);
        writer.f32(player.y);
        writer.f32(player.aim);
        writer.f32(player.hp);
        writer.u8(
          (player.downed ? SNAPSHOT_PLAYER_FLAG.downed : 0) |
            (player.aura === true ? SNAPSHOT_PLAYER_FLAG.aura : 0) |
            (player.isHost === true ? SNAPSHOT_PLAYER_FLAG.host : 0) |
            (player.slowed === true ? SNAPSHOT_PLAYER_FLAG.slowed : 0),
        );
        writer.u16(player.kills);
        writer.u8(player.embers);
        writer.u8(player.tag);
        writer.u16(player.bleedoutMs);
        writer.u8(player.revives);
        writer.string(player.name);
        writer.u8(player.weaponId);
        writer.u8(player.shield);
      }
      writer.u8(message.embers.length);
      for (const ember of message.embers) {
        writer.u16(ember.id);
        writer.f32(ember.x);
        writer.f32(ember.y);
      }
      writer.u8(message.enemies.length);
      for (const enemy of message.enemies) {
        writer.u16(enemy.id);
        writer.u8(enemy.kind);
        writer.f32(enemy.x);
        writer.f32(enemy.y);
        writer.f32(enemy.hp);
        writer.f32(enemy.maxHp);
        writer.u8(
          (enemy.burning ? ENEMY_STATUS_FLAG.burning : 0) |
            (enemy.slowed ? ENEMY_STATUS_FLAG.slowed : 0),
        );
      }
      writer.u8(message.projectiles.length);
      for (const projectile of message.projectiles) {
        writer.u16(projectile.id);
        writer.f32(projectile.x);
        writer.f32(projectile.y);
        writer.f32(projectile.radius);
      }
      writer.u8(message.boss === null ? 0 : 1);
      if (message.boss !== null) {
        writeBoss(writer, message.boss);
      }
      writer.u8((message.away ?? []).length);
      for (const entry of message.away ?? []) {
        writer.string(entry.id);
        writer.string(entry.displayName);
        writer.u8(ROSTER_FLAG.away | (entry.isHost === true ? ROSTER_FLAG.host : 0));
      }
      writer.u8(lockedPresetByte(message.preset));
      writer.u8(message.paused === true ? 1 : 0);
      writer.u8(lockedArenaByte(message.arenaId));
      writer.u8((message.hazards ?? []).length);
      for (const hazard of message.hazards ?? []) {
        writer.u8(hazardKindByte(hazard.kind, 'snapshot hazard'));
        writer.u8(hazardPhaseByte(hazard.phase, 'snapshot hazard'));
        writer.f32(hazard.xPx);
        writer.f32(hazard.yPx);
        writer.f32(hazard.radiusPx);
        writer.u32(hazard.phaseRemainingMs);
      }
      writer.string(message.runId ?? '');
      return;
    case 'bossAttack':
      writer.u16(message.attackId);
      writer.u8(message.attackKind);
      writer.f32(message.x);
      writer.f32(message.y);
      writer.f32(message.angle);
      writer.u32(message.startedAtMs);
      writer.u32(message.impactAtMs);
      writer.f32(message.radius);
      writer.f32(message.arcDeg);
      writer.f32(message.damage);
      writer.f32(message.fireDamage);
      writer.f32(message.knockback);
      return;
    case 'chainArc':
      writer.string(message.playerId);
      writer.u32(message.seq);
      writer.u8(message.points.length);
      for (const point of message.points) {
        writer.f32(point.x);
        writer.f32(point.y);
      }
      return;
    case 'bellPulse':
      writer.string(message.playerId);
      writer.u32(message.seq);
      writer.f32(message.x);
      writer.f32(message.y);
      writer.f32(message.radius);
      writer.f32(message.healAmount);
      return;
    case 'shot':
      writer.string(message.playerId);
      writer.u32(message.seq);
      writer.f32(message.x);
      writer.f32(message.y);
      writer.f32(message.aim);
      writer.u8(message.weaponId);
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
      writer.u8(message.weaponId);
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
      writer.u32(message.slowMs ?? 0);
      return;
    case 'pick':
      writer.string(message.playerId);
      writer.string(message.cardId);
      return;
    case 'ready':
      writer.string(message.playerId);
      writer.u8(message.ready ? 1 : 0);
      return;
    case 'offer':
      writer.u8(message.cards.length);
      for (const card of message.cards) {
        writer.string(card.cardId);
        writer.u8(card.tag);
        writer.u8(card.stacks);
      }
      writer.u8(message.catchUp);
      writer.u32(message.expiresInMs);
      return;
    case 'loadout':
      writer.string(message.playerId);
      writer.u8(message.cards.length);
      for (const card of message.cards) {
        writer.string(card.cardId);
        writer.u8(card.stacks);
      }
      writer.u8(message.weaponId);
      return;
    case 'ping':
    case 'pong':
      writer.u32(message.nonce);
      return;
    case 'revive':
      writer.string(message.targetId);
      return;
    case 'helpPing':
      return;
    case 'restart':
    case 'leave':
      return;
    case 'runRestarted':
      writer.string(message.token ?? '');
      writer.string(message.runId ?? '');
      return;
    case 'revived':
      writer.string(message.byId);
      writer.string(message.byName);
      writer.f32(message.hp);
      writer.u8(message.shield);
      return;
    case 'reviveBurst':
      writer.string(message.byId);
      writer.string(message.targetId);
      writer.u8(message.shield);
      return;
    case 'helpPingEvent':
      writer.string(message.playerId);
      writer.f32(message.x);
      writer.f32(message.y);
      return;
    case 'stoke':
      writer.u8(message.phase === 'start' ? 0 : 1);
      writer.u8(message.charge);
      return;
    case 'pause':
      writer.u8(message.paused ? 1 : 0);
      return;
    case 'recordsRequest':
    case 'clearStats':
      writer.string(message.identityToken);
      return;
    case 'recordsCleared':
      return;
    case 'recordsResponse': {
      writer.u8(message.runs.length);
      for (const run of message.runs) {
        writer.string(run.runId);
        writer.string(run.endedAt);
        writer.u8(outcomeByte(run.outcome, 'records run'));
        writer.string(run.difficulty);
        writer.string(run.arena);
        writer.u16(run.nightsReached);
        writer.u32(run.durationS);
        writer.string(run.seed);
        writer.u32(run.kills);
        writer.u16(run.revives);
        writer.u32(run.damage);
        writer.u16(run.downs);
      }
      writer.u16(message.bests.bestNight);
      writer.u16(message.bests.mostRevives);
      writer.u8(message.bests.fastestVictoryS === null ? 0 : 1);
      if (message.bests.fastestVictoryS !== null) {
        writer.u32(message.bests.fastestVictoryS);
      }
      writer.u32(message.bests.totalRuns);
      return;
    }
    case 'flareFired':
      writer.u8(message.charge);
      writer.u8(message.tier);
      writer.u16(message.cleared);
      writer.u8(message.emberHeal);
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
  assertSnapshotFieldRanges(message);
  assertBossFields(message);
  assertStokeAndFlareFields(message);
  assertOfferAndLoadoutFields(message);
  assertWeaponIdFields(message);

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

function assertWeaponIdFields(message: ProtocolMessage): void {
  switch (message.type) {
    case 'shot':
    case 'shotEvent':
    case 'loadout':
      assertWeaponId(message.weaponId, 'weaponId');
      return;
    case 'snapshot':
      for (const player of message.players) {
        assertWeaponId(player.weaponId, 'player weaponId');
      }
      return;
    default:
      return;
  }
}

function assertUint32Fields(message: ProtocolMessage): void {
  if (message.type === 'snapshot') {
    assertUint32(message.tick, 'tick');
    assertUint32(message.serverTimeMs, 'serverTimeMs');
    assertUint32(message.remainingMs, 'remainingMs');
    for (const hazard of message.hazards ?? []) {
      assertUint32(hazard.phaseRemainingMs, 'hazard phaseRemainingMs');
    }
  }
  if (message.type === 'enemyContact' && message.slowMs !== undefined) {
    assertUint32(message.slowMs, 'slowMs');
  }
  if (message.type === 'offer') {
    assertUint32(message.expiresInMs, 'expiresInMs');
  }
  if (message.type === 'ping' || message.type === 'pong') {
    assertUint32(message.nonce, 'nonce');
  }
  if (
    message.type === 'shot' ||
    message.type === 'hit' ||
    message.type === 'shotEvent' ||
    message.type === 'hitResult' ||
    message.type === 'chainArc' ||
    message.type === 'bellPulse'
  ) {
    assertUint32(message.seq, 'seq');
  }
  if (message.type === 'chainArc' || message.type === 'bellPulse') {
    assertPositive(message.seq, 'seq');
  }
}

function assertUint16Fields(message: ProtocolMessage): void {
  if (message.type === 'hit' || message.type === 'hitResult' || message.type === 'enemyContact') {
    assertUint16(message.enemyId, 'enemyId');
  }
  if (message.type === 'snapshot') {
    for (const player of message.players) {
      assertUint16(player.kills, 'kills');
      assertUint16(player.bleedoutMs, 'bleedoutMs');
    }
    for (const ember of message.embers) {
      assertUint16(ember.id, 'ember id');
    }
    for (const enemy of message.enemies) {
      assertUint16(enemy.id, 'enemy id');
      assertUint8(enemy.kind, 'enemy kind');
    }
    for (const projectile of message.projectiles) {
      assertUint16(projectile.id, 'projectile id');
    }
  }
}

function assertHpFields(message: ProtocolMessage): void {
  if (message.type === 'state') {
    assertHp(message.hp, 'hp');
    assertIntInRange(message.shield, 0, MAX_HP, 'shield');
  }
  if (message.type === 'snapshot') {
    assertHp(message.fireHp, 'fireHp');
    assertHp(message.fireMaxHp, 'fireMaxHp');
    for (const player of message.players) {
      assertHp(player.hp, 'player hp');
      assertIntInRange(player.shield, 0, MAX_HP, 'player shield');
    }
    for (const enemy of message.enemies) {
      assertEnemyHp(enemy.hp, 'enemy hp');
      assertEnemyMaxHp(enemy.maxHp, 'enemy maxHp');
    }
  }
  if (message.type === 'hitResult') {
    assertEnemyHp(message.enemyHp, 'enemyHp');
  }
  if (message.type === 'revived') {
    assertHp(message.hp, 'hp');
    assertIntInRange(message.shield, 0, MAX_HP, 'shield');
  }
  if (message.type === 'reviveBurst') {
    assertIntInRange(message.shield, 0, MAX_HP, 'shield');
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
  if (message.type === 'snapshot') {
    for (const projectile of message.projectiles) {
      assertNonNegative(projectile.radius, 'projectile radius');
    }
  }
  if (message.type === 'bellPulse') {
    assertNonNegative(message.radius, 'bell pulse radius');
    assertNonNegative(message.healAmount, 'bell pulse healAmount');
  }
}

function assertBooleanFields(message: ProtocolMessage): void {
  if (message.type === 'welcome') {
    for (const entry of message.roster) {
      if (entry.away !== undefined) {
        assertBooleanByte(entry.away, 'roster away');
      }
      if (entry.isHost !== undefined) {
        assertBooleanByte(entry.isHost, 'roster isHost');
      }
    }
  }
  if (message.type === 'state') {
    assertBooleanByte(message.downed, 'downed');
  }
  if (message.type === 'ready') {
    assertBooleanByte(message.ready, 'ready');
  }
  if (message.type === 'pause') {
    assertBooleanByte(message.paused, 'paused');
  }
  if (message.type === 'snapshot') {
    assertBooleanByte(message.ended, 'ended');
    if (message.paused !== undefined) {
      assertBooleanByte(message.paused, 'paused');
    }
    for (const player of message.players) {
      assertBooleanByte(player.downed, 'player downed');
      if (player.aura !== undefined) {
        assertBooleanByte(player.aura, 'player aura');
      }
      if (player.isHost !== undefined) {
        assertBooleanByte(player.isHost, 'player isHost');
      }
      if (player.slowed !== undefined) {
        assertBooleanByte(player.slowed, 'player slowed');
      }
    }
    for (const entry of message.away ?? []) {
      if (entry.away !== undefined) {
        assertBooleanByte(entry.away, 'away away');
      }
      if (entry.isHost !== undefined) {
        assertBooleanByte(entry.isHost, 'away isHost');
      }
    }
    for (const enemy of message.enemies) {
      assertBooleanByte(enemy.burning, 'enemy burning');
      assertBooleanByte(enemy.slowed, 'enemy slowed');
    }
    if (message.boss !== null) {
      assertBooleanByte(message.boss.burning, 'boss burning');
      assertBooleanByte(message.boss.slowed, 'boss slowed');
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
    assertPositive(message.lightRadius, 'lightRadius');
    for (const player of message.players) {
      assertFinite(player.x, 'snapshot x');
      assertFinite(player.y, 'snapshot y');
      assertFinite(player.aim, 'snapshot aim');
    }
    for (const ember of message.embers) {
      assertFinite(ember.x, 'ember x');
      assertFinite(ember.y, 'ember y');
    }
    for (const enemy of message.enemies) {
      assertFinite(enemy.x, 'enemy x');
      assertFinite(enemy.y, 'enemy y');
    }
    for (const projectile of message.projectiles) {
      assertFinite(projectile.x, 'projectile x');
      assertFinite(projectile.y, 'projectile y');
    }
    for (const hazard of message.hazards ?? []) {
      assertFinite(hazard.xPx, 'hazard x');
      assertFinite(hazard.yPx, 'hazard y');
      assertPositive(hazard.radiusPx, 'hazard radius');
      // Kind/phase validity is enforced when the bytes are written (and on decode).
      hazardKindByte(hazard.kind, 'snapshot hazard');
      hazardPhaseByte(hazard.phase, 'snapshot hazard');
    }
  }
  if (message.type === 'chainArc') {
    assertChainArcPoints(message.points);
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
  if (message.type === 'helpPingEvent') {
    assertFinite(message.x, 'x');
    assertFinite(message.y, 'y');
  }
  if (message.type === 'bellPulse') {
    assertFinite(message.x, 'bell pulse x');
    assertFinite(message.y, 'bell pulse y');
  }
}

function assertSnapshotFieldRanges(message: ProtocolMessage): void {
  if (message.type !== 'snapshot') {
    return;
  }
  assertIntInRange(message.night, 1, MAX_NIGHT, 'night');
  assertIntInRange(message.phase, 0, MAX_PHASE, 'phase');
  assertIntInRange(message.flareCharge, 0, MAX_CHARGE, 'flare charge');
  for (const player of message.players) {
    assertIntInRange(player.embers, 0, MAX_CARRIED_EMBERS, 'player embers');
    assertIntInRange(player.tag, 0, MAX_TAG, 'player tag');
    assertUint8(player.revives, 'revives');
  }
}

function assertBossFields(message: ProtocolMessage): void {
  if (message.type === 'bossAttack') {
    assertUint16(message.attackId, 'boss attack id');
    assertIntInRange(
      message.attackKind,
      BOSS_ATTACK_KIND.bash,
      MAX_BOSS_ATTACK_KIND,
      'boss attack kind',
    );
    assertFinite(message.x, 'boss attack x');
    assertFinite(message.y, 'boss attack y');
    assertFinite(message.angle, 'boss attack angle');
    assertUint32(message.startedAtMs, 'boss attack startedAtMs');
    assertUint32(message.impactAtMs, 'boss attack impactAtMs');
    assertNonNegative(message.radius, 'boss attack radius');
    assertIntInRange(message.arcDeg, 0, MAX_ATTACK_ARC_DEG, 'boss attack arcDeg');
    assertNonNegative(message.damage, 'boss attack damage');
    assertNonNegative(message.fireDamage, 'boss attack fireDamage');
    assertNonNegative(message.knockback, 'boss attack knockback');
  }
  if (message.type !== 'snapshot' || message.boss === null) {
    return;
  }

  const boss = message.boss;
  assertUint16(boss.id, 'boss id');
  assertUint8(boss.kind, 'boss kind');
  assertFinite(boss.x, 'boss x');
  assertFinite(boss.y, 'boss y');
  assertBossHp(boss.hp, 'boss hp');
  assertBossMaxHp(boss.maxHp, 'boss maxHp');
  assertIntInRange(boss.phase, BOSS_PHASE.one, MAX_BOSS_PHASE, 'boss phase');
  assertIntInRange(boss.state, BOSS_STATE.warning, MAX_BOSS_STATE, 'boss state');
  assertBooleanByte(boss.shieldUp, 'boss shield');
  assertUint32(boss.weakPointMs, 'boss weakPointMs');
  assertUint32(boss.enrageMs, 'boss enrageMs');
  assertUint32(boss.warningMs, 'boss warningMs');
  assertIntInRange(
    boss.attackKind,
    BOSS_ATTACK_KIND.none,
    MAX_BOSS_ATTACK_KIND,
    'boss attack kind',
  );
  assertUint32(boss.attackImpactMs, 'boss attackImpactMs');
}

function assertStokeAndFlareFields(message: ProtocolMessage): void {
  if (message.type === 'stoke') {
    if (message.phase !== 'start' && message.phase !== 'stop') {
      throw new Error(`stoke phase must be start or stop, received ${String(message.phase)}`);
    }
    assertIntInRange(message.charge, 0, MAX_CHARGE, 'stoke charge');
  }
  if (message.type === 'flareFired') {
    assertIntInRange(message.charge, 0, MAX_CHARGE, 'flare charge');
    assertIntInRange(message.tier, 0, MAX_FLARE_TIER, 'flare tier');
    assertUint16(message.cleared, 'cleared');
    assertUint8(message.emberHeal, 'emberHeal');
  }
}

function assertOfferAndLoadoutFields(message: ProtocolMessage): void {
  if (message.type === 'offer') {
    assertIntInRange(message.catchUp, 0, MAX_CATCH_UP, 'catchUp');
    for (const card of message.cards) {
      assertIntInRange(card.tag, 0, MAX_TAG, 'offer tag');
      assertUint8(card.stacks, 'offer stacks');
    }
  }
  if (message.type === 'loadout') {
    for (const card of message.cards) {
      assertUint8(card.stacks, 'loadout stacks');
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

  weaponId(): number {
    const value = this.u8();
    if (value < MIN_WEAPON_WIRE_ID) {
      throw new DecodeError(
        'invalid_payload',
        `weaponId must be at least ${MIN_WEAPON_WIRE_ID}, received ${value}`,
      );
    }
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

  cardId(field: string): string {
    const value = this.string();
    if (value.length === 0) {
      throw new DecodeError('invalid_payload', `${field} must not be empty`);
    }
    return value;
  }

  /** Reads the 0/1 byte used for booleans; anything else is a bad payload. */
  booleanByte(field: string): boolean {
    const value = this.u8();
    if (value > 1) {
      throw new DecodeError('invalid_payload', `${field} must be 0 or 1, received ${value}`);
    }
    return value === 1;
  }

  /**
   * Reads a difficulty preset byte (1 ember, 2 blaze, 3 inferno). Zero is an
   * absent create preset on `join` only; on locked-preset fields it means Blaze
   * for tolerance. Anything else is a bad payload.
   */
  preset(allowAbsent: boolean): DifficultyPreset | undefined {
    const value = this.u8();
    if (value === 1) {
      return 'ember';
    }
    if (value === 2 || (value === 0 && !allowAbsent)) {
      return 'blaze';
    }
    if (value === 3) {
      return 'inferno';
    }
    if (value === 0 && allowAbsent) {
      return undefined;
    }
    throw new DecodeError(
      'invalid_payload',
      `preset must be ember, blaze, or inferno, received ${value}`,
    );
  }

  /**
   * Reads an arena byte (1 campsite, 2 chapel, 3 pond). Zero is an absent
   * create arena on `join` only; on locked-arena fields it means Campsite
   * for tolerance. Any other byte on a locked field is a bad payload, while
   * on `join` it reads as absent (an unknown create arena defaults to
   * Campsite rather than failing the join; mirrors the tolerant encode).
   */
  arena(allowAbsent: boolean): ArenaId | undefined {
    const value = this.u8();
    if (value === 1) {
      return 'campsite';
    }
    if (value === 2) {
      return 'chapel';
    }
    if (value === 3) {
      return 'pond';
    }
    if (value === 0) {
      return allowAbsent ? undefined : DEFAULT_ARENA_ID;
    }
    if (allowAbsent) {
      return undefined;
    }
    throw new DecodeError(
      'invalid_payload',
      `arena must be campsite, chapel, or pond, received ${value}`,
    );
  }

  /** Reads a snapshot hazard count; the cap is enforced here, not by trust. */
  hazardCount(): number {
    const value = this.u8();
    if (value > MAX_SNAPSHOT_HAZARDS) {
      throw new DecodeError(
        'invalid_payload',
        `hazard count ${value} exceeds the cap of ${MAX_SNAPSHOT_HAZARDS}`,
      );
    }
    return value;
  }

  /** Reads a snapshot hazard kind byte (1 debris, 2 thin ice). */
  hazardKind(): SnapshotHazardKind {
    const value = this.u8();
    if (value === 1) {
      return SNAPSHOT_HAZARD_KIND.debris;
    }
    if (value === 2) {
      return SNAPSHOT_HAZARD_KIND.thinIce;
    }
    throw new DecodeError(
      'invalid_payload',
      `hazard kind must be debris or thinIce, received ${value}`,
    );
  }

  /** Reads a snapshot hazard phase byte (1 telegraph, 2 crack, 3 open). */
  hazardPhase(): SnapshotHazardPhase {
    const value = this.u8();
    if (value === 1) {
      return SNAPSHOT_HAZARD_PHASE.telegraph;
    }
    if (value === 2) {
      return SNAPSHOT_HAZARD_PHASE.crack;
    }
    if (value === 3) {
      return SNAPSHOT_HAZARD_PHASE.open;
    }
    throw new DecodeError(
      'invalid_payload',
      `hazard phase must be telegraph, crack, or open, received ${value}`,
    );
  }

  /** Reads a status bitmask; bits outside ENEMY_STATUS_FLAG are reserved. */
  statusFlags(): number {
    return this.u8() & (ENEMY_STATUS_FLAG.burning | ENEMY_STATUS_FLAG.slowed);
  }

  night(): number {
    const value = this.u16();
    if (value < 1 || value > MAX_NIGHT) {
      throw new DecodeError(
        'invalid_payload',
        `night must be between 1 and ${MAX_NIGHT}, received ${value}`,
      );
    }
    return value;
  }

  phase(): number {
    const value = this.u8();
    if (value > MAX_PHASE) {
      throw new DecodeError(
        'invalid_payload',
        `phase must be between 0 and ${MAX_PHASE}, received ${value}`,
      );
    }
    return value;
  }

  carriedEmbers(): number {
    const value = this.u8();
    if (value > MAX_CARRIED_EMBERS) {
      throw new DecodeError(
        'invalid_payload',
        `carried embers must be between 0 and ${MAX_CARRIED_EMBERS}, received ${value}`,
      );
    }
    return value;
  }

  tagValue(field: string): number {
    const value = this.u8();
    if (value > MAX_TAG) {
      throw new DecodeError(
        'invalid_payload',
        `${field} must be between 0 and ${MAX_TAG}, received ${value}`,
      );
    }
    return value;
  }

  /** Reads a u8 whose valid range is narrower than the byte itself. */
  boundedU8(max: number, field: string): number {
    const value = this.u8();
    if (value > max) {
      throw new DecodeError(
        'invalid_payload',
        `${field} must be between 0 and ${max}, received ${value}`,
      );
    }
    return value;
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

  emberCount(): number {
    const count = this.u8();
    if (count > MAX_EMBERS) {
      throw new DecodeError(
        'invalid_payload',
        `Ember count ${count} exceeds the cap of ${MAX_EMBERS}`,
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

  projectileCount(): number {
    const count = this.u8();
    if (count > MAX_PROJECTILES) {
      throw new DecodeError(
        'invalid_payload',
        `Projectile count ${count} exceeds the cap of ${MAX_PROJECTILES}`,
      );
    }
    return count;
  }

  offerCardCount(): number {
    const count = this.u8();
    if (count < 1 || count > MAX_OFFER_CARDS) {
      throw new DecodeError(
        'invalid_payload',
        `An offer carries 1 to ${MAX_OFFER_CARDS} cards, received ${count}`,
      );
    }
    return count;
  }

  loadoutCardCount(): number {
    const count = this.u8();
    if (count > MAX_LOADOUT_CARDS) {
      throw new DecodeError(
        'invalid_payload',
        `A loadout carries at most ${MAX_LOADOUT_CARDS} cards, received ${count}`,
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

function readEnemyHp(reader: Reader, field: string): number {
  const value = reader.f32();
  if (!Number.isFinite(value) || value < 0 || value > MAX_ENEMY_MAX_HP) {
    throw new DecodeError(
      'invalid_payload',
      `${field} must be between 0 and ${MAX_ENEMY_MAX_HP}, received ${value}`,
    );
  }
  return value;
}

function readEnemyMaxHp(reader: Reader, field: string): number {
  const value = reader.f32();
  if (!Number.isFinite(value) || value <= 0 || value > MAX_ENEMY_MAX_HP) {
    throw new DecodeError(
      'invalid_payload',
      `${field} must be in (0, ${MAX_ENEMY_MAX_HP}], received ${value}`,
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

function readBossHp(reader: Reader, field: string): number {
  const value = reader.f32();
  if (!Number.isFinite(value) || value < 0 || value > MAX_BOSS_HP) {
    throw new DecodeError(
      'invalid_payload',
      `${field} must be between 0 and ${MAX_BOSS_HP}, received ${value}`,
    );
  }
  return value;
}

function readBossMaxHp(reader: Reader, field: string): number {
  const value = reader.f32();
  if (!Number.isFinite(value) || value <= 0 || value > MAX_BOSS_HP) {
    throw new DecodeError(
      'invalid_payload',
      `${field} must be in (0, ${MAX_BOSS_HP}], received ${value}`,
    );
  }
  return value;
}

function readBossPhase(reader: Reader): BossPhase {
  const value = reader.u8();
  if (value === BOSS_PHASE.one || value === BOSS_PHASE.two) {
    return value;
  }
  throw new DecodeError(
    'invalid_payload',
    `boss phase must be ${BOSS_PHASE.one} or ${BOSS_PHASE.two}, received ${value}`,
  );
}

function readBossState(reader: Reader): BossState {
  const value = reader.u8();
  if (
    value === BOSS_STATE.warning ||
    value === BOSS_STATE.active ||
    value === BOSS_STATE.staggered
  ) {
    return value;
  }
  throw new DecodeError(
    'invalid_payload',
    `boss state must be between ${BOSS_STATE.warning} and ${MAX_BOSS_STATE}, received ${value}`,
  );
}

function readBossAttackKind(reader: Reader): BossAttackKind {
  const value = reader.u8();
  if (
    value === BOSS_ATTACK_KIND.none ||
    value === BOSS_ATTACK_KIND.bash ||
    value === BOSS_ATTACK_KIND.wall ||
    value === BOSS_ATTACK_KIND.slam ||
    value === BOSS_ATTACK_KIND.summon
  ) {
    return value;
  }
  throw new DecodeError(
    'invalid_payload',
    `boss attack kind must be between ${BOSS_ATTACK_KIND.none} and ${MAX_BOSS_ATTACK_KIND}, received ${value}`,
  );
}

function readActiveBossAttackKind(reader: Reader): BossAttackKind {
  const value = readBossAttackKind(reader);
  if (value !== BOSS_ATTACK_KIND.none) {
    return value;
  }
  throw new DecodeError(
    'invalid_payload',
    `boss attack kind must be between ${BOSS_ATTACK_KIND.bash} and ${MAX_BOSS_ATTACK_KIND}, received ${value}`,
  );
}

function readBoss(reader: Reader): SnapshotBoss {
  const id = reader.u16();
  const kind = reader.u8();
  const x = reader.f32();
  const y = reader.f32();
  const hp = readBossHp(reader, 'boss hp');
  const maxHp = readBossMaxHp(reader, 'boss maxHp');
  const phase = readBossPhase(reader);
  const state = readBossState(reader);
  const shieldUp = reader.booleanByte('boss shield');
  const status = reader.statusFlags();
  return {
    id,
    kind,
    x,
    y,
    hp,
    maxHp,
    phase,
    state,
    shieldUp,
    burning: (status & ENEMY_STATUS_FLAG.burning) !== 0,
    slowed: (status & ENEMY_STATUS_FLAG.slowed) !== 0,
    weakPointMs: reader.u32(),
    enrageMs: reader.u32(),
    warningMs: reader.u32(),
    attackKind: readBossAttackKind(reader),
    attackImpactMs: reader.u32(),
  };
}

function readChainArc(reader: Reader): ChainArcMessage {
  const playerId = reader.string();
  const seq = reader.u32();
  if (seq === 0) {
    throw new DecodeError('invalid_payload', 'chainArc seq must be positive');
  }
  const pointCount = reader.u8();
  if (pointCount < 2 || pointCount > MAX_CHAIN_ARC_POINTS) {
    throw new DecodeError(
      'invalid_payload',
      `A chain arc carries 2 to ${MAX_CHAIN_ARC_POINTS} points, received ${pointCount}`,
    );
  }
  const points: Vec2[] = [];
  for (let index = 0; index < pointCount; index += 1) {
    points.push({ x: reader.f32(), y: reader.f32() });
  }
  return { type: 'chainArc', playerId, seq, points };
}

function readPayload(reader: Reader, tag: number): ProtocolMessage {
  switch (tag) {
    case MESSAGE_TAG.join: {
      const roomCode = reader.string();
      const displayName = reader.string();
      const token = reader.string();
      const preset = reader.preset(true);
      const arenaId = reader.arena(true);
      const identityToken = reader.string();
      return {
        type: 'join',
        roomCode,
        displayName,
        ...(token === '' ? {} : { token }),
        ...(preset === undefined ? {} : { preset }),
        ...(arenaId === undefined ? {} : { arenaId }),
        ...(identityToken === '' ? {} : { identityToken }),
      };
    }
    case MESSAGE_TAG.welcome: {
      const playerId = reader.string();
      const roomCode = reader.string();
      const count = reader.playerCount();
      const roster: RosterEntry[] = [];
      for (let index = 0; index < count; index += 1) {
        const id = reader.string();
        const displayName = reader.string();
        const flags = reader.boundedU8(ROSTER_FLAG.away | ROSTER_FLAG.host, 'roster flags');
        const away = (flags & ROSTER_FLAG.away) !== 0;
        const isHost = (flags & ROSTER_FLAG.host) !== 0;
        roster.push({
          id,
          displayName,
          ...(away ? { away: true } : {}),
          ...(isHost ? { isHost: true } : {}),
        });
      }
      const token = reader.string();
      const preset = reader.preset(false);
      const arenaId = reader.arena(false);
      return {
        type: 'welcome',
        playerId,
        roomCode,
        roster,
        ...(token === '' ? {} : { token }),
        ...(preset === undefined ? {} : { preset }),
        ...(arenaId === undefined ? {} : { arenaId }),
      };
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
        shield: reader.boundedU8(MAX_HP, 'shield'),
      };
    case MESSAGE_TAG.snapshot: {
      const tick = reader.u32();
      const serverTimeMs = reader.u32();
      const roomCode = reader.string();
      const night = reader.night();
      const phase = reader.phase();
      const remainingMs = reader.u32();
      const fireHp = readHp(reader, 'fireHp');
      const fireMaxHp = readHp(reader, 'fireMaxHp');
      const lightRadius = readNonNegative(reader, 'lightRadius');
      const flareCharge = reader.boundedU8(MAX_CHARGE, 'flare charge');
      const ended = reader.booleanByte('ended');
      const count = reader.playerCount();
      const players: SnapshotPlayer[] = [];
      for (let index = 0; index < count; index += 1) {
        const id = reader.string();
        const x = reader.f32();
        const y = reader.f32();
        const aim = reader.f32();
        const hp = readHp(reader, 'player hp');
        const playerFlags = reader.boundedU8(
          SNAPSHOT_PLAYER_FLAG.downed |
            SNAPSHOT_PLAYER_FLAG.aura |
            SNAPSHOT_PLAYER_FLAG.host |
            SNAPSHOT_PLAYER_FLAG.slowed,
          'player flags',
        );
        const downed = (playerFlags & SNAPSHOT_PLAYER_FLAG.downed) !== 0;
        const aura = (playerFlags & SNAPSHOT_PLAYER_FLAG.aura) !== 0;
        const isHost = (playerFlags & SNAPSHOT_PLAYER_FLAG.host) !== 0;
        const slowed = (playerFlags & SNAPSHOT_PLAYER_FLAG.slowed) !== 0;
        players.push({
          id,
          x,
          y,
          aim,
          hp,
          downed,
          // Absent means false: fixtures and older senders omit the field, and
          // the bit carries no information about whether it was ever present.
          ...(aura ? { aura: true } : {}),
          ...(isHost ? { isHost: true } : {}),
          ...(slowed ? { slowed: true } : {}),
          kills: reader.u16(),
          embers: reader.carriedEmbers(),
          tag: reader.tagValue('player tag'),
          bleedoutMs: reader.u16(),
          revives: reader.u8(),
          name: reader.string(),
          weaponId: reader.weaponId(),
          shield: reader.boundedU8(MAX_HP, 'player shield'),
        });
      }
      const emberCount = reader.emberCount();
      const embers: SnapshotEmber[] = [];
      for (let index = 0; index < emberCount; index += 1) {
        embers.push({ id: reader.u16(), x: reader.f32(), y: reader.f32() });
      }
      const enemyCount = reader.enemyCount();
      const enemies: SnapshotEnemy[] = [];
      for (let index = 0; index < enemyCount; index += 1) {
        const id = reader.u16();
        const kind = reader.u8();
        const x = reader.f32();
        const y = reader.f32();
        const hp = readEnemyHp(reader, 'enemy hp');
        const maxHp = readEnemyMaxHp(reader, 'enemy maxHp');
        const status = reader.statusFlags();
        enemies.push({
          id,
          kind,
          x,
          y,
          hp,
          maxHp,
          burning: (status & ENEMY_STATUS_FLAG.burning) !== 0,
          slowed: (status & ENEMY_STATUS_FLAG.slowed) !== 0,
        });
      }
      const projectileCount = reader.projectileCount();
      const projectiles: SnapshotProjectile[] = [];
      for (let index = 0; index < projectileCount; index += 1) {
        projectiles.push({
          id: reader.u16(),
          x: reader.f32(),
          y: reader.f32(),
          radius: readNonNegative(reader, 'projectile radius'),
        });
      }
      const bossPresent = reader.u8();
      if (bossPresent !== 0 && bossPresent !== 1) {
        throw new DecodeError(
          'invalid_payload',
          `boss presence must be 0 or 1, received ${bossPresent}`,
        );
      }
      const boss = bossPresent === 1 ? readBoss(reader) : null;
      const awayCount = reader.playerCount();
      const away: RosterEntry[] = [];
      for (let index = 0; index < awayCount; index += 1) {
        const id = reader.string();
        const displayName = reader.string();
        const flags = reader.boundedU8(ROSTER_FLAG.away | ROSTER_FLAG.host, 'away flags');
        const isHost = (flags & ROSTER_FLAG.host) !== 0;
        away.push({
          id,
          displayName,
          away: true,
          ...(isHost ? { isHost: true } : {}),
        });
      }
      const preset = reader.preset(false);
      const paused = reader.booleanByte('paused');
      const arenaId = reader.arena(false);
      const hazardCount = reader.hazardCount();
      const hazards: SnapshotHazard[] = [];
      for (let index = 0; index < hazardCount; index += 1) {
        const kind = reader.hazardKind();
        const phase = reader.hazardPhase();
        const xPx = reader.f32();
        const yPx = reader.f32();
        const radiusPx = reader.f32();
        if (radiusPx <= 0) {
          throw new DecodeError(
            'invalid_payload',
            `hazard radius must be positive, received ${radiusPx}`,
          );
        }
        const phaseRemainingMs = reader.u32();
        hazards.push({ kind, xPx, yPx, radiusPx, phase, phaseRemainingMs });
      }
      const runId = reader.string();
      return {
        type: 'snapshot',
        tick,
        serverTimeMs,
        roomCode,
        night,
        phase,
        remainingMs,
        lightRadius,
        flareCharge,
        fireHp,
        fireMaxHp,
        ended,
        players,
        embers,
        enemies,
        projectiles,
        boss,
        away,
        ...(preset === undefined ? {} : { preset }),
        ...(paused ? { paused } : {}),
        ...(arenaId === undefined ? {} : { arenaId }),
        ...(hazards.length > 0 ? { hazards } : {}),
        ...(runId === '' ? {} : { runId }),
      };
    }
    case MESSAGE_TAG.chainArc:
      return readChainArc(reader);
    case MESSAGE_TAG.bellPulse: {
      const playerId = reader.string();
      const seq = reader.u32();
      if (seq === 0) {
        throw new DecodeError('invalid_payload', 'bellPulse seq must be positive');
      }
      const x = reader.f32();
      const y = reader.f32();
      const radius = readNonNegative(reader, 'bell pulse radius');
      const healAmount = readNonNegative(reader, 'bell pulse healAmount');
      return { type: 'bellPulse', playerId, seq, x, y, radius, healAmount };
    }
    case MESSAGE_TAG.bossAttack:
      return {
        type: 'bossAttack',
        attackId: reader.u16(),
        attackKind: readActiveBossAttackKind(reader),
        x: reader.f32(),
        y: reader.f32(),
        angle: reader.f32(),
        startedAtMs: reader.u32(),
        impactAtMs: reader.u32(),
        radius: readNonNegative(reader, 'boss attack radius'),
        arcDeg: readNonNegative(reader, 'boss attack arcDeg'),
        damage: readNonNegative(reader, 'boss attack damage'),
        fireDamage: readNonNegative(reader, 'boss attack fireDamage'),
        knockback: readNonNegative(reader, 'boss attack knockback'),
      };
    case MESSAGE_TAG.shot:
      return {
        type: 'shot',
        playerId: reader.string(),
        seq: reader.u32(),
        x: reader.f32(),
        y: reader.f32(),
        aim: reader.f32(),
        weaponId: reader.weaponId(),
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
        weaponId: reader.weaponId(),
      };
    case MESSAGE_TAG.hitResult:
      return {
        type: 'hitResult',
        seq: reader.u32(),
        enemyId: reader.u16(),
        accepted: reader.booleanByte('accepted'),
        enemyHp: readEnemyHp(reader, 'enemyHp'),
        killed: reader.booleanByte('killed'),
      };
    case MESSAGE_TAG.enemyContact: {
      const enemyId = reader.u16();
      const x = reader.f32();
      const y = reader.f32();
      const radius = readNonNegative(reader, 'radius');
      const damage = readNonNegative(reader, 'damage');
      const slowMs = reader.u32();
      return {
        type: 'enemyContact',
        enemyId,
        x,
        y,
        radius,
        damage,
        ...(slowMs === 0 ? {} : { slowMs }),
      };
    }
    case MESSAGE_TAG.pick:
      return {
        type: 'pick',
        playerId: reader.string(),
        cardId: reader.cardId('cardId'),
      };
    case MESSAGE_TAG.ready:
      return {
        type: 'ready',
        playerId: reader.string(),
        ready: reader.booleanByte('ready'),
      };
    case MESSAGE_TAG.offer: {
      const cardCount = reader.offerCardCount();
      const cards: CardOffer[] = [];
      for (let index = 0; index < cardCount; index += 1) {
        cards.push({
          cardId: reader.cardId('offer cardId'),
          tag: reader.tagValue('offer tag'),
          stacks: reader.u8(),
        });
      }
      const catchUp = reader.u8();
      if (catchUp > MAX_CATCH_UP) {
        throw new DecodeError(
          'invalid_payload',
          `catchUp must be between 0 and ${MAX_CATCH_UP}, received ${catchUp}`,
        );
      }
      return { type: 'offer', cards, catchUp, expiresInMs: reader.u32() };
    }
    case MESSAGE_TAG.loadout: {
      const playerId = reader.string();
      const cardCount = reader.loadoutCardCount();
      const cards: LoadoutCard[] = [];
      for (let index = 0; index < cardCount; index += 1) {
        cards.push({ cardId: reader.cardId('loadout cardId'), stacks: reader.u8() });
      }
      return { type: 'loadout', playerId, cards, weaponId: reader.weaponId() };
    }
    case MESSAGE_TAG.ping:
      return { type: 'ping', nonce: reader.u32() };
    case MESSAGE_TAG.pong:
      return { type: 'pong', nonce: reader.u32() };
    case MESSAGE_TAG.revive:
      return { type: 'revive', targetId: reader.string() };
    case MESSAGE_TAG.helpPing:
      return { type: 'helpPing' };
    case MESSAGE_TAG.restart:
      return { type: 'restart' };
    case MESSAGE_TAG.leave:
      return { type: 'leave' };
    case MESSAGE_TAG.runRestarted: {
      const token = reader.string();
      const runId = reader.string();
      return {
        type: 'runRestarted',
        ...(token === '' ? {} : { token }),
        ...(runId === '' ? {} : { runId }),
      };
    }
    case MESSAGE_TAG.pause:
      return { type: 'pause', paused: reader.booleanByte('paused') };
    case MESSAGE_TAG.recordsRequest:
      return { type: 'recordsRequest', identityToken: reader.string() };
    case MESSAGE_TAG.clearStats:
      return { type: 'clearStats', identityToken: reader.string() };
    case MESSAGE_TAG.recordsCleared:
      return { type: 'recordsCleared' };
    case MESSAGE_TAG.recordsResponse: {
      const count = reader.boundedU8(MAX_RECORDS_RUNS, 'records run count');
      const runs: RecordsRun[] = [];
      for (let index = 0; index < count; index += 1) {
        const runId = reader.string();
        const endedAt = reader.string();
        const outcome = reader.boundedU8(1, 'records outcome') === 1 ? 'victory' : 'defeat';
        const difficulty = reader.string();
        const arena = reader.string();
        const nightsReached = reader.u16();
        const durationS = reader.u32();
        const seed = reader.string();
        const kills = reader.u32();
        const revives = reader.u16();
        const damage = reader.u32();
        const downs = reader.u16();
        runs.push({
          runId,
          endedAt,
          outcome,
          difficulty,
          arena,
          nightsReached,
          durationS,
          seed,
          kills,
          revives,
          damage,
          downs,
        });
      }
      const bestNight = reader.u16();
      const mostRevives = reader.u16();
      const fastestVictoryS = reader.booleanByte('fastest victory present') ? reader.u32() : null;
      const totalRuns = reader.u32();
      return {
        type: 'recordsResponse',
        runs,
        bests: { bestNight, mostRevives, fastestVictoryS, totalRuns },
      };
    }
    case MESSAGE_TAG.stoke: {
      const phaseByte = reader.boundedU8(MAX_STOKE_PHASE, 'stoke phase');
      const charge = reader.boundedU8(MAX_CHARGE, 'stoke charge');
      return { type: 'stoke', phase: phaseByte === 0 ? 'start' : 'stop', charge };
    }
    case MESSAGE_TAG.flareFired:
      return {
        type: 'flareFired',
        charge: reader.boundedU8(MAX_CHARGE, 'flare charge'),
        tier: reader.boundedU8(MAX_FLARE_TIER, 'flare tier'),
        cleared: reader.u16(),
        emberHeal: reader.u8(),
      };
    case MESSAGE_TAG.revived:
      return {
        type: 'revived',
        byId: reader.string(),
        byName: reader.string(),
        hp: readHp(reader, 'hp'),
        shield: reader.boundedU8(MAX_HP, 'shield'),
      };
    case MESSAGE_TAG.reviveBurst:
      return {
        type: 'reviveBurst',
        byId: reader.string(),
        targetId: reader.string(),
        shield: reader.boundedU8(MAX_HP, 'shield'),
      };
    case MESSAGE_TAG.helpPingEvent:
      return {
        type: 'helpPingEvent',
        playerId: reader.string(),
        x: reader.f32(),
        y: reader.f32(),
      };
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
