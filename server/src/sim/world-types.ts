/**
 * Shared server simulation state interfaces and result types.
 *
 * Types only: every sibling module imports these with `import type`, so this
 * file never participates in a runtime import cycle.
 */
import type {
  EnemyBehavior,
  LightSettings,
  Night,
  ReviveSettings,
  RunSettings,
} from '@emberfall/content';
import type {
  ArenaId,
  BossAttackKind,
  BossPhase,
  BossState,
  ChainArcMessage,
  DifficultyPreset,
  Vec2,
} from '@emberfall/shared';

import type { GroundEmber } from './embers.ts';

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
  /**
   * Total enemy HP this player has removed with accepted hits and their burn
   * ticks, clamped to the HP actually removed per hit. Ambient damage (arena
   * hazards, the dawn flare) credits nobody. Optional so older test literals
   * stay valid; `ensurePlayer` always initializes it in the live simulation.
   */
  damage?: number;
  /**
   * Times this player has transitioned from alive to downed during the run.
   * Optional so older test literals stay valid; `ensurePlayer` always
   * initializes it in the live simulation.
   */
  downs?: number;
  /** Embers currently carried, never above `EMBER.carryCap`. */
  embers: number;
  /** Weighted kills since the last dropped ember. */
  emberPity: number;
  /** Owned dawn cards: card id to stack count. Weapon cards also record history. */
  loadout: Record<string, number>;
  /**
   * Active weapon content id. Optional so test literals created before weapon
   * swapping stay valid; `ensurePlayer` always sets it in the live simulation.
   */
  weaponId?: string;
  /** Tag of the most recent nonzero pick, or 0. This is all other players learn. */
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
  /**
   * Server mirror of the client's overshield. Optional so older test literals
   * stay valid; `ensurePlayer` always initializes it in the live simulation.
   */
  shield?: number;
  /** Sim time when the current overshield expires, 0 when none is active. */
  shieldUntilMs?: number;
  /**
   * Sim time until which an arena-hazard slow applies to this player (the
   * snapshot `slowed` bit). Optional so older test literals stay valid;
   * `ensurePlayer` always initializes it in the live simulation.
   */
  slowedUntilMs?: number;
}

/**
 * Server-owned burn damage over time on one target. The applier keeps kill
 * credit even after going down; `spreadCount` travels with the effect so a
 * burning death can ignite nearby targets exactly once.
 */
export interface BurnState {
  readonly dps: number;
  readonly remainingMs: number;
  readonly applierId: string;
  readonly spreadCount: number;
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
  /** Active burn; null when the enemy is not burning. */
  burn: BurnState | null;
  /** Movement slow applied by a Dawn Bell pulse; 0 when untouched. */
  slowPct?: number;
  /** Sim time left on that slow; 0 when it has expired. Optional for test literals. */
  slowRemainingMs?: number;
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
  /** Active burn; null when the boss is not burning. Burn bypasses Shield Wall. */
  burn: BurnState | null;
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
  /** Movement slow applied by a Dawn Bell pulse; attack timing is unaffected. */
  slowPct?: number;
  /** Sim time left on that slow; 0 when it has expired. Optional for test literals. */
  slowRemainingMs?: number;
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
  /** Hazard slow (ms) to apply when the contact resolves; absent means none. */
  readonly slowMs?: number;
}

/** Why a hit report was refused; the client only learns accepted or not. */
export type HitRejection =
  | 'rate'
  | 'duplicate'
  | 'pierce'
  | 'no_enemy'
  | 'shield'
  | 'damage'
  | 'range'
  | 'downed'
  | 'weapon';

/** The verdict on one hit report. A rejection never changes enemy HP. */
export type HitOutcome =
  | { readonly accepted: false; readonly reason: HitRejection; readonly enemyHp: number }
  | { readonly accepted: true; readonly enemyHp: number; readonly killed: boolean };

/** One target resolved by a cone tick or a chain jump. */
export interface ResolvedHit {
  readonly enemyId: number;
  readonly outcome: HitOutcome;
}

/** Secondary results of an accepted chain weapon hit. */
export interface ChainResult {
  readonly chainHits: readonly ResolvedHit[];
  readonly chainArc?: ChainArcMessage;
}

/**
 * An accepted hit may carry chain results; refusals keep the exact legacy shape
 * so existing hit-report callers are unaffected.
 */
export type HitOutcomeWithChain = HitOutcome & Partial<ChainResult>;

/** Why a server-resolved cone tick was refused. */
export type ConeRejection = 'rate' | 'phase' | 'downed' | 'weapon';

/** The full result of one server-resolved cone tick. */
export interface ConeTickResult {
  readonly accepted: boolean;
  readonly reason?: ConeRejection;
  readonly hits: readonly ResolvedHit[];
}

/** The full result of one server-resolved Dawn Bell pulse. */
export interface PulseTickResult {
  readonly accepted: boolean;
  readonly reason?: ConeRejection;
  readonly hits: readonly ResolvedHit[];
  /** Effective pulse radius, for the `bellPulse` VFX frame. */
  readonly radius: number;
  /** Heal amount for the wielder and allies inside the radius. */
  readonly healAmount: number;
}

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
  /** Difficulty preset locked for the run; absent means Blaze. */
  readonly preset?: DifficultyPreset;
  /** Arena locked for the run; absent or unknown means Campsite. */
  readonly arenaId?: ArenaId;
  /** Seed code the supplied random source came from. */
  readonly seed?: string;
  /** Run-history identity minted by the server for this run; absent means unrecorded. */
  readonly runId?: string;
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

/**
 * Chapel debris cycle: while waiting, `remainingMs` counts down to the next
 * telegraph; while telegraphing, the three pillar anchors warn before striking.
 */
export interface DebrisHazardState {
  readonly kind: 'debris';
  mode: 'wait' | 'telegraph';
  /** Ms left in the current mode: until telegraph starts, or until the strike. */
  remainingMs: number;
  /** Pillar-centre anchors picked for the current telegraph; empty while waiting. */
  anchors: Vec2[];
}

/** One pond thin-ice patch: closed → crack → open → closed (seeded rests). */
export interface ThinIcePatchState {
  xPx: number;
  yPx: number;
  phase: 'closed' | 'crack' | 'open';
  /** Ms left in the current phase. */
  remainingMs: number;
  /**
   * Enemy damage already dealt by this patch in the current open window,
   * keyed by enemy id; capped by the per-activation enemy cap.
   */
  damageDealt: Map<number, number>;
}

/** Pond thin-ice state: three independently cycling patches. */
export interface ThinIceHazardState {
  readonly kind: 'thinIce';
  patches: ThinIcePatchState[];
}

/** Server-owned arena hazard state; null on arenas without hazards (Campsite). */
export type ArenaHazards = DebrisHazardState | ThinIceHazardState;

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
  /** Per-shot hits per enemy id, bounded like shot origins. */
  hitBodies: Map<string, Map<number, Map<number, number>>>;
  /** Accepted hit timestamps per player for the rolling rate bucket. */
  hitTimes: Map<string, number[]>;
  /** Accepted cone tick time per player, for the per-player fire-rate guard. */
  coneLastTickAtMs: Map<string, number>;
  /** Accepted Dawn Bell pulse time per player, for the pulse cooldown. */
  pulseLastTickAtMs: Map<string, number>;
  random: () => number;
  /** Seed code the random source was built from; reported by the dev console. */
  seed: string;
  /**
   * Run-history identity for the current run, minted by the server at world
   * creation / restart and carried on snapshots. Empty means the run is not
   * recorded (no store, or a dev-console restart).
   */
  runId: string;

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
  /** Difficulty preset locked for this run; restarts keep it. */
  readonly preset: DifficultyPreset;
  /**
   * Arena locked for this run; restarts keep it. Optional so hand-built test
   * literals stay valid — `createWorld` always sets it (absent = Campsite).
   */
  readonly arenaId?: ArenaId;
  /** Arena hazard schedules for the locked arena; null when it has none. */
  hazards: ArenaHazards | null;
}

/** The parts of a client `state` report this module needs. */
export interface StateReport {
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly downed: boolean;
  /** Client-owned overshield mirror; optional for older report senders. */
  readonly shield?: number;
}

/** Why a stoke request was refused; the caller maps this to an error code. */
export type StokeRejection =
  'ended' | 'paused' | 'phase' | 'downed' | 'fire' | 'range' | 'not_stoking';

/** Why a revive intent was refused; the requester only learns accepted or not. */
export type ReviveRejection =
  'alive' | 'self' | 'no_target' | 'target_alive' | 'expired' | 'phase' | 'range';

/** The verdict on one revive intent. A rejection never changes HP or downed. */
export type ReviveOutcome =
  | {
      readonly ok: true;
      readonly hp: number;
      /** Overshield granted to the revived player, 0 when Kind Hands is absent. */
      readonly shield: number;
      /** Overshield granted to the reviver, 0 when Kind Hands is absent. */
      readonly reviverShield: number;
      /** Lifetime of both grants in ms, 0 when no shield was granted. */
      readonly shieldMs: number;
    }
  | { readonly ok: false; readonly reason: ReviveRejection };
