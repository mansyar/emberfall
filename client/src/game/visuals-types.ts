/**
 * Presentation (visual) types for the client game, split out of the former
 * `game-types.ts` hub (RM-26). This module deliberately does **not** import
 * `render/fx`: the game state below references combat visuals only
 * through the structural `*Shape`/`FadingFxVisual` interfaces, which the
 * concrete `render/fx` classes satisfy. That breaks the old
 * `game-types → render/fx` coupling, so render/fx changes no longer
 * ripple into simulation type modules. Depends on `core-types.ts`.
 */
import type { Arena } from '@emberfall/content';
import type {
  ArenaId,
  DifficultyPreset,
  Loadout,
  PlayerStats,
  RosterEntry,
  SnapshotBoss,
  SnapshotEmber,
  SnapshotEnemy,
  SnapshotHazard,
  SnapshotPlayer,
  SnapshotProjectile,
  WeaponProfile,
} from '@emberfall/shared';
import type { EnemyTell } from '../render/actors';
import type { AssetLoader } from '../render/assets';
import type { BossBurstVisual, BossVisual } from '../render/boss';
import type { FollowCamera } from '../render/camera';
import type { HelpPingMarker } from '../render/markers';
import type { MotionPose, MotionState } from '../render/motion';
import type { FlareBurstVisual, PlayerVisual, StokeArcVisual } from '../render/playfield';
import type { AfterimagePool, ScreenShake, VfxSystem } from '../render/vfx';
import type { Application, Container } from 'pixi.js';

import type { AmmoState } from './ammo';
import type { BossController } from './boss-controller';
import type { CombatController } from './combat-controller';
import type {
  BellPulseEvent,
  GameAudio,
  GameCallbacks,
  LocalShot,
  PendingBossAttack,
} from './core-types';
import type { DashState } from './dash';
import type { EntitySync } from './entity-sync';
import type { HealthState } from './health';
import type { KeyboardInput } from './input';
import type { SnapshotTimeline } from './interpolation';
import type { MovementState } from './movement';
import type { PlayerColors } from './player-color';
import type { ResolvedConditions } from './conditions';
import type { ReviveState } from './revive';
import type { StokeState } from './stoke';
import type { SimulationController } from './simulation-controller';

/**
 * The surface a fading combat-FX visual (`ShotTrailVisual`, `ConeBurstVisual`,
 * `ChainArcVisual` in `render/fx`) must offer the firing controller.
 * Structural on purpose: this module never imports those classes.
 */
export interface FadingFxVisual {
  readonly container: Container;
  readonly expired: boolean;
  update(nowMs: number): void;
  destroy(): void;
}

export interface Trail {
  readonly visual: FadingFxVisual;
}

export interface ConeBurst {
  readonly visual: FadingFxVisual;
}

export interface ChainArc {
  readonly visual: FadingFxVisual;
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

/** Structural surface of `EnemyVisual` (`render/fx`) as used via game state. */
export interface EnemyVisualShape {
  readonly container: Container;
  readonly kind: number;
  setSlowed(slowed: boolean): void;
  setState(x: number, y: number, hp: number, maxHp: number): void;
  setMotion(pose: MotionPose): void;
  setTell(tell: EnemyTell, angleRad?: number): void;
  setHighContrastOutline(enabled: boolean): void;
  flash(nowMs: number): void;
  update(nowMs: number): void;
  destroy(): void;
}

/** Structural surface of `EmberVisual` (`render/fx`) as used via game state. */
export interface EmberVisualShape {
  readonly container: Container;
  setPosition(x: number, y: number): void;
  update(nowMs: number): void;
  destroy(): void;
}

/** Structural surface of `GlobVisual` (`render/fx`) as used via game state. */
export interface GlobVisualShape {
  readonly container: Container;
  setPosition(x: number, y: number): void;
  destroy(): void;
}

/** Structural surface of `ProjectileVisual` (`render/fx`) as used via game state. */
export interface ProjectileVisualShape {
  readonly container: Container;
  setPosition(x: number, y: number): void;
  destroy(): void;
}

/** Structural surface of the arena fire (`FireVisual`) as used via game state. */
export interface ArenaFireShape {
  setHp(hp: number, maxHp: number): void;
  update(nowMs: number): void;
}

/** Structural surface of the arena light (`LightVisual`) as used via game state. */
export interface ArenaLightShape {
  setRadius(radiusPx: number): void;
}

/** Structural surface of `ArenaVisual` (`render/arena`) as used via game state. */
export interface ArenaVisualShape {
  readonly container: Container;
  readonly fire: ArenaFireShape;
  readonly light: ArenaLightShape;
}

/**
 * The state the focused controllers operate on. `Game` implements it directly
 * so controllers stay type-safe without a runtime import of `Game` (which would
 * close a cycle). Every member is deliberately a field or a plain method.
 *
 * This aggregate spans core state and presentation state; it lives here so
 * the dependency direction stays visuals → core: `core-types.ts` never
 * imports render/Pixi visual types.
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
  readonly enemyVisuals: Map<number, EnemyVisualShape>;
  readonly enemyVisualMaxHp: WeakMap<EnemyVisualShape, number>;
  readonly projectileVisuals: Map<number, ProjectileVisualShape>;
  readonly emberVisuals: Map<number, EmberVisualShape>;
  readonly globVisuals: Map<number, GlobVisualShape>;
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
  arena: ArenaVisualShape | undefined;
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
  /** Locked difficulty preset from the latest snapshot; drives revive rate. */
  preset: DifficultyPreset;
  /** Locked arena id from the welcome/latest snapshot; snapshot wins. */
  arenaId: ArenaId;
  /** Resolved content arena for physics/rendering paths. */
  arenaContent: Arena;
  /** Live snapshot hazards (max 3, absent when none) for telegraphs/feel. */
  latestHazards: readonly SnapshotHazard[];
  /** Snapshot `slowed` flag for the local player (debris). */
  localSlowed: boolean;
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
  highContrastOutlines: boolean;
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
