/**
 * Shared types for the client game. Public helpers are re-exported from
 * `game.ts`; internal declarations live here so the focused controllers can
 * depend on a single type-only module without importing the `Game` class.
 */
import type {
  BossAttackMessage,
  HitMessage,
  RosterEntry,
  ShotMessage,
  SnapshotBoss,
  SnapshotEmber,
  SnapshotEnemy,
  SnapshotPlayer,
  SnapshotProjectile,
} from '@emberfall/shared';
import type { Loadout, PlayerStats, WeaponProfile } from '@emberfall/shared';
import type { CueId } from '../audio/cues';
import type { PlayCueOptions } from '../audio/types';
import type { AssetLoader } from '../render/assets';
import type { FollowCamera, CameraMode } from '../render/camera';
import type {
  ArenaVisual,
  ChainArcVisual,
  ConeBurstVisual,
  EmberVisual,
  EnemyVisual,
  GlobVisual,
  ProjectileVisual,
  ShotTrailVisual,
} from '../render/combat';
import type { BossBurstVisual, BossVisual } from '../render/boss';
import type { HelpPingMarker } from '../render/markers';
import type { MotionState } from '../render/motion';
import type { FlareBurstVisual, PlayerVisual, StokeArcVisual } from '../render/playfield';
import type { AfterimagePool, ScreenShake, VfxSystem } from '../render/vfx';
import type { Application, Container } from 'pixi.js';

import type { AmmoState } from './ammo';
import type { BossController } from './boss-controller';
import type { CombatController } from './combat-controller';
import type { DashState } from './dash';
import type { EntitySync } from './entity-sync';
import type { HealthState } from './health';
import type { KeyboardInput } from './input';
import type { SnapshotTimeline } from './interpolation';
import type { MovementState } from './movement';
import type { PlayerColors } from './player-color';
import type { Projectile } from './projectiles';
import type { ResolvedConditions } from './conditions';
import type { ReviveState } from './revive';
import type { StokeState } from './stoke';
import type { SimulationController } from './simulation-controller';

export interface LocalState {
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  readonly vx: number;
  readonly vy: number;
}

/** A shot without the player id, which `main` fills from the welcome message. */
export type ShotUpload = Omit<ShotMessage, 'type' | 'playerId'>;
export type HitUpload = Omit<HitMessage, 'type' | 'playerId'>;

export interface GameCallbacks {
  readonly sendShot: (shot: ShotUpload) => void;
  readonly sendHit: (hit: HitUpload) => void;
  /** Phase 4 wires this to the `revive` message; absent leaves the channel local. */
  readonly sendRevive?: (targetId: string) => void;
  /** Phase 4 wires this to the `helpPing` message. */
  readonly sendHelpPing?: () => void;
  /** Edge-triggered dawn-flare channel: one start and one stop per hold. */
  readonly sendStoke?: (phase: 'start' | 'stop', charge: number) => void;
}

/** Narrow audio surface the game needs; `AudioEngine` satisfies it structurally. */
export interface GameAudio {
  playCue(cueId: CueId, options?: PlayCueOptions): void;
  playWeaponFire(weaponId: string, options?: PlayCueOptions): void;
  playPing(pingId: string, options?: PlayCueOptions): void;
}

export interface GameOptions {
  /** Shared with the HUD so a player's color matches in both places. */
  readonly playerColors?: PlayerColors;
  /** `?camera=fixed` restores the shipped static view; the default is follow. */
  readonly cameraMode?: CameraMode;
  /** Optional so headless unit callers can construct a `Game` without audio. */
  readonly audio?: GameAudio;
}

export interface Trail {
  readonly visual: ShotTrailVisual;
}

export interface ConeBurst {
  readonly visual: ConeBurstVisual;
}

export interface ChainArc {
  readonly visual: ChainArcVisual;
}

export interface FlareBurst {
  readonly visual: FlareBurstVisual;
  readonly untilMs: number;
  readonly tier: number;
}

export interface BossBurst {
  readonly visual: BossBurstVisual;
  readonly untilMs: number;
}

export interface PendingBossAttack {
  readonly message: BossAttackMessage;
  readonly localReceivedAtMs: number;
}

/** One confirmed Dawn Bell pulse, queued for the Phase 5 ring/chime renderer. */
export interface BellPulseEvent {
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly healAmount: number;
  readonly localReceivedAtMs: number;
}

/** Smoothed rendered velocity for one actor, fed to the pure motion clock. */
export interface VisualMotion {
  readonly state: MotionState;
  lastX: number;
  lastY: number;
  lastAtMs: number;
  vx: number;
  vy: number;
}

/** Rendered-velocity tracker for the local avatar, whose motion is not smoothed. */
export interface LocalMotionTracker {
  readonly state: MotionState;
  lastX: number;
  lastY: number;
  lastAtMs: number;
}

export interface LocalShot {
  /** Carries its own damage and pierce, fixed at fire time and never re-read. */
  readonly projectile: Projectile;
}

export interface DebugState {
  night: number;
  phase: number;
  remainingMs: number;
  lightRadiusPx: number;
  ammoRounds: number;
  ammoMagazineSize: number;
  insideLight: boolean;
  particles: number;
  bleedoutMs: number;
  spectating: boolean;
  reviveTargetId: string | null;
  reviveProgressMs: number;
  reviveDurationMs: number;
  downed: boolean;
  flareCharge: number;
  stoking: boolean;
  /** Temporary overshield and Shared Warmth aura, for visual E2E checks. */
  shield?: number;
  aura?: boolean;
  camera: {
    mode: CameraMode;
    zoom: number;
    x: number;
    y: number;
  };
}

export interface DebugPlayer {
  id: string;
  name: string;
  x: number;
  y: number;
  downed: boolean;
  self: boolean;
  bleedoutMs: number;
}

export interface DebugEnemy {
  id: number;
  x: number;
  y: number;
  hp: number;
  slowed?: boolean;
}

/**
 * The state the focused controllers operate on. `Game` implements it directly
 * so controllers stay type-safe without a runtime import of `Game` (which would
 * close a cycle). Every member is deliberately a field or a plain method.
 */
export interface GameInternals {
  readonly localPlayerId: string;
  readonly callbacks: GameCallbacks;
  readonly playerColors: PlayerColors;
  readonly audio: GameAudio | undefined;
  readonly input: KeyboardInput;
  readonly timeline: SnapshotTimeline;
  readonly boss: BossController;
  readonly combat: CombatController;
  readonly entities: EntitySync;
  readonly simulation: SimulationController;
  readonly visuals: Map<string, PlayerVisual>;
  readonly rosterSlots: Map<string, number>;
  readonly enemyVisuals: Map<number, EnemyVisual>;
  readonly enemyVisualMaxHp: WeakMap<EnemyVisual, number>;
  readonly projectileVisuals: Map<number, ProjectileVisual>;
  readonly emberVisuals: Map<number, EmberVisual>;
  readonly globVisuals: Map<number, GlobVisual>;
  readonly remoteMotion: Map<string, VisualMotion>;
  readonly enemyMotion: Map<number, VisualMotion>;
  bossVisual: BossVisual | null;
  readonly bossBursts: BossBurst[];
  readonly appliedBossAttacks: Set<number>;
  nextLocalBossAttackId: number;
  pendingRoster: readonly RosterEntry[] | null;
  world: Container;
  backgroundLayer: Container;
  groundEffectLayer: Container;
  enemyLayer: Container;
  bossLayer: Container;
  emberLayer: Container;
  playerLayer: Container;
  globLayer: Container;
  projectileLayer: Container;
  effectLayer: Container;
  vfx: VfxSystem | undefined;
  afterimages: AfterimagePool | undefined;
  arena: ArenaVisual | undefined;
  artLoader: AssetLoader | null;
  app: Application | undefined;
  localState: MovementState;
  aimRad: number;
  pointer: { x: number; y: number } | null;
  firing: boolean;
  seq: number;
  nextFireAtMs: number;
  ammo: AmmoState;
  wasReloading: boolean;
  dash: DashState;
  projectiles: LocalShot[];
  latestEnemies: readonly SnapshotEnemy[];
  latestPlayers: readonly SnapshotPlayer[];
  latestEmbers: readonly SnapshotEmber[];
  latestGlobs: readonly SnapshotProjectile[];
  latestBoss: SnapshotBoss | null;
  previousBoss: SnapshotBoss | null;
  latestBossAttack: PendingBossAttack | null;
  /** Confirmed pulses awaiting VFX; drained by the presentation layer. */
  readonly bellPulses: BellPulseEvent[];
  /** Last locally rolled crit, consumed by the Phase 5 hit-flash accent. */
  lastHitCrit: boolean;
  lastHitCritAtMs: number;
  serverTimeOffsetMs: number;
  serverTimeOffsetKnown: boolean;
  lastCarriedEmbers: number;
  lightRadiusPx: number;
  night: number;
  phase: number;
  remainingMs: number;
  loadout: Loadout;
  /** The equipped weapon, resolved from snapshot/loadout wire ids for the HUD and audio. */
  activeWeapon: WeaponProfile;
  stats: PlayerStats;
  conditions: ResolvedConditions;
  lastDamageAtMs: number;
  trails: Trail[];
  /** Cone bursts and chain lightning owned by the firing controller. */
  coneBursts: ConeBurst[];
  chainArcs: ChainArc[];
  /** Weapon id of the last shot; a change cancels the old weapon's stream. */
  combatWeaponId: string;
  /** Last ember emission per burning actor, capped to the 3 Hz flash rule. */
  readonly burnGateAtMs: Map<string, number>;
  nextProjectileUid: number;
  health: HealthState;
  bleedoutMs: number;
  damagedThisFrame: boolean;
  revive: ReviveState;
  readonly reviveBursts: Map<string, number>;
  stoke: StokeState;
  stokeEligible: boolean;
  flareCharge: number;
  readonly stokeState: { charge: number; charging: boolean };
  fireAlive: boolean;
  readonly flareBursts: FlareBurst[];
  readonly stokeArc: StokeArcVisual;
  helpPing: { readonly marker: HelpPingMarker; readonly untilMs: number } | null;
  ended: boolean;
  debugInvulnerable: boolean;
  readonly reducedMotion: boolean;
  readonly shake: ScreenShake;
  readonly camera: FollowCamera;
  readonly localMotion: LocalMotionTracker;
  lastLocalX: number;
  lastLocalY: number;
  localMotionAtMs: number;
  dashAfterimagesLeft: number;
  nextAfterimageAtMs: number;
  hitStopUntilMs: number;
  destroyed: boolean;

  nextSeq(): number;
  getStokeState(nowMs?: number): { charge: number; charging: boolean };
  effectiveLightRadiusPx(): number;
  isInsideLight(): boolean;
  applyConditions(): void;
}
