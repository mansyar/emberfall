/**
 * Server-owned combat state for one room.
 *
 * The fire, the night clock, and every player's health live here. Like
 * `shared/src/geometry.ts` this module is pure: no sockets, no clock, and no Bun
 * APIs, so it can be tested directly and reused by later phases.
 *
 * Position remains client-owned (GDD §16). A state report is normalized and run
 * through the shared collision math before the caller stores it.
 *
 * Tick order while the night phase runs: advance the clock, spend pulses and
 * drain the spawn queue, move enemies, apply fire damage, move projectiles,
 * collect contacts, drain each downed player's bleedout, then check for defeat.
 * A tick that ends the night returns no contacts, matching the M1a rule that a
 * dead fire kills the hitbox list.
 */
import {
  BRUTE,
  CAMPSITE,
  CARDS,
  CINDER,
  EMBER,
  ENEMIES,
  LIGHT,
  NIGHTS,
  PISTOL,
  REVIVE,
  RUN,
  SHADE,
  SPITTER,
  SIM,
  STOKE,
  SWARMLING,
  bossById,
  bossByKind,
  bossHpForPlayers,
  enemyByKind,
  type Boss,
  type BossAttack,
  type Enemy,
  type EnemyBehavior,
  type LightSettings,
  type Night,
  type ReviveSettings,
  type RunSettings,
} from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  MAX_EMBERS,
  MAX_ENEMIES,
  MAX_HP,
  MAX_PROJECTILES,
  NIGHT_PHASE,
  circleIntersectsRect,
  clampCircleToArena,
  lightRadiusForNight,
  resolveCircleObstacles,
  type BossAttackKind,
  type BossPhase,
  type BossState,
  type Vec2,
} from '@emberfall/shared';

import {
  awardKillEmbers,
  depositEmbers,
  emberWeightForKill,
  pickupEmbers,
  type GroundEmber,
} from './embers.ts';
import { buildFlowField, sampleDirection } from './flow-field.ts';
import {
  autoPickCard,
  buildOffer,
  pickFromOffer,
  statsFor,
  BASE_PLAYER_MAX_HP,
  CATCH_UP_PICKS_CAP,
} from './loadout.ts';

export { BASE_PLAYER_MAX_HP };

/** Matches the client avatar, so both sides resolve the arena identically. */
export const PLAYER_RADIUS_PX = 6;

/**
 * Content-owned simulation tuning, aliased here so the sim reads one source of
 * truth while existing imports keep working (NFR-7, ADR-002).
 */
export const FIELD_INTERVAL_MS = SIM.fieldIntervalMs;
export const NIGHT_PULSE_MS = SIM.nightPulseMs;
export const CARRIED_POINTS_CAP = SIM.carriedPointsCap;
export const SPAWN_MIN_PLAYER_DISTANCE_PX = SIM.spawnMinPlayerDistancePx;
export const FIRE_DAMAGE_RANGE_PX = SIM.fireDamageRangePx;
export const CINDER_FUSE_RANGE_PX = SIM.cinderFuseRangePx;
export const CINDER_FUSE_MS = SIM.cinderFuseMs;
export const PROJECTILE_LIFETIME_MS = SIM.projectileLifetimeMs;
export const MAX_CONTACT_EVENTS = SIM.maxContactEvents;
export const ENEMY_HP_PER_NIGHT = SIM.enemyHpPerNight;
export const ENEMY_HP_PER_PLAYER = SIM.enemyHpPerPlayer;
export const PULSE_POINTS_PER_PLAYER = SIM.pulsePointsPerPlayer;
export const NIGHT_ONE_SWARMLINGS = SIM.nightOneSwarmlings;

/**
 * Accepted hit reports a player may make in one rolling window. Max cadence
 * (pistol at 5.02 shots/s with pierce 2) yields about 15.1 hits/s, so twenty
 * leaves headroom without removing the global guard entirely.
 */
export const HIT_RATE_LIMIT = 20;

/** The rolling window for {@link HIT_RATE_LIMIT}. */
export const HIT_RATE_WINDOW_MS = 1000;

/** Shot origins kept per player, so a late hit can still name its own shot. */
export const SHOT_ORIGIN_HISTORY = 16;

/**
 * How far a reported shot origin may sit from the server-tracked avatar: the
 * 8 px muzzle plus about 50 ms of dash movement.
 */
export const SHOT_ORIGIN_TOLERANCE_PX = 64;

/**
 * Projectile and enemy radii a hit may span beyond pistol range. The client
 * fires from its muzzle and expires at `PISTOL.range` there; a range check from
 * the shot origin needs this tolerance to accept the same shots.
 */
export const HIT_RANGE_TOLERANCE_PX = PISTOL.projectileRadius + SHADE.radius;

/**
 * How long a revived player's client may keep reporting the down state from a
 * packet that was already in flight when the grant (or dawn) landed. The
 * client sends state on an interval, so its first post-revive report may
 * predate the ack; the next report corrects it.
 *
 * `restartRun` arms the same window for every roster player, so the server
 * shell also uses it to absorb a second Restart press.
 */
export const REVIVE_STALE_REPORT_GRACE_MS = 1000;

/** Per-player combat state that the server owns. */
export interface PlayerCombatState {
  hp: number;
  downed: boolean;
  /** Remaining bleedout in ms; 0 while alive or once the clock has run out. */
  bleedoutMs: number;
  /** Successful revives performed during the run. */
  revives: number;
  /** Sim time of the last accepted Help ping, 0 before the first one. */
  lastHelpPingAtMs: number;
  /** Sim time until which a stale down report is absorbed, 0 when inactive. */
  reviveGraceUntilMs: number;
  kills: number;
  /** Embers currently carried, never above `EMBER.carryCap`. */
  embers: number;
  /** Weighted kills since the last dropped ember. */
  emberPity: number;
  /** Owned dawn cards: card id to stack count. */
  loadout: Record<string, number>;
  /** Tag of the most recent pick, or 0. This is all other players learn. */
  tag: number;
  /** The private dawn offer, empty when no offer is outstanding. */
  offer: string[];
  /** Dawn picks still owed to this player. */
  picksRemaining: number;
  /** Picks saved from earlier nights and spent at the next dawn. */
  bankedPicks: number;
  /** Whether the player has finished dawn. */
  ready: boolean;
  /** Last accepted report position, used for server-side range checks. */
  lastPosition: Vec2;
  /**
   * Sim-time stamp for this player's open stoke session, null when not stoking.
   * Billing uses the fire's shared channel clock on {@link WorldState}, not this
   * per-player stamp: many players may channel the same fire at once.
   */
  stokeStartMs: number | null;
  /**
   * Dev-only override: while on, a reported HP/downed pair is ignored. Optional
   * so a state created before the dev console existed stays a valid literal.
   */
  invulnerable?: boolean;
}

/** One server-owned enemy. Max HP is content-owned and never leaves the server. */
export interface EnemyState {
  id: number;
  kind: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  behavior: EnemyBehavior;
  nextContactAtMs: number;
  nextAttackAtMs: number;
  /** Non-zero once a charger has lit its fuse; it detonates when this passes. */
  fuseAtMs: number;
  /** True for adds summoned by a boss; optional so older test literals stay valid. */
  bossAdd?: boolean;
}

/**
 * One server-owned boss. Bosses live outside the enemy list: they never consume
 * the enemy cap, never gnaw, and only take damage from accepted hit reports.
 */
export interface BossEntity {
  /** Wire u16 from the room's enemy id space; this is the id clients report. */
  id: number;
  kind: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  phase: BossPhase;
  state: BossState;
  shieldUp: boolean;
  weakPointUntilMs: number;
  staggerUntilMs: number;
  warningUntilMs: number;
  enragedAtMs: number;
  /** True once sim time passes `enragedAtMs`; summons stop and cooldowns shorten. */
  enraged: boolean;
  nextSummonAtMs: number;
  rewardsPaid: boolean;
  /** Attack fields are initialized and inert until the boss starts an attack. */
  attackKind: BossAttackKind;
  attackUntilMs: number;
  attackImpactMs: number;
  nextAttackAtMs: number;
  /** Angle toward the fire, refreshed every tick before attacks and movement. */
  facingRad: number;
  /** Sim time the running attack started, 0 while idle. */
  attackStartedAtMs: number;
  /** True once an impact attack has resolved, so it cannot damage twice. */
  attackResolved: boolean;
  /** Earliest sim time each attack kind may start again; length is attack kind count. */
  attackCooldownUntilMs: number[];
  /** Wire id of the running attack, 0 while idle. */
  attackId: number;
}

/**
 * Server-owned attack geometry. The client resolves its own avatar against it;
 * only the fire damage is applied here.
 */
export interface BossAttackEvent {
  attackId: number;
  kind: BossAttackKind;
  x: number;
  y: number;
  angle: number;
  startedAtSimMs: number;
  impactAtSimMs: number;
  radius: number;
  arcDeg: number;
  damage: number;
  fireDamage: number;
  knockback: number;
}

/** One server-owned enemy projectile in flight. */
export interface ProjectileState {
  id: number;
  kind: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  expiresAtMs: number;
  sourceEnemyId: number;
}

/** A contact hitbox for the client to resolve against its own avatar. */
export interface EnemyContactEvent {
  readonly enemyId: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
}

/** Why a hit report was refused; the client only learns accepted or not. */
export type HitRejection =
  'rate' | 'duplicate' | 'pierce' | 'no_enemy' | 'shield' | 'damage' | 'range' | 'downed';

/** The verdict on one hit report. A rejection never changes enemy HP. */
export type HitOutcome =
  | { readonly accepted: false; readonly reason: HitRejection; readonly enemyHp: number }
  | { readonly accepted: true; readonly enemyHp: number; readonly killed: boolean };

/** A player position the simulation may chase, as the room stores it. */
export interface ChaseablePlayer {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

/** Optional content overrides, so tests can run short nights. */
export interface WorldOptions {
  readonly nights?: readonly Night[];
  readonly run?: RunSettings;
  readonly light?: LightSettings;
  readonly revive?: ReviveSettings;
  /** Seed code the supplied random source came from. */
  readonly seed?: string;
}

/** One resolved dawn flare, kept for the server to broadcast once. */
export interface FlareResolution {
  /** Charge spent at dawn, after settlement. */
  charge: number;
  /** 0 = trash only, 1 = + Shade/Cinder, 2 = + Brute. */
  tier: number;
  /** Enemy count the flare actually cleared. */
  cleared: number;
  /** Fire HP restored from the cleared enemies' ember drops. */
  emberHeal: number;
}

/** Everything the server owns for one room's combat. */
export interface WorldState {
  fireHp: number;
  fireMaxHp: number;
  ended: boolean;
  /** True while a dev pause holds the simulation still; snapshots continue. */
  paused: boolean;
  /** Multiplier applied to the step's `dtMs`; 1 is real time. */
  timeScale: number;
  /** Simulated milliseconds elapsed, advanced by each unpaused step's `dtMs`. */
  simTimeMs: number;
  /** Dev override: when false, reported positions skip obstacle resolution. */
  collisionEnabled: boolean;
  players: Map<string, PlayerCombatState>;
  enemies: EnemyState[];
  /** At most one boss per room, active on boss nights only. */
  boss: BossEntity | null;
  /** Next wire id for a boss attack, starting at 1. */
  nextBossAttackId: number;
  /** Newest boss attack start awaiting one broadcast, or null once drained. */
  lastBossAttack: BossAttackEvent | null;
  nextEnemyId: number;
  started: boolean;
  nextFieldAtMs: number;
  fields: Map<string, Uint16Array>;
  /** Last accepted shot sequence per player, so a replayed shot is ignored. */
  shotSeq: Map<string, number>;
  /** Recent accepted shot origins per player, keyed by sequence, oldest first. */
  shotOrigins: Map<string, Map<number, Vec2>>;
  /** Enemy ids already damaged per shot sequence, bounded like shot origins. */
  hitBodies: Map<string, Map<number, Set<number>>>;
  /** Accepted hit timestamps per player for the rolling rate bucket. */
  hitTimes: Map<string, number[]>;
  random: () => number;
  /** Seed code the random source was built from; reported by the dev console. */
  seed: string;

  /** Current night, 1..10. */
  night: number;
  /** One of {@link NIGHT_PHASE}: night, dawn, victory, or defeat. */
  phase: number;
  /** Time left in the running night, in milliseconds. */
  nightRemainingMs: number;
  /** Time left in dawn, in milliseconds. */
  dawnRemainingMs: number;
  /** Time until the next pressure pulse, in milliseconds. */
  pulseRemainingMs: number;
  /** Threat points a pulse could not spend, carried to the next pulse. */
  carriedPoints: number;
  /** Enemy kinds waiting for room under {@link MAX_ENEMIES}. */
  spawnQueue: number[];
  projectiles: ProjectileState[];
  nextProjectileId: number;
  /** Radius of the fire's light on the current night, in pixels. */
  lightRadius: number;
  /** Embers lying on the ground, capped at {@link MAX_EMBERS}. */
  droppedEmbers: GroundEmber[];
  nextEmberId: number;
  /** Whether the current dawn's private offers have been sent. */
  offersIssued: boolean;
  /** Charge accumulated toward the next dawn flare, capped at `STOKE.maxCharge`. */
  flareCharge: number;
  /** Player credited with the last charge grant, or null when none was earned. */
  flareLastStokerId: string | null;
  /**
   * Sim time when the fire's one shared channel opened, null when no session is
   * open. Concurrent stokers bill this clock, never their own session clocks.
   */
  stokeChannelStartMs: number | null;
  /** Tick-loop wall clock when the shared channel opened, null when idle. */
  stokeChannelReceiptMs: number | null;
  /** Charge already granted by the open channel, so sessions cannot stack. */
  stokeChannelGranted: number;
  /** Last wall clock given to the sim by the tick loop, 0 before the first tick. */
  wallClockMs: number;
  /** Dawn resolution awaiting one broadcast, or null once drained. */
  lastFlare: FlareResolution | null;

  /** Night table this run follows. */
  readonly nights: readonly Night[];
  /** Run tuning this room was created with. */
  readonly run: RunSettings;
  /** Light tuning this room was created with. */
  readonly light: LightSettings;
  /** Down, bleedout, and revive tuning this room was created with. */
  readonly revive: ReviveSettings;
}

/** The parts of a client `state` report this module needs. */
export interface StateReport {
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly downed: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/** Closes the fire's one channel so the next session bills from zero. */
function closeStokeChannel(world: WorldState): void {
  world.stokeChannelStartMs = null;
  world.stokeChannelReceiptMs = null;
  world.stokeChannelGranted = 0;
}

/** Why a stoke request was refused; the caller maps this to an error code. */
export type StokeRejection =
  'ended' | 'paused' | 'phase' | 'downed' | 'fire' | 'range' | 'not_stoking';

/**
 * Credits an earned session against the fire's one shared channel. A second
 * stoker can only claim what the first has not already earned in this window;
 * repeated calls on a closed session do nothing.
 */
function creditStoke(
  world: WorldState,
  playerId: string,
  state: PlayerCombatState,
  requested: number,
): void {
  if (state.stokeStartMs === null) {
    return;
  }
  const channelStartMs = world.stokeChannelStartMs;
  const channelReceiptMs = world.stokeChannelReceiptMs;
  // The tick-owned wall clock covers starved 20 Hz loops; the sim clock keeps
  // fixed-step fixtures (which advance simTimeMs, never the wall clock) useful.
  const simElapsedMs = channelStartMs === null ? 0 : Math.max(0, world.simTimeMs - channelStartMs);
  const receiptElapsedMs =
    channelReceiptMs === null ? 0 : Math.max(0, world.wallClockMs - channelReceiptMs);
  const elapsed = Math.max(simElapsedMs, receiptElapsedMs);
  const ceiling = clamp(
    Math.floor((elapsed / STOKE.chargeMs) * STOKE.maxCharge),
    0,
    STOKE.maxCharge,
  );
  const remaining = STOKE.maxCharge - world.flareCharge;
  const allowance = clamp(ceiling - world.stokeChannelGranted, 0, remaining);
  const granted = clamp(Math.min(requested, allowance), 0, remaining);

  world.stokeChannelGranted += granted;
  world.flareCharge += granted;
  if (granted > 0) {
    world.flareLastStokerId = playerId;
  }
  state.stokeStartMs = null;

  const anyOpen = [...world.players.values()].some((player) => player.stokeStartMs !== null);
  if (!anyOpen) {
    closeStokeChannel(world);
  }
}

/** Opens a stoke session, or silently keeps the original one if already open. */
export function startStoke(world: WorldState, playerId: string): StokeRejection | null {
  if (world.ended) {
    return 'ended';
  }
  if (world.paused) {
    return 'paused';
  }
  if (!world.started || world.phase !== NIGHT_PHASE.night) {
    return 'phase';
  }
  const state = world.players.get(playerId);
  if (state === undefined || !isTargetable(state)) {
    return 'downed';
  }
  if (world.fireHp <= 0) {
    return 'fire';
  }
  const range = STOKE.rangePx + STOKE.rangeTolerancePx;
  if (distanceSquared(state.lastPosition, CAMPSITE.fire) > range * range) {
    return 'range';
  }
  if (state.stokeStartMs === null) {
    state.stokeStartMs = world.simTimeMs;
    if (world.stokeChannelStartMs === null) {
      world.stokeChannelStartMs = world.simTimeMs;
      // A room is created between ticks, so `wallClockMs` is still 0 here. Store
      // null instead: subtracting 0 would read as 1970 and saturate the ceiling.
      // The first tick backfills the receipt from the real clock.
      world.stokeChannelReceiptMs = world.wallClockMs > 0 ? world.wallClockMs : null;
      world.stokeChannelGranted = 0;
    }
  }
  return null;
}

/** Closes a session with the client's requested charge, limited by elapsed time. */
export function stopStoke(
  world: WorldState,
  playerId: string,
  charge: number,
): StokeRejection | null {
  const state = world.players.get(playerId);
  if (state === undefined || state.stokeStartMs === null) {
    return 'not_stoking';
  }
  creditStoke(world, playerId, state, charge);
  return null;
}

/** Closes a session using the server clock alone, e.g. on down or disconnect. */
export function settleStoke(world: WorldState, state: PlayerCombatState): void {
  for (const [playerId, candidate] of world.players) {
    if (candidate === state) {
      creditStoke(world, playerId, state, STOKE.maxCharge);
      return;
    }
  }
}

/**
 * Closes every open session whose channel can no longer legally continue,
 * crediting only the part already earned. Eligibility mirrors {@link startStoke}.
 */
export function settleIneligibleStoke(world: WorldState): void {
  const range = STOKE.rangePx + STOKE.rangeTolerancePx;
  const rangeSquared = range * range;
  const ineligible =
    world.ended ||
    world.paused ||
    !world.started ||
    world.phase !== NIGHT_PHASE.night ||
    world.fireHp <= 0;

  for (const state of world.players.values()) {
    if (state.stokeStartMs === null) {
      continue;
    }
    if (
      ineligible ||
      !isTargetable(state) ||
      distanceSquared(state.lastPosition, CAMPSITE.fire) > rangeSquared
    ) {
      settleStoke(world, state);
    }
  }
}

/** Charge band that decides which enemy kinds the dawn flare removes. */
export function flareTier(charge: number): number {
  if (charge < STOKE.clearsShadeCharge) {
    return 0;
  }
  if (charge < STOKE.clearsBruteCharge) {
    return 1;
  }
  return 2;
}

/** Enemy kinds a flare of this tier clears, in ascending kind order. */
export function kindsClearedByTier(tier: number): readonly number[] {
  if (tier === 0) {
    return [SWARMLING.kind, SPITTER.kind];
  }
  if (tier === 1) {
    return [SHADE.kind, SWARMLING.kind, CINDER.kind, SPITTER.kind];
  }
  return [SHADE.kind, SWARMLING.kind, CINDER.kind, SPITTER.kind, BRUTE.kind];
}

/**
 * A fresh room: a full fire, no players, and night one ready to start.
 *
 * The random source is required so a room is reproducible from its seed; there
 * is deliberately no unseeded default (TypeScript style guide §4).
 */
export function createWorld(random: () => number, options: WorldOptions = {}): WorldState {
  const nights = options.nights ?? NIGHTS;
  const run = options.run ?? RUN;
  const light = options.light ?? LIGHT;
  const revive = options.revive ?? REVIVE;
  const fireHp = CAMPSITE.fire.hp;

  return {
    fireHp,
    fireMaxHp: fireHp,
    ended: false,
    paused: false,
    timeScale: 1,
    simTimeMs: 0,
    collisionEnabled: true,
    players: new Map(),
    enemies: [],
    boss: null,
    nextBossAttackId: 1,
    lastBossAttack: null,
    nextEnemyId: 1,
    started: false,
    nextFieldAtMs: 0,
    fields: new Map(),
    shotSeq: new Map(),
    shotOrigins: new Map(),
    hitBodies: new Map(),
    hitTimes: new Map(),
    random,
    seed: options.seed ?? '',
    night: 1,
    phase: NIGHT_PHASE.night,
    nightRemainingMs: nights[0]?.durationMs ?? 0,
    dawnRemainingMs: 0,
    pulseRemainingMs: NIGHT_PULSE_MS,
    carriedPoints: 0,
    spawnQueue: [],
    projectiles: [],
    nextProjectileId: 1,
    lightRadius: lightRadiusForNight(light.baseRadiusPx, light.shrinkPerNightPx, 1),
    droppedEmbers: [],
    nextEmberId: 1,
    offersIssued: false,
    flareCharge: 0,
    flareLastStokerId: null,
    stokeChannelStartMs: null,
    stokeChannelReceiptMs: null,
    stokeChannelGranted: 0,
    wallClockMs: 0,
    lastFlare: null,
    nights,
    run,
    light,
    revive,
  };
}

/** Returns the player's combat state, creating it on first sight. */
export function ensurePlayer(world: WorldState, playerId: string): PlayerCombatState {
  const existing = world.players.get(playerId);
  if (existing !== undefined) {
    return existing;
  }

  const state: PlayerCombatState = {
    hp: BASE_PLAYER_MAX_HP,
    downed: false,
    bleedoutMs: 0,
    revives: 0,
    lastHelpPingAtMs: 0,
    reviveGraceUntilMs: 0,
    kills: 0,
    embers: 0,
    emberPity: 0,
    loadout: {},
    tag: 0,
    offer: [],
    picksRemaining: 0,
    bankedPicks: 0,
    ready: false,
    lastPosition: { x: CAMPSITE.fire.x, y: CAMPSITE.fire.y },
    stokeStartMs: null,
  };
  world.players.set(playerId, state);
  return state;
}

/** Drops a player's combat state and every map keyed by that player. */
export function removePlayer(world: WorldState, playerId: string): void {
  const state = world.players.get(playerId);
  if (state !== undefined) {
    settleStoke(world, state);
  }
  world.players.delete(playerId);
  world.shotSeq.delete(playerId);
  world.shotOrigins.delete(playerId);
  world.hitBodies.delete(playerId);
  world.hitTimes.delete(playerId);
}

/**
 * Normalizes a reported HP/downed pair, resolves the reported position against
 * the campsite, and applies ember pickup/deposit rules. A report that downs the
 * player drops the carry; a report that stays downed does not drop again. The
 * caller writes the returned position to the room.
 *
 * A dev-invulnerable player keeps their previous HP/downed pair; only the
 * position updates. With collision disabled the position is still clamped to the
 * arena but skips obstacle resolution, so a reported point may cross a wall.
 */
export function applyReport(world: WorldState, previous: Vec2, report: StateReport): Vec2 {
  const state = ensurePlayer(world, report.playerId);
  const wasDowned = state.downed;

  if (state.invulnerable !== true) {
    // A report sent before the client learned of a revive still carries the
    // down state; absorb it rather than re-downing the player and arming a
    // fresh bleedout. A report that is alive clears the grace and is applied.
    const graceActive = state.reviveGraceUntilMs > world.simTimeMs;
    const staleDown = graceActive && (report.downed || report.hp <= 0);
    if (!staleDown) {
      state.reviveGraceUntilMs = 0;

      // A downed player may not report themselves alive: only a server grant
      // clears `downed`, so the next report is then accepted normally.
      if (wasDowned && !report.downed && report.hp > 0) {
        state.hp = 0;
        state.downed = true;
      } else {
        const hp = Number.isFinite(report.hp) ? clamp(report.hp, 0, MAX_HP) : 0;
        const downed = report.downed || hp <= 0;
        state.hp = downed ? 0 : hp;
        state.downed = downed;
      }
    }
  }

  // Only the alive-to-down transition arms the bleedout clock; a report that
  // stays downed must not reset it.
  if (!wasDowned && state.downed) {
    settleStoke(world, state);
    state.bleedoutMs = world.revive.bleedoutMs;
  }

  let position = world.collisionEnabled
    ? resolveCircleObstacles(
        { x: report.x, y: report.y },
        previous,
        PLAYER_RADIUS_PX,
        CAMPSITE.obstacles,
        CAMPSITE.width,
        CAMPSITE.height,
      )
    : clampCircleToArena(
        { x: report.x, y: report.y },
        PLAYER_RADIUS_PX,
        CAMPSITE.width,
        CAMPSITE.height,
      );

  // The boss body is a soft obstacle: a reported avatar inside it is nudged to
  // its edge instead of being teleported or damaged by contact.
  const boss = world.boss;
  if (boss !== null) {
    const minDistance = (bossByKind(boss.kind)?.radius ?? 0) + PLAYER_RADIUS_PX;
    const dx = position.x - boss.x;
    const dy = position.y - boss.y;
    const distance = Math.hypot(dx, dy);
    if (distance < minDistance) {
      const scale = distance > 0 ? minDistance / distance : 1;
      const x = distance > 0 ? boss.x + dx * scale : boss.x + minDistance;
      const y = distance > 0 ? boss.y + dy * scale : boss.y;
      position = clampCircleToArena({ x, y }, PLAYER_RADIUS_PX, CAMPSITE.width, CAMPSITE.height);
    }
  }

  state.lastPosition = position;

  if (state.downed) {
    if (!wasDowned) {
      dropCarriedEmbers(world, state, position);
    }
    return position;
  }

  const pickup = pickupEmbers(
    state.embers,
    position,
    world.droppedEmbers,
    EMBER.pickupRadiusPx,
    EMBER.carryCap,
  );
  if (pickup.taken.length > 0) {
    const taken = new Set(pickup.taken);
    world.droppedEmbers = world.droppedEmbers.filter((ember) => !taken.has(ember.id));
  }
  state.embers = pickup.carried;

  const deposit = depositEmbers(
    state.embers,
    position,
    CAMPSITE.fire,
    EMBER.depositRadiusPx,
    EMBER.healPerEmber,
    world.fireHp,
    world.fireMaxHp,
  );
  state.embers = deposit.carried;
  world.fireHp = deposit.fireHp;

  return position;
}

/** Scatters every carried ember at the player's last legal position. */
function dropCarriedEmbers(world: WorldState, state: PlayerCombatState, position: Vec2): void {
  for (let index = 0; index < state.embers; index += 1) {
    if (world.droppedEmbers.length >= MAX_EMBERS) {
      break;
    }
    world.droppedEmbers.push({ id: world.nextEmberId, x: position.x, y: position.y });
    world.nextEmberId += 1;
  }
  state.embers = 0;
}

/**
 * Awards pity for one kill and spawns a ground ember per threshold crossed. The
 * pity is consumed even when the ground cap refuses the ember.
 */
function awardEmberDrop(
  world: WorldState,
  state: PlayerCombatState,
  kind: number,
  position: Vec2,
): void {
  const award = awardKillEmbers(
    state.emberPity,
    emberWeightForKill(kind),
    world.fireHp,
    world.fireMaxHp,
  );
  state.emberPity = award.pity;

  for (let drop = 0; drop < award.drops; drop += 1) {
    if (world.droppedEmbers.length >= MAX_EMBERS) {
      break;
    }
    world.droppedEmbers.push({ id: world.nextEmberId, x: position.x, y: position.y });
    world.nextEmberId += 1;
  }
}

/** Clears the run's live entities and records a defeat exactly once. */
function endRun(world: WorldState): void {
  world.ended = true;
  world.phase = NIGHT_PHASE.defeat;
  world.enemies = [];
  world.boss = null;
  world.lastBossAttack = null;
  world.spawnQueue = [];
  world.projectiles = [];
  world.nightRemainingMs = 0;
  world.dawnRemainingMs = 0;
}

/**
 * Applies damage to the fire, clamped at zero. A dead fire ends the run with
 * defeat immediately. Returns the damage actually applied.
 */
export function damageFire(world: WorldState, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 0;
  }

  const applied = Math.min(amount, Math.max(world.fireHp, 0));
  world.fireHp -= applied;
  if (world.fireHp <= 0) {
    world.fireHp = 0;
    for (const state of world.players.values()) {
      settleStoke(world, state);
    }
    endRun(world);
  }
  return applied;
}

/** True while a player can be chased and hit. */
export function isTargetable(state: { readonly hp: number; readonly downed: boolean }): boolean {
  return !state.downed && state.hp > 0;
}

/** Why a revive intent was refused; the requester only learns accepted or not. */
export type ReviveRejection =
  'alive' | 'self' | 'no_target' | 'target_alive' | 'expired' | 'phase' | 'range';

/** The verdict on one revive intent. A rejection never changes HP or downed. */
export type ReviveOutcome =
  | { readonly ok: true; readonly hp: number }
  | { readonly ok: false; readonly reason: ReviveRejection };

/**
 * Drains every downed player's bleedout for one night tick. A wisp beside the
 * fire drains at `revive.lightDrainFactor`, one out in the dark at full speed.
 * Clamping at zero leaves `downed` untouched: an expired player still counts as
 * down for the wipe and spectates until dawn.
 */
export function tickBleedout(
  world: WorldState,
  players: Iterable<ChaseablePlayer>,
  dtMs: number,
): void {
  const lightRadiusSquared = world.lightRadius * world.lightRadius;

  for (const player of players) {
    const state = world.players.get(player.id);
    if (state === undefined || !state.downed || state.bleedoutMs <= 0) {
      continue;
    }

    const insideLight = distanceSquared(player, CAMPSITE.fire) <= lightRadiusSquared;
    const factor = insideLight ? world.revive.lightDrainFactor : 1;
    state.bleedoutMs = Math.max(0, Math.round(state.bleedoutMs - dtMs * factor));
  }
}

/**
 * Validates one revive intent against the live room and grants it when every
 * server rule holds. Checks run in a fixed order so a refusal is deterministic:
 * the requester must be alive, not the target, and be a real target; the target
 * must be downed and unexpired; the run must be in a live night; and the two
 * positions must be within `rangePx + rangeTolerancePx`. A grant sets the
 * target to the run's revive percentage and counts the revive once.
 */
export function revivePlayer(
  world: WorldState,
  requesterId: string,
  targetId: string,
  positions: ReadonlyMap<string, { readonly x: number; readonly y: number }>,
): ReviveOutcome {
  const requester = world.players.get(requesterId);
  if (requester === undefined || !isTargetable(requester)) {
    return { ok: false, reason: 'alive' };
  }
  if (targetId === requesterId) {
    return { ok: false, reason: 'self' };
  }
  const target = world.players.get(targetId);
  if (target === undefined) {
    return { ok: false, reason: 'no_target' };
  }
  if (!target.downed) {
    return { ok: false, reason: 'target_alive' };
  }
  if (target.bleedoutMs <= 0) {
    return { ok: false, reason: 'expired' };
  }
  if (world.ended || world.phase !== NIGHT_PHASE.night) {
    return { ok: false, reason: 'phase' };
  }

  const from = positions.get(requesterId);
  const to = positions.get(targetId);
  if (from === undefined || to === undefined) {
    return { ok: false, reason: 'range' };
  }
  if (
    Math.hypot(from.x - to.x, from.y - to.y) >
    world.revive.rangePx + world.revive.rangeTolerancePx
  ) {
    return { ok: false, reason: 'range' };
  }

  const hp = Math.floor(statsFor(target.loadout, CARDS).maxHp * world.run.reviveHpPercent);
  target.downed = false;
  target.hp = hp;
  target.bleedoutMs = 0;
  target.reviveGraceUntilMs = world.simTimeMs + REVIVE_STALE_REPORT_GRACE_MS;
  requester.revives = Math.min(255, requester.revives + 1);
  return { ok: true, hp };
}

/**
 * Ends the run with defeat when the fire is out or every roster player is
 * downed. Never reopens an ended or dawn room; an empty roster leaves the room
 * open so a dropped player can rejoin until the sweep.
 */
export function evaluateEnd(world: WorldState, players: Iterable<{ id: string }>): void {
  if (world.ended || world.phase !== NIGHT_PHASE.night) {
    return;
  }
  checkDefeat(world, players);
}

function checkDefeat(world: WorldState, players: Iterable<{ id: string }>): boolean {
  if (world.fireHp <= 0) {
    endRun(world);
    return true;
  }

  let sawPlayer = false;
  for (const { id } of players) {
    sawPlayer = true;
    const state = world.players.get(id);
    if (state !== undefined && isTargetable(state)) {
      return false;
    }
  }

  if (sawPlayer) {
    endRun(world);
    return true;
  }
  return false;
}

/** Counts one kill for a player; Phase 4 calls this on an accepted death. */
export function recordKill(world: WorldState, playerId: string): void {
  ensurePlayer(world, playerId).kills += 1;
}

/**
 * Anchors a client-reported shot origin to the server-tracked avatar. A muzzle
 * beside the avatar is kept so the range check stays accurate; a forged or
 * unusable origin falls back to the avatar itself.
 */
export function clampShotOrigin(origin: Vec2, avatar: Vec2): Vec2 {
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
    return avatar;
  }
  if (Math.hypot(origin.x - avatar.x, origin.y - avatar.y) > SHOT_ORIGIN_TOLERANCE_PX) {
    return avatar;
  }
  return origin;
}

/**
 * Accepts a shot only when its sequence advances the player's last one, so a
 * replayed or forged duplicate never fans out twice. There is no time check:
 * the pistol's cadence is the client's business (GDD §16), and the first shot
 * of a room may start at any positive sequence.
 *
 * The optional origin is remembered for {@link SHOT_ORIGIN_HISTORY} shots so a
 * later hit report can be measured from the muzzle that fired it.
 */
export function registerShot(
  world: WorldState,
  playerId: string,
  seq: number,
  origin?: Vec2,
): boolean {
  if (!Number.isInteger(seq) || seq < 1) {
    return false;
  }

  const last = world.shotSeq.get(playerId);
  if (last !== undefined && seq <= last) {
    return false;
  }

  world.shotSeq.set(playerId, seq);
  if (origin !== undefined) {
    rememberShotOrigin(world, playerId, seq, origin);
  }
  return true;
}

/** Stores one origin, dropping the oldest once the bounded history is full. */
function rememberShotOrigin(world: WorldState, playerId: string, seq: number, origin: Vec2): void {
  let origins = world.shotOrigins.get(playerId);
  if (origins === undefined) {
    origins = new Map();
    world.shotOrigins.set(playerId, origins);
  }

  origins.set(seq, { x: origin.x, y: origin.y });
  while (origins.size > SHOT_ORIGIN_HISTORY) {
    const oldest = origins.keys().next();
    if (oldest.done) {
      break;
    }
    origins.delete(oldest.value);
    // Keep the per-sequence body set bounded with the origin it belongs to.
    world.hitBodies.get(playerId)?.delete(oldest.value);
  }
}

/** Records one damaged body for a shot sequence, capped like shot origins. */
function rememberHitBody(world: WorldState, playerId: string, seq: number, enemyId: number): void {
  let sequences = world.hitBodies.get(playerId);
  if (sequences === undefined) {
    sequences = new Map();
    world.hitBodies.set(playerId, sequences);
  }
  let bodies = sequences.get(seq);
  if (bodies === undefined) {
    bodies = new Set();
    sequences.set(seq, bodies);
  }
  bodies.add(enemyId);

  while (sequences.size > SHOT_ORIGIN_HISTORY) {
    const oldest = sequences.keys().next();
    if (oldest.done) {
      break;
    }
    sequences.delete(oldest.value);
  }
}

function findEnemy(world: WorldState, enemyId: number): EnemyState | undefined {
  return world.enemies.find((enemy) => enemy.id === enemyId);
}

/** Living players as chase targets, taken from the authoritative roster. */
function rosterChaseTargets(world: WorldState): ChaseablePlayer[] {
  return [...world.players.entries()]
    .filter(([, state]) => isTargetable(state))
    .map(([id, state]) => ({ id, x: state.lastPosition.x, y: state.lastPosition.y }));
}

/**
 * Brings a boss into the world at a clear spawn point. The id comes from the
 * shared enemy id space so clients can report it as `enemyId` without a new
 * wire type, but the boss stays outside `world.enemies` and its cap.
 */
export function spawnBoss(world: WorldState, config: Boss, simNowMs: number): BossEntity | null {
  const point = chooseSpawnPoint(world, config.radius, rosterChaseTargets(world));
  if (point === null) {
    return null;
  }

  const maxHp = bossHpForPlayers(config, world.players.size);
  // Summons start on their own phase-one gate, not on the enrage timer.
  const summon = bossAttack(config, 'summon');
  const nextSummonAtMs = simNowMs + (summon?.phase1CooldownMs ?? config.enrage.atMs);
  const boss: BossEntity = {
    id: world.nextEnemyId,
    kind: config.kind,
    x: point.x,
    y: point.y,
    hp: maxHp,
    maxHp,
    phase: BOSS_PHASE.one,
    state: BOSS_STATE.warning,
    shieldUp: true,
    weakPointUntilMs: 0,
    staggerUntilMs: 0,
    warningUntilMs: simNowMs + config.warningMs,
    enragedAtMs: simNowMs + config.enrage.atMs,
    enraged: false,
    nextSummonAtMs,
    rewardsPaid: false,
    attackKind: BOSS_ATTACK_KIND.none,
    attackUntilMs: 0,
    attackImpactMs: 0,
    nextAttackAtMs: 0,
    facingRad: Math.atan2(CAMPSITE.fire.y - point.y, CAMPSITE.fire.x - point.x),
    attackStartedAtMs: 0,
    attackResolved: false,
    attackCooldownUntilMs: [0, 0, 0, 0, nextSummonAtMs],
    attackId: 0,
  };
  world.nextEnemyId += 1;
  world.boss = boss;
  return boss;
}

/** Switches the Warden to phase two once its HP crosses the content threshold. */
function enterPhaseTwo(world: WorldState, boss: BossEntity, simNowMs: number): void {
  const config = bossByKind(boss.kind);
  if (config === undefined) {
    return;
  }
  boss.phase = BOSS_PHASE.two;
  boss.state = BOSS_STATE.staggered;
  boss.shieldUp = false;
  boss.staggerUntilMs = simNowMs + config.staggerMs;
  boss.weakPointUntilMs = simNowMs + config.weakPointMs;
  const summon = bossAttack(config, 'summon');
  if (summon !== undefined) {
    const nextSummonAtMs = simNowMs + summon.phase2CooldownMs;
    boss.nextSummonAtMs = nextSummonAtMs;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = nextSummonAtMs;
  }
  boss.attackKind = BOSS_ATTACK_KIND.none;
  boss.attackUntilMs = 0;
  boss.attackImpactMs = 0;
  boss.attackStartedAtMs = 0;
  boss.attackResolved = false;
  boss.attackId = 0;
  boss.nextAttackAtMs = boss.staggerUntilMs;
  world.boss = boss;
}

/**
 * Pays the death rewards exactly once: embers at the corpse, a fire heal, and
 * one banked pick for every connected player (downed players included). Ending
 * the night here means death wins a race against the night clock.
 */
function killBoss(world: WorldState, boss: BossEntity, position: Vec2): void {
  if (boss.rewardsPaid) {
    return;
  }
  boss.rewardsPaid = true;
  boss.hp = 0;
  const config = bossByKind(boss.kind);
  if (config !== undefined) {
    for (let index = 0; index < config.rewards.embers; index += 1) {
      if (world.droppedEmbers.length >= MAX_EMBERS) {
        break;
      }
      world.droppedEmbers.push({
        id: world.nextEmberId,
        x: position.x,
        y: position.y,
      });
      world.nextEmberId += 1;
    }
    world.fireHp = Math.min(world.fireMaxHp, world.fireHp + config.rewards.fireHeal);
    for (const state of world.players.values()) {
      state.bankedPicks += config.rewards.bankedPicks;
    }
  }
  world.boss = null;
  endNight(world);
}

/**
 * Validates one hit report and applies it when accepted. Checks run in a fixed
 * order so a refusal is deterministic and never mutates HP:
 *
 * 1. `downed` — the shooter must exist and be targetable.
 * 2. `duplicate` — a shot sequence may damage one body only once.
 * 3. `pierce` — a shot sequence may touch at most `stats.pierce + 1` distinct
 *    bodies, so a piercing shot is not mistaken for a rate-limit abuse.
 * 4. `rate` — the per-player bucket admits at most {@link HIT_RATE_LIMIT}
 *    accepted hits per {@link HIT_RATE_WINDOW_MS}; only accepted hits count.
 * 5. `no_enemy` — the id must still name a live enemy.
 * 6. `damage` — finite, positive, and no more than the shooter's loadout
 *    ceiling: `stats.damage * stats.outsideLightDamageMultiplier`, lifted by
 *    `revive.lastEmberDamagePct` only while two or more roster players are
 *    downed. Night Eyes is trusted outside the light, so the outside-light
 *    multiplier is the cap rather than a penalty the server re-checks; the
 *    client owns its own distance to the fire.
 * 7. `range` — the hit must be within pistol range plus the collision radii of
 *    the accepted shot origin for its sequence; a hit without a matching shot
 *    is measured from the reporter's position.
 *
 * A hit without a sequence keeps the global bucket only: older callers stay
 * valid, and omitting `seq` cannot bypass the global cap.
 *
 * An accepted hit clamps at 0 HP and removes the enemy through
 * {@link killEnemy}, which is idempotent, then counts one kill and awards ember
 * pity at the enemy's last position. A Cinder killed before its fuse expires
 * never detonates: the enemy is simply gone.
 */
export function acceptHit(
  world: WorldState,
  playerId: string,
  enemyId: number,
  damage: number,
  from: Vec2,
  nowMs: number,
  seq?: number,
): HitOutcome {
  const enemy = findEnemy(world, enemyId);
  const boss = world.boss !== null && world.boss.id === enemyId ? world.boss : null;
  const target: EnemyState | BossEntity | undefined = boss ?? enemy ?? undefined;
  const enemyHp = target?.hp ?? 0;
  const shooter = world.players.get(playerId);
  if (shooter === undefined || !isTargetable(shooter)) {
    return { accepted: false, reason: 'downed', enemyHp };
  }

  const stats = statsFor(shooter.loadout, CARDS);
  // Last Ember is roster state: only the server's down count may lift the
  // ceiling, by the same bonus the client applies to its damage report.
  const downedCount = [...world.players.values()].filter((player) => player.downed).length;
  const lastEmber = downedCount >= 2 ? 1 + world.revive.lastEmberDamagePct : 1;
  const maxDamage = stats.damage * stats.outsideLightDamageMultiplier * lastEmber;

  if (seq !== undefined) {
    const bodies = world.hitBodies.get(playerId)?.get(seq);
    if (bodies?.has(enemyId) === true) {
      return { accepted: false, reason: 'duplicate', enemyHp };
    }
    if (bodies !== undefined && bodies.size >= stats.pierce + 1) {
      return { accepted: false, reason: 'pierce', enemyHp };
    }
  }

  const cutoffMs = nowMs - HIT_RATE_WINDOW_MS;
  const recent = (world.hitTimes.get(playerId) ?? []).filter((atMs) => atMs > cutoffMs);
  world.hitTimes.set(playerId, recent);

  if (recent.length >= HIT_RATE_LIMIT) {
    return { accepted: false, reason: 'rate', enemyHp };
  }

  if (boss !== null && boss.state === BOSS_STATE.warning) {
    // Only the entry warning is untargetable. The phase-two stagger opens the
    // weak point, so a staggered boss must still accept hits.
    return { accepted: false, reason: 'no_enemy', enemyHp: boss.hp };
  }
  if (target === undefined) {
    return { accepted: false, reason: 'no_enemy', enemyHp: 0 };
  }

  if (boss !== null && boss.shieldUp && boss.attackKind === BOSS_ATTACK_KIND.wall) {
    const config = bossByKind(boss.kind);
    const wall = config === undefined ? undefined : bossAttack(config, 'wall');
    if (
      wall !== undefined &&
      world.simTimeMs >= boss.attackStartedAtMs + wall.windupMs &&
      world.simTimeMs < boss.attackImpactMs
    ) {
      const shotOrigin = seq === undefined ? undefined : world.shotOrigins.get(playerId)?.get(seq);
      const origin = shotOrigin ?? from;
      const dx = origin.x - boss.x;
      const dy = origin.y - boss.y;
      if (
        Math.hypot(dx, dy) > 0 &&
        withinArc(Math.atan2(dy, dx), boss.facingRad, wall.blockArcDeg)
      ) {
        return { accepted: false, reason: 'shield', enemyHp: boss.hp };
      }
    }
  }

  if (!Number.isFinite(damage) || damage <= 0 || damage > maxDamage + 1e-6) {
    return { accepted: false, reason: 'damage', enemyHp: target.hp };
  }

  const shotOrigin = seq === undefined ? undefined : world.shotOrigins.get(playerId)?.get(seq);
  const measuredFrom = shotOrigin ?? from;
  if (
    Math.hypot(target.x - measuredFrom.x, target.y - measuredFrom.y) >
    PISTOL.range + HIT_RANGE_TOLERANCE_PX
  ) {
    return { accepted: false, reason: 'range', enemyHp: target.hp };
  }

  const weakPoint = boss !== null && boss.weakPointUntilMs > world.simTimeMs ? 2 : 1;
  target.hp -= Math.min(damage * weakPoint, target.hp);
  const killed = target.hp <= 0;
  if (killed) {
    const lastPosition = { x: target.x, y: target.y };
    target.hp = 0;
    if (boss !== null) {
      killBoss(world, boss, lastPosition);
    } else {
      killEnemy(world, enemyId);
      recordKill(world, playerId);
      awardEmberDrop(world, shooter, target.kind, lastPosition);
    }
  } else if (boss !== null && boss.phase === BOSS_PHASE.one) {
    const config = bossByKind(boss.kind);
    const threshold = config === undefined ? 0 : boss.maxHp * config.phase2AtPct;
    if (boss.hp <= threshold) {
      enterPhaseTwo(world, boss, world.simTimeMs);
    }
  }

  if (seq !== undefined) {
    rememberHitBody(world, playerId, seq, enemyId);
  }
  recent.push(nowMs);
  return { accepted: true, enemyHp: target.hp, killed };
}

function distanceSquared(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function livingPlayers(world: WorldState, players: readonly ChaseablePlayer[]): ChaseablePlayer[] {
  const living: ChaseablePlayer[] = [];
  for (const player of players) {
    const state = world.players.get(player.id);
    if (state !== undefined && isTargetable(state)) {
      living.push(player);
    }
  }
  return living;
}

function nearestPlayer(
  enemy: EnemyState,
  living: readonly ChaseablePlayer[],
): ChaseablePlayer | null {
  let nearest: ChaseablePlayer | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const player of living) {
    const distance = distanceSquared(enemy, player);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = player;
    }
  }
  return nearest;
}

function farFromPlayers(point: Vec2, living: readonly ChaseablePlayer[]): boolean {
  for (const player of living) {
    if (Math.hypot(point.x - player.x, point.y - player.y) <= SPAWN_MIN_PLAYER_DISTANCE_PX) {
      return false;
    }
  }
  return true;
}

function clearOfObstacles(point: Vec2, radius: number): boolean {
  for (const obstacle of CAMPSITE.obstacles) {
    if (circleIntersectsRect(point, radius, obstacle)) {
      return false;
    }
  }
  return true;
}

/**
 * Picks one of the eight campsite points, preferring points more than 220 px
 * from every living player and clear for this kind's body. Falls back to any
 * clear point, then to null. The random draw keeps a seed reproducible.
 */
function chooseSpawnPoint(
  world: WorldState,
  radius: number,
  living: readonly ChaseablePlayer[],
): Vec2 | null {
  const far = CAMPSITE.spawnPoints.filter((point) => farFromPlayers(point, living));
  const farClear = far.filter((point) => clearOfObstacles(point, radius));
  const anyClear = CAMPSITE.spawnPoints.filter((point) => clearOfObstacles(point, radius));
  const open = farClear.length > 0 ? farClear : anyClear;
  if (open.length === 0) {
    return null;
  }

  const index = Math.min(open.length - 1, Math.floor(world.random() * open.length));
  return open[index] ?? null;
}

/**
 * Builds one enemy at an already-chosen point with the night and roster scaling.
 * Kept separate so the dev `spawnAt` cannot duplicate the HP formula.
 */
function createEnemy(
  world: WorldState,
  config: Enemy,
  point: Vec2,
  rosterSize: number,
): EnemyState {
  const playerScale = 1 + ENEMY_HP_PER_PLAYER * Math.max(0, rosterSize - 1);
  const nightScale = 1 + ENEMY_HP_PER_NIGHT * (world.night - 1);
  const hp = config.hp * nightScale * playerScale;

  const enemy: EnemyState = {
    id: world.nextEnemyId,
    kind: config.kind,
    x: point.x,
    y: point.y,
    hp,
    maxHp: hp,
    behavior: config.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
  };
  world.nextEnemyId += 1;
  world.enemies.push(enemy);
  return enemy;
}

/**
 * Spawns one enemy of `kind` at a legal point, scaled for the current night and
 * roster size. Returns null at the cap or when no clear point exists.
 *
 * Callers that loop must pass an array: a Map iterator would be consumed by the
 * first spawn.
 */
export function spawnEnemy(
  world: WorldState,
  kind: number,
  players: Iterable<ChaseablePlayer>,
): EnemyState | null {
  const config = enemyByKind(kind);
  if (config === undefined || world.enemies.length >= MAX_ENEMIES) {
    return null;
  }

  const roster = [...players];
  const living = livingPlayers(world, roster);
  const point = chooseSpawnPoint(world, config.radius, living);
  if (point === null) {
    return null;
  }

  return createEnemy(world, config, point, roster.length);
}

/**
 * Dev helper: spawns one enemy of `kind` at exactly `point`, with the same HP
 * scaling as {@link spawnEnemy}. The caller validates the point; an unknown kind
 * or a full field returns null so no caller can exceed {@link MAX_ENEMIES}.
 */
export function spawnEnemyAt(
  world: WorldState,
  kind: number,
  point: Vec2,
  players: Iterable<ChaseablePlayer>,
): EnemyState | null {
  const config = enemyByKind(kind);
  if (config === undefined || world.enemies.length >= MAX_ENEMIES) {
    return null;
  }

  const roster = [...players];
  return createEnemy(world, config, point, roster.length);
}

/**
 * Starts night one once a room has at least one player: the scripted opening
 * pack (one Shade and five Swarmlings) and the first pressure pulse scheduled.
 * A room with no players stays unstarted so its clock cannot run.
 */
export function startCombat(world: WorldState, players: Iterable<ChaseablePlayer>): void {
  if (world.started || world.ended) {
    return;
  }
  const roster = [...players];
  if (roster.length === 0) {
    return;
  }

  world.started = true;
  world.boss = null;
  world.lastBossAttack = null;
  world.night = 1;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = world.nights[0]?.durationMs ?? 0;
  world.dawnRemainingMs = 0;
  world.pulseRemainingMs = NIGHT_PULSE_MS;
  world.carriedPoints = 0;
  for (const state of world.players.values()) {
    state.stokeStartMs = null;
  }
  closeStokeChannel(world);
  world.lightRadius = lightRadiusForNight(
    world.light.baseRadiusPx,
    world.light.shrinkPerNightPx,
    1,
  );

  // The familiar Shade leads so the first enemy every client draws is a shade;
  // night one then spends no pulse points on its tutorial swarm.
  spawnEnemy(world, SHADE.kind, roster);
  for (let spawned = 0; spawned < NIGHT_ONE_SWARMLINGS; spawned += 1) {
    spawnEnemy(world, SWARMLING.kind, roster);
  }
}

/**
 * Dev helper: establishes a complete, valid night state for `night` without
 * replaying the run. It is not a display flag: the ordinary simulation then
 * advances the fresh night, so clients see the same state a real run reaches.
 *
 * Live entities, dropped embers, carried points, and pending offers are cleared.
 * Loadouts, HP, kills, embers, tags, and banked picks are kept, and neither the
 * fire nor downed players are healed. Out-of-range nights and an ended room are
 * refused so the caller can report an error without mutating anything.
 */
export function jumpToNight(world: WorldState, night: number): boolean {
  if (world.ended) {
    return false;
  }
  if (!Number.isInteger(night) || night < 1 || night > world.nights.length) {
    return false;
  }

  const table = world.nights[night - 1];
  if (table === undefined) {
    return false;
  }

  world.enemies = [];
  world.boss = null;
  world.lastBossAttack = null;
  world.spawnQueue = [];
  world.projectiles = [];
  world.droppedEmbers = [];
  world.carriedPoints = 0;
  world.pulseRemainingMs = NIGHT_PULSE_MS;
  world.dawnRemainingMs = 0;
  world.offersIssued = false;
  world.phase = NIGHT_PHASE.night;
  world.night = night;
  world.nightRemainingMs = table.durationMs;
  world.started = true;
  world.ended = false;
  world.lightRadius = lightRadiusForNight(
    world.light.baseRadiusPx,
    world.light.shrinkPerNightPx,
    night,
  );

  for (const state of world.players.values()) {
    state.offer = [];
    state.picksRemaining = 0;
    state.ready = false;
    state.stokeStartMs = null;
  }
  closeStokeChannel(world);

  if (table.bossId !== undefined && table.bossId !== null) {
    const config = bossById(table.bossId);
    if (config !== undefined) {
      spawnBoss(world, config, world.simTimeMs);
    }
  }

  return true;
}

/** Removes an enemy; deaths are final for the night and an unknown id is a no-op. */
export function killEnemy(world: WorldState, enemyId: number): boolean {
  const index = world.enemies.findIndex((enemy) => enemy.id === enemyId);
  if (index === -1) {
    return false;
  }
  world.enemies.splice(index, 1);
  return true;
}

/** Dev helper: removes every enemy, queued spawn, and enemy projectile. */
export function clearEnemies(world: WorldState): void {
  world.enemies = [];
  world.spawnQueue = [];
  world.projectiles = [];
}

/**
 * Dev helper: resets the run in place for the current roster. Sockets and room
 * membership are the caller's business; this clears live entities, ground
 * embers, offers, pauses, time scale, the collision override, and every player's
 * combat state, restores the fire, and starts the ordinary night one.
 *
 * The caller reseeds `world.random` first when it wants a different seed, so a
 * restart is deterministic for a given seed and roster.
 */
export function restartRun(world: WorldState, players: Iterable<ChaseablePlayer>): void {
  const roster = [...players];

  world.enemies = [];
  world.boss = null;
  world.spawnQueue = [];
  world.projectiles = [];
  world.droppedEmbers = [];
  world.fields.clear();
  world.shotSeq.clear();
  world.shotOrigins.clear();
  world.hitBodies.clear();
  world.hitTimes.clear();
  for (const state of world.players.values()) {
    state.stokeStartMs = null;
  }
  world.players.clear();
  world.flareCharge = 0;
  world.flareLastStokerId = null;
  closeStokeChannel(world);
  world.lastFlare = null;
  world.lastBossAttack = null;

  world.nextEnemyId = 1;
  world.nextBossAttackId = 1;
  world.nextProjectileId = 1;
  world.nextEmberId = 1;
  world.nextFieldAtMs = 0;

  world.ended = false;
  world.paused = false;
  world.timeScale = 1;
  world.simTimeMs = 0;
  world.collisionEnabled = true;
  world.started = false;
  world.offersIssued = false;
  world.carriedPoints = 0;
  world.night = 1;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = world.nights[0]?.durationMs ?? 0;
  world.dawnRemainingMs = 0;
  world.pulseRemainingMs = NIGHT_PULSE_MS;
  world.fireHp = world.fireMaxHp;
  world.lightRadius = lightRadiusForNight(
    world.light.baseRadiusPx,
    world.light.shrinkPerNightPx,
    1,
  );

  for (const player of roster) {
    ensurePlayer(world, player.id);
  }
  startCombat(world, roster);

  // Clients report state every 50 ms, so a `downed: true, hp: 0` report from
  // before the restart can still arrive afterwards. Arm the same grace a revive
  // uses on every roster player so those stale reports are absorbed; a fresh
  // down after the grace still arms bleedout normally.
  for (const state of world.players.values()) {
    state.reviveGraceUntilMs = world.simTimeMs + REVIVE_STALE_REPORT_GRACE_MS;
  }
}

function rebuildFields(world: WorldState, living: readonly ChaseablePlayer[]): void {
  const keys = new Set<string>();
  for (const player of living) {
    world.fields.set(
      player.id,
      buildFlowField(CAMPSITE.obstacles, CAMPSITE.width, CAMPSITE.height, player),
    );
    keys.add(player.id);
  }
  world.fields.set(
    'fire',
    buildFlowField(CAMPSITE.obstacles, CAMPSITE.width, CAMPSITE.height, CAMPSITE.fire),
  );
  keys.add('fire');

  for (const key of world.fields.keys()) {
    if (!keys.has(key)) {
      world.fields.delete(key);
    }
  }
}

/** Moves an enemy one tick along a flow field toward the named target. */
function moveAlongField(
  world: WorldState,
  enemy: EnemyState,
  radius: number,
  speed: number,
  fieldKey: string,
  dtMs: number,
): void {
  const field = world.fields.get(fieldKey);
  if (field === undefined) {
    return;
  }

  const direction = sampleDirection(field, CAMPSITE.width, CAMPSITE.height, enemy);
  if (direction.x === 0 && direction.y === 0) {
    return;
  }

  const stepPx = (speed * dtMs) / 1000;
  const resolved = resolveCircleObstacles(
    { x: enemy.x + direction.x * stepPx, y: enemy.y + direction.y * stepPx },
    enemy,
    radius,
    CAMPSITE.obstacles,
    CAMPSITE.width,
    CAMPSITE.height,
  );
  enemy.x = resolved.x;
  enemy.y = resolved.y;
}

/** True when `angleRad` falls inside a symmetric arc around `facingRad`. */
function withinArc(angleRad: number, facingRad: number, arcDeg: number): boolean {
  if (arcDeg >= 360) {
    return true;
  }
  let difference = Math.abs(angleRad - facingRad) % (Math.PI * 2);
  if (difference > Math.PI) {
    difference = Math.PI * 2 - difference;
  }
  return difference <= (arcDeg / 2) * (Math.PI / 180) + 1e-9;
}

/** Pure shape test shared by server fire damage and client-side attack tests. */
export function bossAttackContains(
  attack: Pick<BossAttackEvent, 'x' | 'y' | 'angle' | 'radius' | 'arcDeg'>,
  point: Vec2,
): boolean {
  const dx = point.x - attack.x;
  const dy = point.y - attack.y;
  const distance = Math.hypot(dx, dy);
  if (attack.radius <= 0 || distance > attack.radius) {
    return false;
  }
  if (distance === 0) {
    return true;
  }
  return withinArc(Math.atan2(dy, dx), attack.angle, attack.arcDeg);
}

/** Finds a boss attack by its content id; the attack array order is not contractual. */
function bossAttack<Id extends BossAttack['id']>(
  config: Boss,
  id: Id,
): Extract<BossAttack, { id: Id }> | undefined {
  return config.attacks.find(
    (attack): attack is Extract<BossAttack, { id: Id }> => attack.id === id,
  );
}

/** Maps a wire attack kind to its content id. */
function bossAttackForKind(config: Boss, kind: BossAttackKind): BossAttack | undefined {
  switch (kind) {
    case BOSS_ATTACK_KIND.bash:
      return bossAttack(config, 'bash');
    case BOSS_ATTACK_KIND.wall:
      return bossAttack(config, 'wall');
    case BOSS_ATTACK_KIND.slam:
      return bossAttack(config, 'slam');
    case BOSS_ATTACK_KIND.summon:
      return bossAttack(config, 'summon');
    default:
      return undefined;
  }
}

/** True when the phase and shield permit one attack kind, regardless of cooldown. */
function bossAttackReadyIgnoringCooldown(boss: BossEntity, kind: BossAttackKind): boolean {
  if (kind === BOSS_ATTACK_KIND.slam) {
    return boss.phase === BOSS_PHASE.two;
  }
  if (kind === BOSS_ATTACK_KIND.wall) {
    return boss.shieldUp && boss.phase === BOSS_PHASE.one;
  }
  return true;
}

/** True when the boss may start one attack kind at this sim time. */
function bossAttackReady(boss: BossEntity, kind: BossAttackKind, simNowMs: number): boolean {
  return (
    simNowMs >= (boss.attackCooldownUntilMs[kind] ?? 0) &&
    bossAttackReadyIgnoringCooldown(boss, kind)
  );
}

/**
 * Starts one attack at the current sim time. A deterministic seam for tests and
 * dev verbs; the natural scheduler calls it once the boss reaches the standoff.
 */
export function startBossAttack(
  world: WorldState,
  kind: BossAttackKind,
  simNowMs: number,
): boolean {
  if (kind === BOSS_ATTACK_KIND.none) {
    return false;
  }
  const boss = world.boss;
  if (
    boss === null ||
    boss.state !== BOSS_STATE.active ||
    boss.attackKind !== BOSS_ATTACK_KIND.none
  ) {
    return false;
  }
  // An in-flight summon may finish, but enrage never starts another one.
  if (kind === BOSS_ATTACK_KIND.summon && boss.enraged) {
    return false;
  }
  const config = bossByKind(boss.kind);
  const attack = config === undefined ? undefined : bossAttackForKind(config, kind);
  if (config === undefined || attack === undefined || !bossAttackReady(boss, kind, simNowMs)) {
    return false;
  }

  let impactAtMs: number;
  let untilMs: number;
  let baseCooldownMs: number;
  let event: BossAttackEvent;
  switch (attack.id) {
    case 'bash':
      impactAtMs = simNowMs + attack.windupMs;
      untilMs = impactAtMs + attack.activeMs + attack.recoveryMs;
      baseCooldownMs = attack.cooldownMs;
      event = {
        attackId: world.nextBossAttackId,
        kind,
        x: boss.x,
        y: boss.y,
        angle: boss.facingRad,
        startedAtSimMs: simNowMs,
        impactAtSimMs: impactAtMs,
        radius: attack.rangePx,
        arcDeg: attack.arcDeg,
        damage: attack.playerDamage,
        fireDamage: attack.fireDamage,
        knockback: attack.knockbackPx,
      };
      break;
    case 'wall':
      impactAtMs = simNowMs + attack.windupMs + attack.durationMs;
      untilMs = impactAtMs + attack.recoveryMs;
      baseCooldownMs = attack.cooldownMs;
      event = {
        attackId: world.nextBossAttackId,
        kind,
        x: boss.x,
        y: boss.y,
        angle: boss.facingRad,
        startedAtSimMs: simNowMs,
        impactAtSimMs: impactAtMs,
        radius: 0,
        arcDeg: attack.blockArcDeg,
        damage: 0,
        fireDamage: 0,
        knockback: 0,
      };
      break;
    case 'slam':
      impactAtMs = simNowMs + attack.windupMs;
      untilMs = impactAtMs + attack.activeMs + attack.recoveryMs;
      baseCooldownMs = attack.cooldownMs;
      event = {
        attackId: world.nextBossAttackId,
        kind,
        x: boss.x,
        y: boss.y,
        angle: 0,
        startedAtSimMs: simNowMs,
        impactAtSimMs: impactAtMs,
        radius: attack.radiusPx,
        arcDeg: 360,
        damage: attack.playerDamage,
        fireDamage: attack.fireDamage,
        knockback: 0,
      };
      break;
    case 'summon':
      impactAtMs = simNowMs + attack.windupMs;
      untilMs = impactAtMs;
      baseCooldownMs =
        boss.phase === BOSS_PHASE.two ? attack.phase2CooldownMs : attack.phase1CooldownMs;
      event = {
        attackId: world.nextBossAttackId,
        kind,
        x: boss.x,
        y: boss.y,
        angle: boss.facingRad,
        startedAtSimMs: simNowMs,
        impactAtSimMs: impactAtMs,
        radius: 0,
        arcDeg: 360,
        damage: 0,
        fireDamage: 0,
        knockback: 0,
      };
      break;
  }

  boss.attackKind = kind;
  boss.attackStartedAtMs = simNowMs;
  boss.attackResolved = false;
  boss.attackImpactMs = impactAtMs;
  boss.attackUntilMs = untilMs;
  boss.attackCooldownUntilMs[kind] =
    untilMs + (boss.enraged ? baseCooldownMs * (1 - config.enrage.cooldownPct) : baseCooldownMs);
  if (attack.id === 'summon') {
    boss.nextSummonAtMs = boss.attackCooldownUntilMs[kind] ?? untilMs + baseCooldownMs;
  }
  boss.nextAttackAtMs = untilMs;
  boss.attackId = world.nextBossAttackId;
  world.nextBossAttackId += 1;
  world.lastBossAttack = event;
  return true;
}

/** Marches the boss along the fire field, optionally at a reduced speed. */
function marchBoss(
  world: WorldState,
  boss: BossEntity,
  config: Boss,
  distance: number,
  dtMs: number,
  speedPct = 1,
): void {
  if (distance <= config.standoffPx) {
    return;
  }
  const field = world.fields.get('fire');
  if (field === undefined) {
    return;
  }
  const direction = sampleDirection(field, CAMPSITE.width, CAMPSITE.height, boss);
  if (direction.x === 0 && direction.y === 0) {
    return;
  }

  const speed =
    config.speed * (boss.phase === BOSS_PHASE.two ? 1 + config.phase2SpeedPct : 1) * speedPct;
  const stepPx = Math.min((speed * dtMs) / 1000, distance - config.standoffPx);
  const resolved = resolveCircleObstacles(
    { x: boss.x + direction.x * stepPx, y: boss.y + direction.y * stepPx },
    boss,
    config.radius,
    CAMPSITE.obstacles,
    CAMPSITE.width,
    CAMPSITE.height,
  );
  boss.x = resolved.x;
  boss.y = resolved.y;
}

/**
 * Spawns a capped ring of adds around the boss after a summon's wind-up. Pulse
 * trash is not counted, but `spawnEnemyAt` still enforces `MAX_ENEMIES`.
 */
function resolveSummon(world: WorldState, boss: BossEntity, config: Boss): void {
  const summon = bossAttack(config, 'summon');
  if (summon === undefined) {
    return;
  }
  const phaseTwo = boss.phase === BOSS_PHASE.two;
  const kind = phaseTwo ? summon.phase2Kind : summon.phase1Kind;
  const add = enemyByKind(kind);
  if (add === undefined) {
    return;
  }

  const adds = world.enemies.filter((enemy) => enemy.bossAdd === true);
  let available = summon.totalCap - adds.length;
  if (!phaseTwo) {
    const swarmlings = adds.filter((enemy) => enemy.kind === summon.phase1Kind).length;
    available = Math.min(available, summon.phase1Cap - swarmlings);
  }
  const count = Math.min(
    phaseTwo ? summon.phase2Count : summon.phase1Count,
    Math.max(0, available),
  );
  if (count === 0) {
    return;
  }

  const ringPx = config.radius + add.radius + 8;
  const roster = rosterChaseTargets(world);
  const usedAngles = new Set<number>();
  for (let spawned = 0; spawned < count; spawned += 1) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const index = (spawned + attempt) % 8;
      if (usedAngles.has(index)) {
        continue;
      }
      const angle = boss.facingRad + (index * Math.PI) / 4;
      const point = {
        x: boss.x + Math.cos(angle) * ringPx,
        y: boss.y + Math.sin(angle) * ringPx,
      };
      if (
        point.x - add.radius < 0 ||
        point.y - add.radius < 0 ||
        point.x + add.radius > CAMPSITE.width ||
        point.y + add.radius > CAMPSITE.height ||
        !clearOfObstacles(point, add.radius)
      ) {
        continue;
      }
      const enemy = spawnEnemyAt(world, kind, point, roster);
      if (enemy !== null) {
        enemy.bossAdd = true;
        usedAngles.add(index);
        break;
      }
    }
  }
}

/**
 * One boss tick. Timers are simulated, never wall-clock. The body faces the
 * fire, attacks from its standoff, and otherwise marches along the fire flow
 * field. Attack hitboxes are broadcast for clients to resolve; only fire damage
 * is applied here.
 */
function advanceBoss(
  world: WorldState,
  boss: BossEntity,
  config: Boss,
  simNowMs: number,
  dtMs: number,
): void {
  if (boss.state === BOSS_STATE.warning) {
    if (simNowMs >= boss.warningUntilMs) {
      boss.state = BOSS_STATE.active;
    }
    return;
  }
  if (boss.state === BOSS_STATE.staggered) {
    if (simNowMs >= boss.staggerUntilMs) {
      boss.state = BOSS_STATE.active;
    }
    return;
  }
  if (boss.state !== BOSS_STATE.active) {
    return;
  }

  if (!boss.enraged && simNowMs >= boss.enragedAtMs) {
    boss.enraged = true;
    for (let index = 0; index < boss.attackCooldownUntilMs.length; index += 1) {
      const untilMs = boss.attackCooldownUntilMs[index] ?? 0;
      const remainingMs = Math.max(0, untilMs - simNowMs);
      boss.attackCooldownUntilMs[index] = simNowMs + remainingMs * (1 - config.enrage.cooldownPct);
    }
    boss.nextSummonAtMs =
      boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] ?? boss.nextSummonAtMs;
  }

  boss.facingRad = Math.atan2(CAMPSITE.fire.y - boss.y, CAMPSITE.fire.x - boss.x);
  const distance = Math.hypot(boss.x - CAMPSITE.fire.x, boss.y - CAMPSITE.fire.y);

  if (boss.attackKind !== BOSS_ATTACK_KIND.none) {
    const attack = bossAttackForKind(config, boss.attackKind);
    if (!boss.attackResolved && simNowMs >= boss.attackImpactMs) {
      if (attack?.id === 'bash' || attack?.id === 'slam') {
        const shape = {
          x: boss.x,
          y: boss.y,
          angle: attack.id === 'slam' ? 0 : boss.facingRad,
          radius: attack.id === 'bash' ? attack.rangePx : attack.radiusPx,
          arcDeg: attack.id === 'bash' ? attack.arcDeg : 360,
        };
        if (bossAttackContains(shape, CAMPSITE.fire)) {
          damageFire(world, attack.fireDamage);
        }
        if (attack.id === 'slam') {
          boss.weakPointUntilMs = simNowMs + config.weakPointMs;
        }
        boss.attackResolved = true;
      } else if (attack?.id === 'summon') {
        resolveSummon(world, boss, config);
        boss.attackResolved = true;
      }
    }

    if (simNowMs >= boss.attackUntilMs) {
      boss.attackKind = BOSS_ATTACK_KIND.none;
      boss.attackStartedAtMs = 0;
      boss.attackImpactMs = 0;
      boss.attackUntilMs = 0;
      boss.attackResolved = false;
      boss.attackId = 0;
      return;
    }

    if (boss.attackKind === BOSS_ATTACK_KIND.wall) {
      const wall = bossAttack(config, 'wall');
      if (
        wall !== undefined &&
        simNowMs >= boss.attackStartedAtMs + wall.windupMs &&
        simNowMs < boss.attackImpactMs
      ) {
        marchBoss(world, boss, config, distance, dtMs, wall.speedPct);
      }
    }
    return;
  }

  // The GDD marches the Warden to a standoff before it attacks. Starting from
  // spawn would fire a 70 px cone at a fire hundreds of pixels away.
  if (distance > config.standoffPx + 1 || simNowMs < boss.nextAttackAtMs) {
    marchBoss(world, boss, config, distance, dtMs);
    return;
  }

  // One fixed priority order; phase and availability filter it rather than
  // reorder it, so Wall preempts Bash in phase 1 and Slam preempts it in phase 2.
  const order: BossAttackKind[] = [
    BOSS_ATTACK_KIND.summon,
    BOSS_ATTACK_KIND.wall,
    BOSS_ATTACK_KIND.slam,
    BOSS_ATTACK_KIND.bash,
  ];
  for (const kind of order) {
    if (!bossAttackReady(boss, kind, simNowMs)) {
      continue;
    }
    if (kind === BOSS_ATTACK_KIND.summon && boss.enraged) {
      continue;
    }
    if (startBossAttack(world, kind, simNowMs)) {
      return;
    }
  }

  const enabled = order.filter(
    (kind) =>
      !(kind === BOSS_ATTACK_KIND.summon && boss.enraged) &&
      bossAttackReadyIgnoringCooldown(boss, kind),
  );
  if (enabled.length > 0) {
    boss.nextAttackAtMs = Math.min(...enabled.map((kind) => boss.attackCooldownUntilMs[kind] ?? 0));
  }
  marchBoss(world, boss, config, distance, dtMs);
}

/** Moves an enemy directly away from `target`, resolving obstacles. */
function moveAwayFrom(
  world: WorldState,
  enemy: EnemyState,
  target: Vec2,
  radius: number,
  speed: number,
  dtMs: number,
): void {
  const dx = enemy.x - target.x;
  const dy = enemy.y - target.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return;
  }

  const stepPx = (speed * dtMs) / 1000;
  const resolved = resolveCircleObstacles(
    { x: enemy.x + (dx / length) * stepPx, y: enemy.y + (dy / length) * stepPx },
    enemy,
    radius,
    CAMPSITE.obstacles,
    CAMPSITE.width,
    CAMPSITE.height,
  );
  enemy.x = resolved.x;
  enemy.y = resolved.y;
}

function pushContact(contacts: EnemyContactEvent[], event: EnemyContactEvent): void {
  if (contacts.length < MAX_CONTACT_EVENTS) {
    contacts.push(event);
  }
}

/** Chase behaviour: nearest player, or the fire for kinds that gnaw it. */
function advanceChaser(
  world: WorldState,
  enemy: EnemyState,
  config: Enemy,
  living: readonly ChaseablePlayer[],
  dtMs: number,
): void {
  const target = nearestPlayer(enemy, living);
  const fieldKey = target?.id ?? (config.fireDamage > 0 ? 'fire' : undefined);
  if (fieldKey === undefined) {
    return;
  }

  // An enemy already at the fire holds its ground and gnaws instead of walking
  // through the flames.
  if (Math.hypot(enemy.x - CAMPSITE.fire.x, enemy.y - CAMPSITE.fire.y) <= FIRE_DAMAGE_RANGE_PX) {
    return;
  }

  moveAlongField(world, enemy, config.radius, config.speed, fieldKey, dtMs);
}

/** Charger behaviour: run at the fire, light a fuse, and detonate. */
function advanceCharger(
  world: WorldState,
  enemy: EnemyState,
  config: Enemy,
  simNowMs: number,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  if (enemy.fuseAtMs > 0) {
    if (simNowMs < enemy.fuseAtMs) {
      return;
    }

    damageFire(world, config.fireDamage);
    pushContact(contacts, {
      enemyId: enemy.id,
      x: enemy.x,
      y: enemy.y,
      radius: config.detonateRadiusPx ?? config.radius,
      damage: config.fireDamage,
    });
    killEnemy(world, enemy.id);
    return;
  }

  if (Math.hypot(enemy.x - CAMPSITE.fire.x, enemy.y - CAMPSITE.fire.y) <= CINDER_FUSE_RANGE_PX) {
    enemy.fuseAtMs = simNowMs + CINDER_FUSE_MS;
    return;
  }

  moveAlongField(world, enemy, config.radius, config.speed, 'fire', dtMs);
}

/** Ranged behaviour: hold the band around `attackRangePx` and lob globs. */
function advanceRanged(
  world: WorldState,
  enemy: EnemyState,
  config: Enemy,
  living: readonly ChaseablePlayer[],
  simNowMs: number,
  dtMs: number,
): void {
  const target = nearestPlayer(enemy, living);
  if (target === null) {
    return;
  }

  const range = config.attackRangePx ?? 0;
  const distance = Math.hypot(target.x - enemy.x, target.y - enemy.y);

  if (distance > range * 1.15) {
    moveAlongField(world, enemy, config.radius, config.speed, target.id, dtMs);
  } else if (distance < range * 0.85) {
    moveAwayFrom(world, enemy, target, config.radius, config.speed, dtMs);
  }

  if (distance <= range && simNowMs >= enemy.nextAttackAtMs) {
    fireProjectile(world, enemy, config, target, simNowMs);
    enemy.nextAttackAtMs = simNowMs + (config.attackCooldownMs ?? 0);
  }
}

/** Adds one glob aimed at `target`; the wire caps projectiles at 24. */
function fireProjectile(
  world: WorldState,
  enemy: EnemyState,
  config: Enemy,
  target: Vec2,
  simNowMs: number,
): void {
  if (world.projectiles.length >= MAX_PROJECTILES) {
    return;
  }

  const dx = target.x - enemy.x;
  const dy = target.y - enemy.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return;
  }

  const speed = config.projectileSpeed ?? 0;
  world.projectiles.push({
    id: world.nextProjectileId,
    kind: enemy.kind,
    x: enemy.x,
    y: enemy.y,
    vx: (dx / length) * speed,
    vy: (dy / length) * speed,
    radius: config.projectileRadius ?? 0,
    damage: config.projectileDamage ?? 0,
    expiresAtMs: simNowMs + PROJECTILE_LIFETIME_MS,
    sourceEnemyId: enemy.id,
  });
  world.nextProjectileId += 1;
}

/** Moves every enemy one tick according to its content behaviour. */
function advanceEnemies(
  world: WorldState,
  living: readonly ChaseablePlayer[],
  simNowMs: number,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  // A snapshot avoids skipping a neighbour when a detonation removes an entry.
  const snapshot = world.enemies.slice();
  for (const enemy of snapshot) {
    if (world.ended) {
      return;
    }
    const config = enemyByKind(enemy.kind);
    if (config === undefined) {
      continue;
    }

    switch (config.behavior) {
      case 'charger':
        advanceCharger(world, enemy, config, simNowMs, dtMs, contacts);
        break;
      case 'ranged':
        advanceRanged(world, enemy, config, living, simNowMs, dtMs);
        break;
      case 'chase':
        advanceChaser(world, enemy, config, living, dtMs);
        break;
    }
  }
}

/**
 * Applies the per-second gnaw of every non-charger with fire damage standing at
 * the fire. Swarmlings and Spitters ignore the fire; a Cinder's damage comes
 * only from its detonation.
 */
function gnawFire(world: WorldState, dtMs: number): void {
  for (const enemy of world.enemies) {
    const config = enemyByKind(enemy.kind);
    if (config === undefined || config.behavior === 'charger' || config.fireDamage <= 0) {
      continue;
    }
    const distance = Math.hypot(enemy.x - CAMPSITE.fire.x, enemy.y - CAMPSITE.fire.y);
    if (distance <= FIRE_DAMAGE_RANGE_PX) {
      damageFire(world, (config.fireDamage * dtMs) / 1000);
    }
  }
}

/**
 * Moves every glob, dropping it on a wall, an obstacle, expiry, or a living
 * player. A player hit emits a contact with the glob's radius and damage; the
 * server never touches client-owned HP.
 */
function stepProjectiles(
  world: WorldState,
  living: readonly ChaseablePlayer[],
  simNowMs: number,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  const survivors: ProjectileState[] = [];

  for (const projectile of world.projectiles) {
    if (simNowMs >= projectile.expiresAtMs) {
      continue;
    }

    const x = projectile.x + (projectile.vx * dtMs) / 1000;
    const y = projectile.y + (projectile.vy * dtMs) / 1000;

    if (x < 0 || y < 0 || x > CAMPSITE.width || y > CAMPSITE.height) {
      continue;
    }

    let blocked = false;
    for (const obstacle of CAMPSITE.obstacles) {
      if (circleIntersectsRect({ x, y }, projectile.radius, obstacle)) {
        blocked = true;
        break;
      }
    }
    if (blocked) {
      continue;
    }

    projectile.x = x;
    projectile.y = y;

    const hit = living.some(
      (player) => Math.hypot(player.x - x, player.y - y) <= projectile.radius + PLAYER_RADIUS_PX,
    );
    if (hit) {
      pushContact(contacts, {
        enemyId: projectile.sourceEnemyId,
        x,
        y,
        radius: projectile.radius,
        damage: projectile.damage,
      });
      continue;
    }

    survivors.push(projectile);
  }

  world.projectiles = survivors;
}

/** Emits one contact hitbox per enemy whose per-kind cooldown has elapsed. */
function collectContacts(
  world: WorldState,
  living: readonly ChaseablePlayer[],
  simNowMs: number,
): EnemyContactEvent[] {
  const contacts: EnemyContactEvent[] = [];

  for (const enemy of world.enemies) {
    if (simNowMs < enemy.nextContactAtMs) {
      continue;
    }
    const config = enemyByKind(enemy.kind);
    if (config === undefined) {
      continue;
    }

    const trigger = config.radius + PLAYER_RADIUS_PX;
    const touching = living.some((player) => distanceSquared(enemy, player) <= trigger * trigger);
    if (!touching) {
      continue;
    }

    pushContact(contacts, {
      enemyId: enemy.id,
      x: enemy.x,
      y: enemy.y,
      radius: config.radius,
      damage: config.contactDamage,
    });
    enemy.nextContactAtMs = simNowMs + config.contactCooldownMs;
  }

  return contacts;
}

/**
 * Spends one night's pulse budget: the night's points plus any carried points,
 * scaled by roster size. Every pick is a uniformly random affordable kind whose
 * `firstNight` has arrived; the rest carries to the next pulse.
 *
 * Exported so the allocator can be tested without waiting for a tick.
 */
export function spendPulse(world: WorldState, players: Iterable<ChaseablePlayer>): void {
  const playerCount = Math.max(1, [...players].length);
  const table = world.nights[world.night - 1];
  const pulsePoints = table?.pulsePoints ?? 0;
  // While the Warden lives, its night spends only a fraction of its threat budget.
  const boss = world.boss;
  const pressurePct = boss === null ? 1 : (bossByKind(boss.kind)?.bossNightPressurePct ?? 1);
  let budget =
    world.carriedPoints +
    Math.floor(pulsePoints * pressurePct * (1 + PULSE_POINTS_PER_PLAYER * (playerCount - 1)));

  const eligible = ENEMIES.filter((enemy) => enemy.firstNight <= world.night);
  while (budget > 0) {
    const affordable = eligible.filter((enemy) => enemy.cost <= budget);
    if (affordable.length === 0) {
      break;
    }

    const index = Math.min(affordable.length - 1, Math.floor(world.random() * affordable.length));
    const choice = affordable[index];
    if (choice === undefined) {
      break;
    }
    budget -= choice.cost;
    world.spawnQueue.push(choice.kind);
  }

  world.carriedPoints = capCarriedPoints(budget);
}

/** Caps the points one night may carry; the cap keeps the next pulse sane. */
export function capCarriedPoints(points: number): number {
  return Math.min(CARRIED_POINTS_CAP, Math.max(0, points));
}

/** Spawns queued kinds while capacity and clear points remain. */
function drainSpawnQueue(world: WorldState, roster: readonly ChaseablePlayer[]): void {
  while (world.spawnQueue.length > 0 && world.enemies.length < MAX_ENEMIES) {
    const kind = world.spawnQueue[0];
    if (kind === undefined) {
      return;
    }
    if (spawnEnemy(world, kind, roster) === null) {
      return;
    }
    world.spawnQueue.shift();
  }
}

/**
 * Ends the night: clears the field, heals the fire, revives every downed player
 * at the run's revive percentage, tightens the light, and enters dawn. Every
 * player is then owed this dawn's pick plus any banked catch-up picks.
 */
export function endNight(world: WorldState): void {
  for (const state of world.players.values()) {
    settleStoke(world, state);
  }

  const charge = world.flareCharge;
  const tier = flareTier(charge);
  const kinds = kindsClearedByTier(tier);
  const clearedEnemies =
    charge <= 0 ? [] : world.enemies.filter((enemy) => kinds.includes(enemy.kind));
  const lastStoker =
    world.flareLastStokerId === null ? undefined : world.players.get(world.flareLastStokerId);
  const receiver = lastStoker ?? world.players.values().next().value;

  let emberHeal = 0;
  for (const enemy of clearedEnemies) {
    if (receiver === undefined) {
      continue;
    }
    const award = awardKillEmbers(
      receiver.emberPity,
      emberWeightForKill(enemy.kind),
      world.fireHp,
      world.fireMaxHp,
    );
    // The flare pays one ember per clear; the pity counter still advances so a
    // later ordinary kill can drop. Ignore award.drops here to avoid double-paying.
    receiver.emberPity = award.pity;
    const heal = Math.max(0, Math.min(world.fireMaxHp - world.fireHp, STOKE.emberHealPerCleared));
    world.fireHp += heal;
    emberHeal += heal;
  }

  world.lastFlare = { charge, tier, cleared: clearedEnemies.length, emberHeal };
  world.flareCharge = 0;
  world.flareLastStokerId = null;
  closeStokeChannel(world);

  world.enemies = [];
  world.boss = null;
  world.lastBossAttack = null;
  world.spawnQueue = [];
  world.projectiles = [];
  world.pulseRemainingMs = 0;
  world.nightRemainingMs = 0;

  world.fireHp = Math.min(world.fireMaxHp, world.fireHp + world.run.dawnFireHeal);

  for (const state of world.players.values()) {
    if (state.downed) {
      state.downed = false;
      state.hp = Math.floor(statsFor(state.loadout, CARDS).maxHp * world.run.reviveHpPercent);
      state.bleedoutMs = 0;
      state.reviveGraceUntilMs = world.simTimeMs + REVIVE_STALE_REPORT_GRACE_MS;
    }

    state.picksRemaining = 1 + state.bankedPicks;
    state.bankedPicks = 0;
    state.ready = false;
    state.offer = [];
  }

  world.lightRadius = Math.max(40, world.lightRadius - world.light.shrinkPerNightPx);
  world.phase = NIGHT_PHASE.dawn;
  world.dawnRemainingMs = world.run.dawnDurationMs;
  world.offersIssued = false;
}

/**
 * Issues one player's private dawn offer. No offer is issued outside dawn, when
 * no picks remain, or when every card is already maxed (which zeroes the picks
 * so the player is not stuck waiting).
 */
export function beginDawnOffer(world: WorldState, playerId: string): void {
  const state = world.players.get(playerId);
  if (state === undefined) {
    return;
  }

  if (world.phase !== NIGHT_PHASE.dawn || state.picksRemaining <= 0) {
    state.offer = [];
    return;
  }

  state.offer = [...buildOffer(CARDS, state.loadout, world.random)];
  if (state.offer.length === 0) {
    state.picksRemaining = 0;
  }
}

/** Applies one offered card, decrementing picks and clearing the offer. */
function takeOfferedCard(state: PlayerCombatState, cardId: string): boolean {
  const result = pickFromOffer(CARDS, state.loadout, state.offer, cardId);
  if (!result.ok) {
    return false;
  }

  state.loadout = result.loadout;
  state.tag = result.tag;
  state.picksRemaining -= 1;
  state.offer = [];
  return true;
}

/**
 * Validates and applies an explicit dawn pick. Only the current offer is legal,
 * and only during dawn.
 */
export function pickCard(world: WorldState, playerId: string, cardId: string): boolean {
  if (world.phase !== NIGHT_PHASE.dawn) {
    return false;
  }

  const state = world.players.get(playerId);
  if (state === undefined || state.picksRemaining <= 0) {
    return false;
  }

  return takeOfferedCard(state, cardId);
}

/**
 * Marks a player ready for the next night. Readying auto-picks every remaining
 * offer first; un-readying only clears the flag.
 */
export function setPlayerReady(world: WorldState, playerId: string, ready: boolean): void {
  if (world.phase !== NIGHT_PHASE.dawn) {
    return;
  }

  const state = world.players.get(playerId);
  if (state === undefined) {
    return;
  }

  if (!ready) {
    state.ready = false;
    return;
  }

  while (state.picksRemaining > 0) {
    if (state.offer.length === 0) {
      beginDawnOffer(world, playerId);
    }
    const cardId = autoPickCard(CARDS, state.loadout, state.offer);
    if (cardId === null || !takeOfferedCard(state, cardId)) {
      break;
    }
  }
  state.ready = true;
}

/** True only when every roster player has readied. */
export function allPlayersReady(world: WorldState, roster: Iterable<{ id: string }>): boolean {
  let sawPlayer = false;
  for (const player of roster) {
    sawPlayer = true;
    if (world.players.get(player.id)?.ready !== true) {
      return false;
    }
  }
  return sawPlayer;
}

/**
 * Auto-picks every outstanding offer for the whole roster. The dawn timeout
 * calls this before the next night so a pick is never lost to the clock.
 */
export function autoPickPending(world: WorldState, roster: Iterable<{ id: string }>): void {
  for (const player of roster) {
    const state = world.players.get(player.id);
    if (state === undefined) {
      continue;
    }

    while (state.picksRemaining > 0) {
      if (state.offer.length === 0) {
        beginDawnOffer(world, player.id);
      }
      const cardId = autoPickCard(CARDS, state.loadout, state.offer);
      if (cardId === null || !takeOfferedCard(state, cardId)) {
        break;
      }
    }
  }
}

/**
 * Grants a late joiner catch-up picks: one per two nights survived, capped at
 * three. Joining during a night banks them for the next dawn; joining during
 * dawn also adds the normal pick and issues the offer immediately.
 */
export function grantCatchUp(world: WorldState, playerId: string): number {
  const state = ensurePlayer(world, playerId);
  if (!world.started) {
    return 0;
  }

  const awarded = Math.min(CATCH_UP_PICKS_CAP, Math.floor(world.night / 2));

  if (world.phase === NIGHT_PHASE.dawn) {
    state.picksRemaining += 1 + awarded;
    state.ready = false;
    beginDawnOffer(world, playerId);
    return awarded;
  }

  if (world.phase === NIGHT_PHASE.night) {
    state.bankedPicks = Math.min(CATCH_UP_PICKS_CAP, state.bankedPicks + awarded);
    return awarded;
  }

  return 0;
}

/**
 * Leaves dawn for the next night, or ends the run in victory after the last one.
 */
export function startNextNight(world: WorldState): void {
  if (world.night >= world.nights.length) {
    world.phase = NIGHT_PHASE.victory;
    world.ended = true;
    world.enemies = [];
    world.boss = null;
    world.spawnQueue = [];
    world.projectiles = [];
    world.nightRemainingMs = 0;
    world.dawnRemainingMs = 0;
    return;
  }

  world.night += 1;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = world.nights[world.night - 1]?.durationMs ?? 0;
  world.dawnRemainingMs = 0;
  world.pulseRemainingMs = NIGHT_PULSE_MS;
  world.carriedPoints = 0;
  world.boss = null;
  world.lastBossAttack = null;
  const table = world.nights[world.night - 1];
  if (table !== undefined && table.bossId !== undefined && table.bossId !== null) {
    const config = bossById(table.bossId);
    if (config !== undefined) {
      spawnBoss(world, config, world.simTimeMs);
    }
  }
}

/**
 * One simulation tick. An ended room clears its field once and stays quiet; an
 * empty roster or an unstarted room freezes every clock.
 *
 * `nowMs` is supplied by the tick loop and stored on the world before any work:
 * no simulation code reads the wall clock directly. Gameplay deadlines still run on
 * {@link WorldState.simTimeMs}, so a paused or scaled room cannot let a wall-clock
 * jump rush an enemy attack, a fuse, or a projectile. The wall clock is only a
 * receipt-time fallback for stoke billing when the tick loop is starved.
 */
export function stepWorld(
  world: WorldState,
  players: Iterable<ChaseablePlayer>,
  nowMs: number,
  dtMs: number,
): EnemyContactEvent[] {
  world.wallClockMs = nowMs;
  // A channel opened before this room's first tick has no receipt yet; start its
  // wall clock here so a starved loop still bills from the real elapsed time.
  if (world.stokeChannelStartMs !== null && world.stokeChannelReceiptMs === null) {
    world.stokeChannelReceiptMs = nowMs;
  }
  if (world.ended) {
    world.enemies = [];
    world.boss = null;
    world.spawnQueue = [];
    world.projectiles = [];
    return [];
  }

  // A dev pause freezes every clock and entity without stopping snapshots.
  if (world.paused) {
    settleIneligibleStoke(world);
    return [];
  }

  const roster = [...players];
  if (roster.length === 0 || !world.started) {
    return [];
  }

  settleIneligibleStoke(world);

  const simNowMs = world.simTimeMs;
  world.simTimeMs += dtMs;

  if (world.phase === NIGHT_PHASE.dawn) {
    world.dawnRemainingMs -= dtMs;
    if (world.dawnRemainingMs <= 0) {
      autoPickPending(world, roster);
      startNextNight(world);
    }
    return [];
  }

  if (world.phase !== NIGHT_PHASE.night) {
    return [];
  }

  world.nightRemainingMs = Math.max(0, world.nightRemainingMs - dtMs);
  // A boss night runs until the Warden dies; the table clock is only a display floor.
  if (world.nightRemainingMs <= 0 && world.boss === null) {
    endNight(world);
    return [];
  }

  const living = livingPlayers(world, roster);

  world.pulseRemainingMs -= dtMs;
  while (world.pulseRemainingMs <= 0) {
    spendPulse(world, roster);
    world.pulseRemainingMs += NIGHT_PULSE_MS;
  }
  drainSpawnQueue(world, roster);

  if (simNowMs >= world.nextFieldAtMs) {
    rebuildFields(world, living);
    world.nextFieldAtMs = simNowMs + FIELD_INTERVAL_MS;
  }

  const boss = world.boss;
  if (boss !== null) {
    const config = bossByKind(boss.kind);
    if (config !== undefined) {
      advanceBoss(world, boss, config, simNowMs, dtMs);
    }
  }

  const contacts: EnemyContactEvent[] = [];
  advanceEnemies(world, living, simNowMs, dtMs, contacts);
  if (world.ended) {
    return [];
  }

  gnawFire(world, dtMs);
  if (world.fireHp <= 0) {
    endRun(world);
    return [];
  }

  stepProjectiles(world, living, simNowMs, dtMs, contacts);
  for (const contact of collectContacts(world, living, simNowMs)) {
    pushContact(contacts, contact);
  }

  // Drain the bleedout clock before the defeat check, so a player whose timer
  // runs out this tick still counts as down for the wipe.
  tickBleedout(world, roster, dtMs);

  if (checkDefeat(world, roster)) {
    return [];
  }

  return contacts.slice(0, MAX_CONTACT_EVENTS);
}
