/**
 * The in-room client: Pixi application, local simulation, and remote avatars.
 *
 * Authority stays where the GDD puts it (§16): this client owns its own position,
 * HP, projectiles, and damage reports; remote positions, enemies, and the fire
 * come from snapshots.
 */
import {
  CAMPSITE,
  CARDS,
  CINDER,
  enemyByKind,
  PISTOL,
  REVIVE,
  SHADE,
  SPITTER,
  STOKE,
  WARDEN,
} from '@emberfall/content';
import type {
  BossAttackMessage,
  EnemyContactMessage,
  HitMessage,
  HitResultMessage,
  RosterEntry,
  ShotEventMessage,
  ShotMessage,
  SnapshotEmber,
  SnapshotEnemy,
  SnapshotBoss,
  SnapshotMessage,
  SnapshotPlayer,
  SnapshotProjectile,
} from '@emberfall/shared';
import {
  BASE_MAX_HP,
  BOSS_ATTACK_KIND,
  BOSS_STATE,
  computeStats,
  DASH_SPEED,
  isInsideLight,
  NIGHT_PHASE,
  type Loadout,
  type LoadoutCard,
  type PlayerStats,
  type StatBase,
} from '@emberfall/shared';
import { Application, Container } from 'pixi.js';

import type { CueId } from '../audio/cues';
import type { PlayCueOptions } from '../audio/types';
import {
  AssetLoader,
  createPixiTextureLoader,
  loadArtManifest,
  readArtMode,
} from '../render/assets';
import { resolveTell, type EnemyTell } from '../render/actors';
import { FollowCamera, type CameraMode } from '../render/camera';
import {
  createArena,
  EmberVisual,
  EnemyVisual,
  GlobVisual,
  ProjectileVisual,
  ShotTrailVisual,
  type ArenaVisual,
} from '../render/combat';
import {
  createMotionState,
  motionOffsetForId,
  stepMotion,
  type MotionState,
} from '../render/motion';
import { BossBurstVisual, BOSS_BURST_MS, BossVisual } from '../render/boss';
import { createHelpPingMarker, type HelpPingMarker } from '../render/markers';
import { createAfterimageSink, ParticleSystem } from '../render/particles';
import {
  bleedoutRingRatio,
  createPlayfieldBackground,
  FlareBurstVisual,
  FLARE_BURST_MS,
  PlayerVisual,
  StokeArcVisual,
  type PlayerReviveState,
} from '../render/playfield';
import { AfterimagePool, ScreenShake, VfxSystem } from '../render/vfx';
import { loadUiFont } from '../ui/font';
import {
  canFire,
  cancelReload,
  consumeRound,
  createAmmo,
  reloadDurationMs,
  reloadProgress,
  resetAmmo,
  stepAmmo,
  type AmmoState,
} from './ammo';
import {
  bossFxEvents,
  bossImpactDue,
  resolveBossImpact,
  shouldCancelBossAttack,
  synthesizeBossAttack,
} from './boss';
import { moveWithCollision } from './collision';
import { canPlayerAct, canPlayerMove, isSpectating, moveSpeedFor } from './control';
import {
  KILL_HIT_STOP_MS,
  MOVE_SPEED_PX_PER_SEC,
  PISTOL_MUZZLE_OFFSET_PX,
  PLAYER_RADIUS_PX,
  PLAYFIELD_HEIGHT_PX,
  PLAYFIELD_WIDTH_PX,
} from './constants';
import { regenRatePerSecond, resolveConditions, type ResolvedConditions } from './conditions';
import { beginDash, dashCooldownRemainingMs, IDLE_DASH, stepDash, type DashState } from './dash';
import {
  adoptServerHealth,
  applyContact,
  FULL_HEALTH,
  reviveAt,
  stepRegen,
  type ContactPoint,
  type HealthState,
} from './health';
import { KeyboardInput } from './input';
import { SnapshotTimeline } from './interpolation';
import { directionFromInput, stepMovement, type MovementState } from './movement';
import { createPlayerColors, type PlayerColors } from './player-color';
import { advanceProjectile, type Projectile, type ProjectileTarget } from './projectiles';
import {
  bleedoutOnDown,
  countDowned,
  findReviveTarget,
  helpPingRemainingMs,
  IDLE_REVIVE,
  lastEmberDamageMultiplier,
  stepRevive,
  type ReviveState,
} from './revive';
import { IDLE_STOKE, isStokeAvailable, stokeChargeAt, stepStoke, type StokeState } from './stoke';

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

interface Trail {
  readonly visual: ShotTrailVisual;
}

interface FlareBurst {
  readonly visual: FlareBurstVisual;
  readonly untilMs: number;
  readonly tier: number;
}

interface BossBurst {
  readonly visual: BossBurstVisual;
  readonly untilMs: number;
}

interface PendingBossAttack {
  readonly message: BossAttackMessage;
  readonly localReceivedAtMs: number;
}

/** Smoothed rendered velocity for one actor, fed to the pure motion clock. */
interface VisualMotion {
  readonly state: MotionState;
  lastX: number;
  lastY: number;
  lastAtMs: number;
  vx: number;
  vy: number;
}

interface LocalShot {
  readonly projectile: Projectile;
  /** Damage fixed at fire time, so running out of the light cannot buff a bullet. */
  readonly damage: number;
  readonly pierce: number;
}

const BASE_PLAYER_STATS: StatBase = {
  maxHp: BASE_MAX_HP,
  moveSpeed: MOVE_SPEED_PX_PER_SEC,
  weapon: PISTOL,
};

/** The revive burst ring lives this long, measured from its message. */
const REVIVE_BURST_MS = 450;

function centeredState(): MovementState {
  return {
    x: CAMPSITE.fire.x,
    y: CAMPSITE.fire.y + 80,
    vx: 0,
    vy: 0,
  };
}

/**
 * World-space aim from a design-space pointer: inverts the camera transform
 * (with this frame's shake) so the shot lands under the crosshair. `null` means
 * the pointer sits exactly on the local player, where the previous aim is kept.
 */
export function aimRadFromPointer(
  pointer: { readonly x: number; readonly y: number },
  camera: Pick<FollowCamera, 'screenToWorld'>,
  local: { readonly x: number; readonly y: number },
  shake: { readonly x: number; readonly y: number },
): number | null {
  const aimPoint = camera.screenToWorld(pointer, shake);
  const dx = aimPoint.x - local.x;
  const dy = aimPoint.y - local.y;
  if (dx === 0 && dy === 0) {
    return null;
  }
  return Math.atan2(dy, dx);
}

export class Game {
  private readonly localPlayerId: string;
  private readonly callbacks: GameCallbacks;
  private readonly playerColors: PlayerColors;
  private readonly audio: GameAudio | undefined;
  private readonly input = new KeyboardInput(window);
  private readonly timeline = new SnapshotTimeline();
  private readonly visuals = new Map<string, PlayerVisual>();
  private readonly rosterSlots = new Map<string, number>();
  private readonly enemyVisuals = new Map<number, EnemyVisual>();
  /** Max HP each enemy visual was built with, so a recycled id rebuilds. */
  private readonly enemyVisualMaxHp = new WeakMap<EnemyVisual, number>();
  private readonly projectileVisuals = new Map<number, ProjectileVisual>();
  private readonly emberVisuals = new Map<number, EmberVisual>();
  private readonly globVisuals = new Map<number, GlobVisual>();
  private readonly remoteMotion = new Map<string, VisualMotion>();
  private readonly enemyMotion = new Map<number, VisualMotion>();
  private bossVisual: BossVisual | null = null;
  private readonly bossBursts: BossBurst[] = [];
  private readonly appliedBossAttacks = new Set<number>();
  /** Negative, decreasing ids mark attacks synthesized from a mid-join snapshot. */
  private nextLocalBossAttackId = -1;
  private pendingRoster: readonly RosterEntry[] | null = null;
  private readonly world = new Container();
  private readonly backgroundLayer = new Container();
  private readonly enemyLayer = new Container();
  private readonly bossLayer = new Container();
  private readonly emberLayer = new Container();
  private readonly playerLayer = new Container();
  private readonly globLayer = new Container();
  private readonly projectileLayer = new Container();
  private readonly effectLayer = new Container();
  private vfx: VfxSystem | undefined;
  private afterimages: AfterimagePool | undefined;
  private arena: ArenaVisual | undefined;
  private artLoader: AssetLoader | null = null;

  private app: Application | undefined;
  private localState: MovementState = centeredState();
  private aimRad = 0;
  private pointer: { x: number; y: number } | null = null;
  private firing = false;
  private seq = 0;
  private nextFireAtMs = 0;
  private ammo: AmmoState = createAmmo(PISTOL.magazineSize);
  private wasReloading = false;
  private dash: DashState = IDLE_DASH;
  private projectiles: LocalShot[] = [];
  private latestEnemies: readonly SnapshotEnemy[] = [];
  private latestPlayers: readonly SnapshotPlayer[] = [];
  private latestEmbers: readonly SnapshotEmber[] = [];
  private latestGlobs: readonly SnapshotProjectile[] = [];
  private latestBoss: SnapshotBoss | null = null;
  private previousBoss: SnapshotBoss | null = null;
  private latestBossAttack: PendingBossAttack | null = null;
  private serverTimeOffsetMs = 0;
  private serverTimeOffsetKnown = false;
  private lastCarriedEmbers = 0;
  private lightRadiusPx = 0;
  private night = 0;
  private phase: number = NIGHT_PHASE.night;
  private remainingMs = 0;
  private loadout: Loadout = {};
  private stats: PlayerStats = computeStats(BASE_PLAYER_STATS, {}, CARDS);
  private conditions: ResolvedConditions = resolveConditions(this.stats, false, 0);
  private lastDamageAtMs = Number.NEGATIVE_INFINITY;
  private trails: Trail[] = [];
  private nextProjectileUid = 1;
  private health: HealthState = FULL_HEALTH;
  private bleedoutMs = 0;
  private damagedThisFrame = false;
  private revive: ReviveState = IDLE_REVIVE;
  private readonly reviveBursts = new Map<string, number>();
  private stoke: StokeState = IDLE_STOKE;
  private stokeEligible = false;
  private flareCharge = 0;
  /** One presentation object mutated per frame; callers read it synchronously. */
  private readonly stokeState = { charge: 0, charging: false };
  /** Last fire HP adopted from a snapshot; no visual reads in the frame loop. */
  private fireAlive = true;
  private readonly flareBursts: FlareBurst[] = [];
  private readonly stokeArc = new StokeArcVisual();
  private helpPing: { readonly marker: HelpPingMarker; readonly untilMs: number } | null = null;
  private ended = false;
  private debugInvulnerable = false;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly shake = new ScreenShake(this.reducedMotion);
  private readonly camera: FollowCamera;
  private readonly localMotion: MotionState;
  private lastLocalX = 0;
  private lastLocalY = 0;
  private localMotionAtMs = 0;
  private dashAfterimagesLeft = 0;
  private nextAfterimageAtMs = 0;
  private hitStopUntilMs = 0;
  private destroyed = false;

  constructor(localPlayerId: string, callbacks: GameCallbacks, options: GameOptions = {}) {
    this.localPlayerId = localPlayerId;
    this.callbacks = callbacks;
    this.playerColors = options.playerColors ?? createPlayerColors();
    this.audio = options.audio;
    this.localMotion = createMotionState(motionOffsetForId(localPlayerId));
    this.camera = new FollowCamera(options.cameraMode ?? 'follow', {
      width: PLAYFIELD_WIDTH_PX,
      height: PLAYFIELD_HEIGHT_PX,
    });
  }

  async start(host: HTMLElement): Promise<void> {
    if (this.app !== undefined || this.destroyed) {
      return;
    }

    // Name tags use the pixel face; resolve it before the first Pixi text so
    // tags are not measured against the fallback font.
    await loadUiFont();
    if (this.destroyed) {
      return;
    }

    const app = new Application();
    await app.init({
      width: PLAYFIELD_WIDTH_PX,
      height: PLAYFIELD_HEIGHT_PX,
      antialias: true,
    });
    if (this.destroyed) {
      app.destroy({ removeView: true }, { children: true });
      return;
    }

    const loader = await this.startArt();
    if (this.destroyed) {
      app.destroy({ removeView: true }, { children: true });
      return;
    }
    this.artLoader = loader;
    for (const visual of this.visuals.values()) {
      visual.upgradeArt(loader);
    }
    this.backgroundLayer.addChild(createPlayfieldBackground(loader));
    this.arena = createArena(CAMPSITE, loader, this.reducedMotion);
    this.world.addChild(
      this.backgroundLayer,
      this.arena.container,
      this.emberLayer,
      this.enemyLayer,
      this.bossLayer,
      this.playerLayer,
      this.globLayer,
      this.projectileLayer,
      this.effectLayer,
    );
    app.stage.addChild(this.world);
    this.stokeArc.container.position.set(CAMPSITE.fire.x, CAMPSITE.fire.y);
    this.effectLayer.addChild(this.stokeArc.container);
    // Open on the player instead of panning in from the world origin.
    this.camera.snap({ x: this.localState.x, y: this.localState.y }, CAMPSITE);
    app.canvas.classList.add('playfield-canvas');
    host.append(app.canvas);

    this.app = app;
    if (this.pendingRoster !== null) {
      const roster = this.pendingRoster;
      this.pendingRoster = null;
      this.applyRoster(roster);
    }
    this.afterimages = new AfterimagePool(
      this.reducedMotion,
      3,
      createAfterimageSink(this.effectLayer),
    );
    if (loader !== null) {
      const particles = new ParticleSystem(this.effectLayer, loader, this.reducedMotion);
      this.vfx = new VfxSystem(particles, loader, this.reducedMotion);
    }
    app.canvas.addEventListener('pointermove', this.handlePointerMove);
    app.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('resize', this.handleResize);
    this.handleResize();

    app.ticker.add(this.handleTick);
  }

  /**
   * Art is optional. A missing manifest, a failed decode, or a disabled flag
   * leaves the shape renderer running; `start` must never reject for art.
   * The loader must be resolved before the world layers are built.
   */
  private async startArt(): Promise<AssetLoader | null> {
    if (readArtMode(window.location.search) !== 'on') {
      return null;
    }
    try {
      const manifest = await loadArtManifest();
      const loader = new AssetLoader(manifest, createPixiTextureLoader());
      await loader.preload();
      return loader;
    } catch (error) {
      console.warn('art disabled:', error);
      return null;
    }
  }

  /** Replaces the roster, keeping existing avatars so colors never flicker. */
  setRoster(roster: readonly RosterEntry[]): void {
    this.pendingRoster = roster;
    if (this.app === undefined) {
      // The first roster arrives before `start` has loaded the pixel font;
      // building name tags now would measure them against the fallback face.
      return;
    }
    this.applyRoster(roster);
  }

  private applyRoster(roster: readonly RosterEntry[]): void {
    const present = new Set(roster.map((entry) => entry.id));

    for (const [id, visual] of this.visuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      this.visuals.delete(id);
      this.remoteMotion.delete(id);
      this.playerColors.remove(id);
    }

    for (const [slot, entry] of roster.entries()) {
      this.rosterSlots.set(entry.id, slot);
      const visual = this.ensureVisual(entry.id, entry.displayName);
      if (entry.id === this.localPlayerId) {
        visual.setPosition(this.localState.x, this.localState.y);
        visual.setAim(this.aimRad);
      }
    }
  }

  pushSnapshot(message: SnapshotMessage): void {
    this.timeline.push({
      tick: message.tick,
      receivedAtMs: performance.now(),
      players: message.players,
      enemies: message.enemies,
    });
    this.latestEnemies = message.enemies;
    this.latestPlayers = message.players;
    this.latestEmbers = message.embers;
    this.latestGlobs = message.projectiles;
    if (Number.isFinite(message.serverTimeMs) && message.serverTimeMs > 0) {
      const offsetMs = message.serverTimeMs - performance.now();
      if (offsetMs !== 0) {
        this.serverTimeOffsetMs = offsetMs;
        this.serverTimeOffsetKnown = true;
      }
    }
    const bossFx = bossFxEvents(this.latestBoss, message.boss);
    this.previousBoss = this.latestBoss;
    this.latestBoss = message.boss;
    if (bossFx.shatter && message.boss !== null) {
      this.showBossBurst('shatter', message.boss.x, message.boss.y);
      this.vfx?.emit('impact', message.boss.x, message.boss.y);
    }
    if (bossFx.death !== null) {
      this.showBossBurst('death', bossFx.death.x, bossFx.death.y);
      this.vfx?.emit('death', bossFx.death.x, bossFx.death.y);
      this.latestBossAttack = null;
    }
    // A snapshot showing the boss gone, no attack, or a different active kind
    // cancels the local windup; a same-kind snapshot does not (F1).
    if (shouldCancelBossAttack(message.boss, this.latestBossAttack?.message ?? null)) {
      this.latestBossAttack = null;
    }
    // A mid-join client never receives the start event; rebuild the tell from
    // the snapshot itself. Synthesis happens only after the cancel check, so a
    // none snapshot can never resurrect a canceled attack (F2).
    if (
      this.latestBossAttack === null &&
      message.boss !== null &&
      message.boss.attackKind !== BOSS_ATTACK_KIND.none
    ) {
      const synthesized = synthesizeBossAttack(
        message.boss,
        message.serverTimeMs,
        this.nextLocalBossAttackId,
      );
      if (synthesized !== null) {
        this.nextLocalBossAttackId -= 1;
        this.latestBossAttack = { message: synthesized, localReceivedAtMs: performance.now() };
      }
    }
    this.night = message.night;
    this.remainingMs = message.remainingMs;
    const wasNight = this.phase === NIGHT_PHASE.night;
    this.phase = message.phase;
    if (wasNight && this.phase === NIGHT_PHASE.dawn) {
      // Dawn ends the night's magazine: the next night always starts loaded, so a
      // reload cancelled at the phase change can never leave a player at 0 rounds.
      this.ammo = resetAmmo(this.ammo);
    } else if (wasNight && this.phase !== NIGHT_PHASE.night) {
      // Victory or defeat: drop any reload in progress.
      this.ammo = cancelReload(this.ammo);
    }
    this.ended = message.ended;
    this.lightRadiusPx = message.lightRadius;
    this.applyConditions();
    const local = message.players.find((player) => player.id === this.localPlayerId);
    if (local !== undefined) {
      if (local.embers !== this.lastCarriedEmbers) {
        // Pickups, deposits, and downed drops all change the carried count; flash
        // locally so the change is visible without adding client authority.
        this.vfx?.emit('ember', this.localState.x, this.localState.y);
      }
      this.lastCarriedEmbers = local.embers;
      const wasDowned = this.health.downed;
      this.health = adoptServerHealth(
        this.health,
        local.hp,
        local.downed,
        this.stats.maxHp,
        this.phase === NIGHT_PHASE.dawn,
      );
      this.adoptBleedout(local.downed, local.bleedoutMs);
      if (this.health.downed) {
        this.ammo = cancelReload(this.ammo);
      } else if (wasDowned) {
        // A dawn revive hands back a loaded pistol, not a half-spent magazine.
        this.ammo = resetAmmo(this.ammo);
      }
    }
    if (message.ended) {
      this.ammo = cancelReload(this.ammo);
    }
    this.arena?.fire.setHp(message.fireHp, message.fireMaxHp);
    this.fireAlive = message.fireHp > 0;
    this.flareCharge = Number.isFinite(message.flareCharge)
      ? Math.max(0, Math.min(STOKE.maxCharge, Math.floor(message.flareCharge)))
      : 0;
  }

  /**
   * The server owns the bleedout clock. A downed local keeps its optimistic
   * timer until the snapshot confirms the down, so a fresh wisp never reads 0
   * and spectates early; a standing local clears it.
   */
  private adoptBleedout(serverDowned: boolean, bleedoutMs: number): void {
    if (!this.health.downed) {
      this.bleedoutMs = 0;
      return;
    }
    if (serverDowned && Number.isFinite(bleedoutMs)) {
      this.bleedoutMs = Math.max(0, bleedoutMs);
      return;
    }
    this.bleedoutMs = this.bleedoutMs > 0 ? this.bleedoutMs : REVIVE.bleedoutMs;
  }

  /**
   * Replaces the private loadout. Thicker Cloak raises max HP immediately while
   * current HP is kept (and only clamped down to the new cap), and any light
   * radius bonus applies at once.
   */
  applyLoadout(cards: readonly LoadoutCard[]): void {
    const loadout: Record<string, number> = {};
    for (const card of cards) {
      loadout[card.cardId] = card.stacks;
    }
    this.loadout = loadout;
    this.stats = computeStats(BASE_PLAYER_STATS, this.loadout, CARDS);
    this.health = {
      hp: Math.min(this.health.hp, this.stats.maxHp),
      downed: this.health.downed,
    };
    this.applyConditions();
  }

  getNight(): { night: number; phase: number; remainingMs: number } {
    return { night: this.night, phase: this.phase, remainingMs: this.remainingMs };
  }

  getMaxHp(): number {
    return this.stats.maxHp;
  }

  getHealth(): HealthState {
    return this.health;
  }

  /**
   * In-place reset after the server restarts the run. The room, roster, and Pixi
   * app stay; local combat state returns to the start of night one. Snapshots
   * alone cannot do this: `adoptServerHealth` ratchets HP down during a night
   * and only accepts a revive at dawn, so a downed client would stay down.
   */
  resetRun(): void {
    this.loadout = {};
    this.stats = computeStats(BASE_PLAYER_STATS, this.loadout, CARDS);
    this.conditions = resolveConditions(this.stats, false, 0);
    this.health = FULL_HEALTH;
    this.bleedoutMs = 0;
    this.revive = IDLE_REVIVE;
    this.stoke = IDLE_STOKE;
    this.stokeEligible = false;
    this.flareCharge = 0;
    this.fireAlive = true;
    this.stokeArc.reset();
    this.ammo = createAmmo(PISTOL.magazineSize);
    this.wasReloading = false;
    this.dash = IDLE_DASH;
    this.localState = centeredState();
    this.aimRad = 0;
    this.ended = false;
    this.firing = false;
    this.pointer = null;
    this.nextFireAtMs = 0;
    this.lastDamageAtMs = Number.NEGATIVE_INFINITY;
    this.damagedThisFrame = false;
    this.hitStopUntilMs = 0;
    this.night = 1;
    this.phase = NIGHT_PHASE.night;
    this.remainingMs = 0;

    this.projectiles = [];
    for (const visual of this.projectileVisuals.values()) {
      visual.container.removeFromParent();
      visual.destroy();
    }
    this.projectileVisuals.clear();

    for (const trail of this.trails) {
      trail.visual.container.removeFromParent();
      trail.visual.destroy();
    }
    this.trails = [];

    for (const visual of this.enemyVisuals.values()) {
      visual.container.removeFromParent();
      visual.destroy();
    }
    this.enemyVisuals.clear();
    this.enemyMotion.clear();
    this.clearBossVisual();
    for (const burst of this.bossBursts) {
      burst.visual.container.removeFromParent();
      burst.visual.destroy();
    }
    this.bossBursts.length = 0;
    this.latestBoss = null;
    this.previousBoss = null;
    this.latestBossAttack = null;
    this.appliedBossAttacks.clear();
    this.serverTimeOffsetMs = 0;
    this.serverTimeOffsetKnown = false;

    for (const visual of this.emberVisuals.values()) {
      visual.container.removeFromParent();
      visual.destroy();
    }
    this.emberVisuals.clear();

    for (const visual of this.globVisuals.values()) {
      visual.container.removeFromParent();
      visual.destroy();
    }
    this.globVisuals.clear();

    // Server ids restart at 1, so pre-restart frames and cached snapshot arrays
    // would feed recycled ids into a fresh night (and a removed enemy would emit
    // a death burst on it).
    this.timeline.reset(performance.now());
    this.latestPlayers = [];
    this.latestEnemies = [];
    this.latestEmbers = [];
    this.latestGlobs = [];
    this.lastCarriedEmbers = 0;

    this.reviveBursts.clear();
    for (const burst of this.flareBursts) {
      burst.visual.container.removeFromParent();
      burst.visual.destroy();
    }
    this.flareBursts.length = 0;
    this.clearHelpPing();
  }

  /** Phase 4's `revived` handler: the server grants the force-up, we apply it. */
  applyRevive(hp: number): void {
    this.health = reviveAt(this.health, hp, this.stats.maxHp);
    this.bleedoutMs = 0;
    this.revive = IDLE_REVIVE;
    this.ammo = resetAmmo(this.ammo);
  }

  /** Read-only revive presentation state for the HUD and the debug bridge. */
  getReviveState(): {
    readonly bleedoutMs: number;
    readonly spectating: boolean;
    readonly targetId: string | null;
    readonly channeling: boolean;
    readonly progressMs: number;
    readonly durationMs: number;
  } {
    return {
      bleedoutMs: this.bleedoutMs,
      spectating: isSpectating({ downed: this.health.downed, bleedoutMs: this.bleedoutMs }),
      targetId: this.revive.targetId,
      channeling: this.input.readInteract() && this.revive.targetId !== null,
      progressMs: this.revive.progressMs,
      durationMs: this.revive.durationMs,
    };
  }

  /** Snapshot display name, or null when the player is no longer listed. */
  getPlayerName(id: string): string | null {
    return this.latestPlayers.find((player) => player.id === id)?.name ?? null;
  }

  /** A revive completed: ring the target's avatar for 450 ms. */
  showReviveBurst(targetId: string): void {
    this.reviveBursts.set(targetId, performance.now() + REVIVE_BURST_MS);
  }

  /**
   * Read-only stoke presentation: snapshot charge unless this client is
   * charging, in which case the local gauge leads (the server only reports on
   * dawn). The value is integer 0..`STOKE.maxCharge` and never goes backwards
   * while a channel is open. Returns one reused object, so callers must read it
   * synchronously and must never store it.
   */
  getStokeState(nowMs: number = performance.now()): { charge: number; charging: boolean } {
    this.stokeState.charge = this.stoke.charging
      ? Math.max(this.flareCharge, stokeChargeAt(nowMs, this.stoke))
      : this.flareCharge;
    this.stokeState.charging = this.stoke.charging;
    return this.stokeState;
  }

  /** Whether E would open a channel this frame (for the idle prompt). */
  getStokeEligible(): boolean {
    return this.stokeEligible;
  }

  /** A dawn flare fired: show one fire-anchored ring for ~450 ms. */
  showFlareBurst(charge: number, tier: number): void {
    if (!Number.isFinite(charge) || charge <= 0) {
      return;
    }
    const visual = new FlareBurstVisual();
    visual.container.position.set(CAMPSITE.fire.x, CAMPSITE.fire.y);
    visual.setProgress(1, tier, this.reducedMotion);
    this.effectLayer.addChild(visual.container);
    this.flareBursts.push({
      visual,
      untilMs: performance.now() + FLARE_BURST_MS,
      tier,
    });
  }

  /** A downed player pinged: replace the previous marker, anchored in the world. */
  showHelpPing(_playerId: string, x: number, y: number): void {
    this.clearHelpPing();
    const marker = createHelpPingMarker(this.reducedMotion);
    marker.container.position.set(x, y);
    this.effectLayer.addChild(marker.container);
    this.helpPing = { marker, untilMs: performance.now() + REVIVE.pingTtlMs };
  }

  getDashCooldownMs(nowMs: number): number {
    return dashCooldownRemainingMs(this.dash, nowMs, this.stats.dashCooldownMs);
  }

  /** What the ammo line shows: rounds left, or reload progress 0..1. */
  getAmmoStatus(nowMs: number): {
    rounds: number;
    magazineSize: number;
    reloading: boolean;
    progress: number;
  } {
    return {
      rounds: this.ammo.rounds,
      magazineSize: this.ammo.magazineSize,
      reloading: this.ammo.reloading,
      progress: reloadProgress(this.ammo, nowMs),
    };
  }

  /**
   * Read-only telemetry for the browser E2E: the server's night clock, the
   * rendered light radius, and the local magazine. It never changes state.
   */
  getDebugState(): {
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
    camera: {
      mode: CameraMode;
      zoom: number;
      x: number;
      y: number;
    };
  } {
    return {
      night: this.night,
      phase: this.phase,
      remainingMs: this.remainingMs,
      lightRadiusPx: this.effectiveLightRadiusPx(),
      ammoRounds: this.ammo.rounds,
      ammoMagazineSize: this.ammo.magazineSize,
      insideLight: this.isInsideLight(),
      particles: this.vfx?.activeParticles ?? 0,
      bleedoutMs: this.bleedoutMs,
      spectating: isSpectating({ downed: this.health.downed, bleedoutMs: this.bleedoutMs }),
      reviveTargetId: this.revive.targetId,
      reviveProgressMs: this.revive.progressMs,
      reviveDurationMs: this.revive.durationMs,
      downed: this.health.downed,
      flareCharge: this.flareCharge,
      stoking: this.stoke.charging,
      camera: {
        mode: this.camera.mode,
        zoom: this.camera.zoom,
        x: this.camera.offset.x,
        y: this.camera.offset.y,
      },
    };
  }

  /** A Shade touched us: damage is ours to apply, but only within reach. */
  handleEnemyContact(message: EnemyContactMessage): void {
    this.applyLocalContact(message);
  }

  /**
   * The single local-damage path shared by enemy contacts and boss impacts
   * (client-owned HP per GDD §16). No damage is sent back to the server.
   */
  private applyLocalContact(
    contact: ContactPoint,
    knockbackPx: { x: number; y: number } = { x: 0, y: 0 },
  ): void {
    if (this.ended || this.debugInvulnerable) {
      return;
    }
    const wasDowned = this.health.downed;
    const next = applyContact(
      this.health,
      { x: this.localState.x, y: this.localState.y },
      contact,
      PLAYER_RADIUS_PX,
    );
    // Arm the optimistic bleedout on the alive-to-down edge; until the next
    // snapshot a zeroed timer would read as spectating and freeze the wisp.
    const armedMs = bleedoutOnDown(wasDowned, next.downed, REVIVE.bleedoutMs);
    if (armedMs !== null) {
      this.bleedoutMs = armedMs;
    }
    if (next !== this.health) {
      this.lastDamageAtMs = performance.now();
      this.vfx?.emit('hit', this.localState.x, this.localState.y);
      if (next.hp < this.health.hp) {
        this.audio?.playCue('player.hurt');
        this.damagedThisFrame = true;
        if (knockbackPx.x !== 0 || knockbackPx.y !== 0) {
          const pushed = moveWithCollision(
            { x: this.localState.x, y: this.localState.y },
            { x: this.localState.x + knockbackPx.x, y: this.localState.y + knockbackPx.y },
            PLAYER_RADIUS_PX,
            CAMPSITE,
          );
          this.localState = { ...this.localState, x: pushed.x, y: pushed.y };
        }
      }
    }
    this.health = next;
  }

  /** Server attack broadcast: scheduled on the local clock, resolved at impact. */
  pushBossAttack(message: BossAttackMessage, localReceivedAtMs: number): void {
    if (!this.serverTimeOffsetKnown) {
      this.serverTimeOffsetMs = message.startedAtMs - localReceivedAtMs;
    }
    if (this.latestBossAttack?.message.attackId === message.attackId) {
      return;
    }
    // A synthesized tell is provisional: the real server event supersedes it.
    // Preserve the applied marker so one attack can never damage twice.
    const prior = this.latestBossAttack;
    if (
      prior !== null &&
      prior.message.attackId < 0 &&
      this.appliedBossAttacks.has(prior.message.attackId)
    ) {
      this.appliedBossAttacks.add(message.attackId);
    }
    this.latestBossAttack = { message, localReceivedAtMs };
  }

  private applyBossImpact(nowMs: number): void {
    const pending = this.latestBossAttack;
    if (pending === null) {
      return;
    }
    const attack = pending.message;
    // resolveBossImpact marks the id applied before it checks geometry, so this
    // pre-check fires the impact cue once even when the player dodged the AoE.
    const resolvedImpact =
      (attack.attackKind === BOSS_ATTACK_KIND.bash ||
        attack.attackKind === BOSS_ATTACK_KIND.slam) &&
      bossImpactDue(attack, nowMs, this.serverTimeOffsetMs, this.appliedBossAttacks);
    const effect = resolveBossImpact(
      attack,
      nowMs,
      this.serverTimeOffsetMs,
      this.appliedBossAttacks,
      { x: this.localState.x, y: this.localState.y, radiusPx: PLAYER_RADIUS_PX },
    );
    if (resolvedImpact) {
      this.audio?.playCue('boss.impact');
    }
    if (effect === null) {
      return;
    }
    this.applyLocalContact(
      {
        x: attack.x,
        y: attack.y,
        radius: attack.radius,
        damage: effect.damage,
      },
      effect.knockback,
    );
  }

  getLocalState(): LocalState {
    return {
      x: this.localState.x,
      y: this.localState.y,
      aim: this.aimRad,
      vx: this.localState.vx,
      vy: this.localState.vy,
    };
  }

  /** Debug view: remote players interpolated from snapshots, plus us. */
  debugPlayers(): {
    id: string;
    name: string;
    x: number;
    y: number;
    downed: boolean;
    self: boolean;
    bleedoutMs: number;
  }[] {
    const nowMs = performance.now();
    const players = this.timeline.sample(nowMs, this.localPlayerId).map((player) => {
      const snapshot = this.latestPlayers.find((entry) => entry.id === player.id);
      return {
        id: player.id,
        name: player.name,
        x: player.x,
        y: player.y,
        downed: snapshot?.downed ?? false,
        self: false,
        bleedoutMs: snapshot?.bleedoutMs ?? 0,
      };
    });
    const self = this.latestPlayers.find((player) => player.id === this.localPlayerId);
    players.push({
      id: this.localPlayerId,
      name: self?.name ?? '',
      x: this.localState.x,
      y: this.localState.y,
      downed: this.health.downed,
      self: true,
      bleedoutMs: this.bleedoutMs,
    });
    return players;
  }

  /** Debug view of the Shades in the latest server snapshot. */
  debugEnemies(): { id: number; x: number; y: number; hp: number }[] {
    return this.latestEnemies.map((enemy) => ({
      id: enemy.id,
      x: enemy.x,
      y: enemy.y,
      hp: enemy.hp,
    }));
  }

  /**
   * Debug hook: reports one shot and its hit from the local muzzle, for an enemy
   * or the Warden. The server still checks sequence, damage, and range; the
   * caller spaces calls to stay inside the accepted hit rate.
   */
  debugAttackEnemy(enemyId: number): boolean {
    if (!canPlayerAct({ downed: this.health.downed, ended: this.ended })) {
      return false;
    }
    const enemy =
      this.latestEnemies.find((candidate) => candidate.id === enemyId) ??
      (this.latestBoss?.id === enemyId ? this.latestBoss : undefined);
    if (enemy === undefined) {
      return false;
    }

    const dx = enemy.x - this.localState.x;
    const dy = enemy.y - this.localState.y;
    const aim = dx === 0 && dy === 0 ? this.aimRad : Math.atan2(dy, dx);
    const origin = {
      x: this.localState.x + Math.cos(aim) * PISTOL_MUZZLE_OFFSET_PX,
      y: this.localState.y + Math.sin(aim) * PISTOL_MUZZLE_OFFSET_PX,
    };
    if (Math.hypot(enemy.x - origin.x, enemy.y - origin.y) > PISTOL.range) {
      return false;
    }

    const seq = this.nextSeq();
    this.callbacks.sendShot({ seq, x: origin.x, y: origin.y, aim });
    const downedCount = countDowned(this.latestPlayers, this.localPlayerId, this.health.downed);
    const damage = this.conditions.damage * lastEmberDamageMultiplier(downedCount >= 2);
    this.callbacks.sendHit({ enemyId, seq, damage });
    return true;
  }

  /** Debug hook: take the local avatar down without ending a teammate's room. */
  debugDown(): void {
    this.health = { hp: 0, downed: true };
    this.bleedoutMs = REVIVE.bleedoutMs;
  }

  /** Debug hook: ignore contact damage so the E2E can drive movement and kills. */
  debugInvulnerableOn(): void {
    this.debugSetInvulnerable(true);
  }

  /** Dev console: mirrors the server's `invuln` toggle for the local avatar. */
  debugSetInvulnerable(on: boolean): void {
    this.debugInvulnerable = on;
  }

  /** Another player fired: draw a short amber line unless it is our own shot. */
  handleShotEvent(message: ShotEventMessage): void {
    if (message.playerId === this.localPlayerId) {
      return;
    }
    this.audio?.playWeaponFire('ember_pistol', { remote: true });
    const visual = new ShotTrailVisual(message.x, message.y, message.aim, performance.now());
    this.effectLayer.addChild(visual.container);
    this.trails.push({ visual });
  }

  /** Accepted hits flash the enemy; a kill adds a short hit-stop and trauma shake. */
  handleHitResult(result: HitResultMessage): void {
    if (!result.accepted) {
      return;
    }
    // A hitResult is sent only to the reporting client, so every hit is local.
    this.audio?.playCue(result.killed ? 'combat.enemy_death' : 'combat.hit');
    const nowMs = performance.now();
    if (this.latestBoss?.id === result.enemyId) {
      // Boss hits have no enemyVisuals entry; spark at the boss instead of
      // falling through to the local avatar's position.
      const boss = this.latestBoss;
      this.bossVisual?.flash(nowMs);
      const x = this.bossVisual?.container.x ?? boss.x;
      const y = this.bossVisual?.container.y ?? boss.y;
      this.vfx?.emit('hit', x, y);
      if (result.killed) {
        this.hitStopUntilMs = nowMs + KILL_HIT_STOP_MS;
        this.shake.addTrauma(0.6);
      }
      return;
    }
    const visual = this.enemyVisuals.get(result.enemyId);
    const snapshot = this.latestEnemies.find((enemy) => enemy.id === result.enemyId);
    const x = visual?.container.x ?? snapshot?.x ?? this.localState.x;
    const y = visual?.container.y ?? snapshot?.y ?? this.localState.y;
    visual?.flash(nowMs);

    this.vfx?.emit('impact', x, y);
    this.vfx?.emit('hit', x, y);

    if (result.killed) {
      this.hitStopUntilMs = nowMs + KILL_HIT_STOP_MS;
      this.shake.addTrauma(0.6);
      this.vfx?.emit('death', x, y);
    }
  }

  private ensureVisual(id: string, name: string): PlayerVisual {
    const existing = this.visuals.get(id);
    if (existing !== undefined) {
      existing.setName(name);
      return existing;
    }

    const visual = new PlayerVisual(
      name,
      this.playerColors.colorFor(id, this.rosterSlots.get(id)),
      this.artLoader,
    );
    this.visuals.set(id, visual);
    this.playerLayer.addChild(visual.container);
    return visual;
  }

  /** Local velocity comes from the actual rendered movement delta. */
  private updateLocalMotion(nowMs: number, visual: PlayerVisual): void {
    const dtMs = this.localMotionAtMs === 0 ? 0 : nowMs - this.localMotionAtMs;
    let velocityX = this.localState.vx;
    let velocityY = this.localState.vy;
    if (dtMs > 0 && dtMs <= 500) {
      velocityX = ((this.localState.x - this.lastLocalX) / dtMs) * 1000;
      velocityY = ((this.localState.y - this.lastLocalY) / dtMs) * 1000;
    }

    visual.setMotion(stepMotion(this.localMotion, nowMs, velocityX, velocityY, this.reducedMotion));
    this.lastLocalX = this.localState.x;
    this.lastLocalY = this.localState.y;
    this.localMotionAtMs = nowMs;
  }

  private updateRemoteMotion(
    visual: PlayerVisual,
    id: string,
    x: number,
    y: number,
    nowMs: number,
  ): void {
    let motion = this.remoteMotion.get(id);
    if (motion === undefined) {
      motion = {
        state: createMotionState(motionOffsetForId(id)),
        lastX: x,
        lastY: y,
        lastAtMs: nowMs,
        vx: 0,
        vy: 0,
      };
      this.remoteMotion.set(id, motion);
    } else {
      this.smoothMotion(motion, x, y, nowMs);
    }
    visual.setMotion(stepMotion(motion.state, nowMs, motion.vx, motion.vy, this.reducedMotion));
  }

  private updateEnemyMotion(
    visual: EnemyVisual,
    id: number,
    x: number,
    y: number,
    nowMs: number,
  ): void {
    let motion = this.enemyMotion.get(id);
    if (motion === undefined) {
      motion = {
        state: createMotionState(motionOffsetForId(`enemy:${id}`)),
        lastX: x,
        lastY: y,
        lastAtMs: nowMs,
        vx: 0,
        vy: 0,
      };
      this.enemyMotion.set(id, motion);
    } else {
      this.smoothMotion(motion, x, y, nowMs);
    }
    visual.setMotion(stepMotion(motion.state, nowMs, motion.vx, motion.vy, this.reducedMotion));
  }

  /** 0.25 smoothed velocity; a >80 px jump is a teleport, not movement. */
  private smoothMotion(motion: VisualMotion, x: number, y: number, nowMs: number): void {
    const dtMs = nowMs - motion.lastAtMs;
    const dx = x - motion.lastX;
    const dy = y - motion.lastY;
    if (dtMs <= 0 || dtMs > 500 || Math.hypot(dx, dy) > 80) {
      motion.vx = 0;
      motion.vy = 0;
    } else {
      const rawVx = (dx / dtMs) * 1000;
      const rawVy = (dy / dtMs) * 1000;
      motion.vx += (rawVx - motion.vx) * 0.25;
      motion.vy += (rawVy - motion.vy) * 0.25;
    }
    motion.lastX = x;
    motion.lastY = y;
    motion.lastAtMs = nowMs;
  }

  private simulate(nowMs: number, deltaMS: number): void {
    const downed = this.health.downed;
    const spectating = isSpectating({ downed, bleedoutMs: this.bleedoutMs });
    const frozen = !canPlayerMove({ downed, bleedoutMs: this.bleedoutMs, ended: this.ended });
    const held = this.input.readInteract();
    // Advance the channel before the action gate so the E-press frame is armed
    // with this frame's target; reading the previous frame's id here would leak
    // one shot. Holding E on a target blocks fire, reload, and dash, never
    // movement.
    const downedCount = countDowned(this.latestPlayers, this.localPlayerId, downed);
    const lastEmber = downedCount >= 2;
    const target = downed
      ? null
      : findReviveTarget(this.localState, this.latestPlayers, this.localPlayerId);
    const step = stepRevive(
      this.revive,
      {
        held: held && !downed,
        damaged: this.damagedThisFrame,
        target,
        partySize: this.latestPlayers.length,
        lastEmber,
      },
      deltaMS,
    );
    this.revive = step.state;
    if (step.targetId !== null) {
      this.callbacks.sendRevive?.(step.targetId);
    }
    // Revive stepped first, so a downed ally always owns E. The stoke gates
    // block fire/reload/dash only (`blocked`); movement still uses `frozen`.
    const atFire =
      Math.hypot(this.localState.x - CAMPSITE.fire.x, this.localState.y - CAMPSITE.fire.y) <=
      STOKE.rangePx;
    const stokeConditions = {
      held,
      reviveTargetId: target?.id ?? null,
      downed,
      ended: this.ended,
      phase: this.phase,
      atFire,
      fireAlive: this.fireAlive,
      damaged: this.damagedThisFrame,
    };
    const stokeStep = stepStoke(this.stoke, stokeConditions, nowMs);
    this.stoke = stokeStep.state;
    this.stokeEligible = stokeStep.charging || isStokeAvailable(stokeConditions);
    if (stokeStep.charging) {
      this.audio?.playCue('campfire.stoke_tick');
    }
    if (stokeStep.send?.phase === 'stop' && stokeStep.send.charge > 0) {
      this.audio?.playCue('campfire.stoke_complete');
    }
    if (stokeStep.send !== null) {
      this.callbacks.sendStoke?.(stokeStep.send.phase, stokeStep.send.charge);
    }
    const channeling = held && this.revive.targetId !== null;
    if (channeling) {
      this.audio?.playCue('player.revive_tick');
    }
    const blocked =
      !canPlayerAct({ downed, ended: this.ended }) || channeling || stokeStep.charging;
    const movement = frozen
      ? { up: false, down: false, left: false, right: false }
      : this.input.read();
    if (this.input.consumePing() && downed && !spectating) {
      this.callbacks.sendHelpPing?.();
    }
    const lightRadiusPx = this.effectiveLightRadiusPx();
    const insideLight = isInsideLight(
      { x: this.localState.x, y: this.localState.y },
      CAMPSITE.fire,
      lightRadiusPx,
    );
    const conditions = resolveConditions(this.stats, insideLight, lightRadiusPx);
    this.conditions = conditions;

    if (blocked) {
      if (this.dash.active) {
        this.dash = { ...this.dash, active: false, elapsedMs: 0 };
      }
      this.ammo = cancelReload(this.ammo);
    } else if (this.input.consumeDash()) {
      const dashDirection = directionFromInput(movement);
      this.dash = beginDash(
        this.dash,
        nowMs,
        dashDirection,
        this.aimRad,
        conditions.dashCooldownMs,
      );
      if (this.dash.active) {
        this.audio?.playCue('combat.dash');
        const dashAngle = Math.atan2(this.dash.direction.y, this.dash.direction.x);
        this.vfx?.emit('dash', this.localState.x, this.localState.y, dashAngle);
        this.afterimages?.spawn(
          this.localState.x,
          this.localState.y,
          PLAYER_RADIUS_PX,
          this.visuals.get(this.localPlayerId)?.colorHex ??
            this.playerColors.colorFor(
              this.localPlayerId,
              this.rosterSlots.get(this.localPlayerId),
            ),
        );
        this.dashAfterimagesLeft = this.reducedMotion ? 0 : 2;
        this.nextAfterimageAtMs = nowMs + 40;
      }
    }

    const previous = { x: this.localState.x, y: this.localState.y };
    if (frozen) {
      this.localState = { x: previous.x, y: previous.y, vx: 0, vy: 0 };
    } else if (this.dash.active) {
      const stepped = stepDash(this.dash, previous, deltaMS, PLAYER_RADIUS_PX, CAMPSITE);
      this.dash = stepped.state;
      this.localState = {
        x: stepped.position.x,
        y: stepped.position.y,
        vx: this.dash.direction.x * DASH_SPEED,
        vy: this.dash.direction.y * DASH_SPEED,
      };
    } else {
      const stepped = stepMovement(
        this.localState,
        movement,
        deltaMS,
        moveSpeedFor(conditions.moveSpeed, downed),
      );
      const resolved = moveWithCollision(
        previous,
        { x: stepped.x, y: stepped.y },
        PLAYER_RADIUS_PX,
        CAMPSITE,
      );
      this.localState = { x: resolved.x, y: resolved.y, vx: stepped.vx, vy: stepped.vy };
    }

    if (this.dash.active && this.dashAfterimagesLeft > 0 && nowMs >= this.nextAfterimageAtMs) {
      this.afterimages?.spawn(
        previous.x,
        previous.y,
        PLAYER_RADIUS_PX,
        this.visuals.get(this.localPlayerId)?.colorHex ??
          this.playerColors.colorFor(this.localPlayerId, this.rosterSlots.get(this.localPlayerId)),
      );
      this.dashAfterimagesLeft -= 1;
      this.nextAfterimageAtMs += 40;
    }

    if (!this.health.downed && this.pointer !== null) {
      const aim = aimRadFromPointer(
        this.pointer,
        this.camera,
        this.localState,
        this.shake.sample(nowMs),
      );
      if (aim !== null) {
        this.aimRad = aim;
      }
    }

    this.ammo = stepAmmo(this.ammo, nowMs);
    if (this.firing && !blocked) {
      this.tryFire(nowMs, conditions, lastEmberDamageMultiplier(lastEmber));
    }

    if (this.phase === NIGHT_PHASE.night && !this.ended && !downed) {
      const rate = regenRatePerSecond(this.stats, insideLight, nowMs, this.lastDamageAtMs);
      this.health = stepRegen(this.health, rate, deltaMS, this.stats.maxHp);
    }

    if (!this.ended) {
      this.advanceProjectiles(deltaMS);
    }

    if (this.ammo.reloading && !this.wasReloading) {
      this.audio?.playCue('combat.reload');
    }
    this.wasReloading = this.ammo.reloading;
    this.damagedThisFrame = false;
  }

  private nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  /** The light radius the server reported plus any local light bonus. */
  private effectiveLightRadiusPx(): number {
    return this.lightRadiusPx + this.stats.lightRadiusFlat;
  }

  private isInsideLight(): boolean {
    const position = { x: this.localState.x, y: this.localState.y };
    return isInsideLight(position, CAMPSITE.fire, this.effectiveLightRadiusPx());
  }

  private applyConditions(): void {
    const lightRadiusPx = this.effectiveLightRadiusPx();
    this.conditions = resolveConditions(this.stats, this.isInsideLight(), lightRadiusPx);
    this.arena?.light.setRadius(lightRadiusPx);
  }

  private tryFire(
    nowMs: number,
    conditions: ResolvedConditions,
    damageMultiplier: number = 1,
  ): void {
    if (nowMs < this.nextFireAtMs || !canFire(this.ammo, nowMs)) {
      return;
    }
    this.nextFireAtMs = nowMs + 1000 / conditions.fireRatePerSecond;
    const reloadMs = reloadDurationMs(this.isInsideLight());
    this.ammo = consumeRound(this.ammo, nowMs, reloadMs);

    const muzzleX = this.localState.x + Math.cos(this.aimRad) * PISTOL_MUZZLE_OFFSET_PX;
    const muzzleY = this.localState.y + Math.sin(this.aimRad) * PISTOL_MUZZLE_OFFSET_PX;
    this.vfx?.emit('muzzle', muzzleX, muzzleY, this.aimRad);
    const seq = this.nextSeq();

    this.callbacks.sendShot({ seq, x: muzzleX, y: muzzleY, aim: this.aimRad });
    this.audio?.playWeaponFire('ember_pistol');

    const projectile: Projectile = {
      uid: this.nextProjectileUid,
      seq,
      x: muzzleX,
      y: muzzleY,
      aim: this.aimRad,
      travelledPx: 0,
      hits: [],
    };
    this.nextProjectileUid += 1;
    this.projectiles.push({
      projectile,
      damage: conditions.damage * damageMultiplier,
      pierce: this.stats.pierce,
    });

    const visual = new ProjectileVisual(projectile.aim, this.artLoader);
    visual.setPosition(projectile.x, projectile.y);
    this.projectileVisuals.set(projectile.uid, visual);
    this.projectileLayer.addChild(visual.container);
  }

  private advanceProjectiles(deltaMS: number): void {
    const targets: ProjectileTarget[] = this.latestEnemies.map((enemy) => ({
      id: enemy.id,
      x: enemy.x,
      y: enemy.y,
      radiusPx: (enemyByKind(enemy.kind) ?? SHADE).radius,
    }));
    // The Warden shares the enemy id space but is not in `latestEnemies`; include
    // it so ordinary player fire can damage it. The warning pose is untargetable.
    if (this.latestBoss !== null && this.latestBoss.state !== BOSS_STATE.warning) {
      targets.push({
        id: this.latestBoss.id,
        x: this.latestBoss.x,
        y: this.latestBoss.y,
        radiusPx: WARDEN.radius,
      });
    }

    const survivors: LocalShot[] = [];
    for (const shot of this.projectiles) {
      const environment = {
        obstacles: CAMPSITE.obstacles,
        targets,
        radiusPx: PISTOL.projectileRadius,
        speedPxPerSec: PISTOL.projectileSpeed,
        rangePx: PISTOL.range,
        pierce: shot.pierce,
      };
      const step = advanceProjectile(shot.projectile, deltaMS, environment);
      for (const enemyId of step.hitEnemyIds) {
        this.callbacks.sendHit({
          enemyId,
          seq: shot.projectile.seq,
          damage: shot.damage,
        });
      }
      if (step.projectile !== null) {
        survivors.push({ ...shot, projectile: step.projectile });
        continue;
      }
      const visual = this.projectileVisuals.get(shot.projectile.uid);
      if (visual !== undefined) {
        visual.container.removeFromParent();
        visual.destroy();
        this.projectileVisuals.delete(shot.projectile.uid);
      }
    }
    this.projectiles = survivors;
  }

  /** A shield shatter or boss death: one short expanding ring at its position. */
  private showBossBurst(kind: 'shatter' | 'death', x: number, y: number): void {
    const visual = new BossBurstVisual(kind);
    visual.container.position.set(x, y);
    visual.setProgress(0, this.reducedMotion);
    this.bossLayer.addChild(visual.container);
    this.bossBursts.push({ visual, untilMs: performance.now() + BOSS_BURST_MS });
  }

  private updateBossBursts(nowMs: number): void {
    for (let index = this.bossBursts.length - 1; index >= 0; index -= 1) {
      const burst = this.bossBursts[index];
      if (burst === undefined) {
        continue;
      }
      const ratio = (burst.untilMs - nowMs) / BOSS_BURST_MS;
      if (ratio <= 0) {
        burst.visual.container.removeFromParent();
        burst.visual.destroy();
        this.bossBursts.splice(index, 1);
        continue;
      }
      burst.visual.setProgress(1 - ratio, this.reducedMotion);
    }
  }

  /** The boss visual is created lazily and removed as soon as the boss leaves. */
  private syncBoss(nowMs: number): void {
    const boss = this.latestBoss;
    if (boss === null) {
      this.clearBossVisual();
      return;
    }
    let visual = this.bossVisual;
    if (visual !== null && visual.kind !== boss.kind) {
      this.clearBossVisual();
      visual = null;
    }
    if (visual === null) {
      visual = new BossVisual(boss.kind, this.artLoader, this.reducedMotion);
      this.bossVisual = visual;
      this.bossLayer.addChild(visual.telegraph, visual.container);
    }
    visual.setState(nowMs, boss);
    visual.setAttack(nowMs, this.serverTimeOffsetMs, this.latestBossAttack?.message ?? null);
    const pending = this.latestBossAttack;
    if (pending !== null && nowMs + this.serverTimeOffsetMs >= pending.message.impactAtMs + 100) {
      this.latestBossAttack = null;
    }
  }

  private clearBossVisual(): void {
    const visual = this.bossVisual;
    if (visual === null) {
      return;
    }
    visual.telegraph.removeFromParent();
    visual.container.removeFromParent();
    visual.destroy();
    this.bossVisual = null;
  }

  /**
   * Reuses one visual per enemy id, rebuilding it when the kind or max HP of a
   * recycled id no longer matches.
   */
  private syncEnemies(nowMs: number): void {
    const present = new Set<number>();
    for (const enemy of this.timeline.sampleEnemies(nowMs)) {
      present.add(enemy.id);
      const definition = enemyByKind(enemy.kind) ?? SHADE;
      let visual = this.enemyVisuals.get(enemy.id);
      if (
        visual !== undefined &&
        (visual.kind !== definition.kind || this.enemyVisualMaxHp.get(visual) !== enemy.maxHp)
      ) {
        visual.container.removeFromParent();
        visual.destroy();
        visual = undefined;
      }
      if (visual === undefined) {
        visual = new EnemyVisual(
          definition.kind,
          enemy.maxHp,
          definition.radius,
          this.artLoader,
          this.reducedMotion,
        );
        this.enemyVisualMaxHp.set(visual, enemy.maxHp);
        this.enemyVisuals.set(enemy.id, visual);
        this.enemyLayer.addChild(visual.container);
        this.vfx?.emit('spawn', enemy.x, enemy.y);
      }
      visual.setState(enemy.x, enemy.y, enemy.hp, enemy.maxHp);
      this.updateEnemyMotion(visual, enemy.id, enemy.x, enemy.y, nowMs);
      const tell = this.tellFor(enemy, definition.radius);
      visual.setTell(tell.kind, tell.angleRad);
      visual.update(nowMs);
    }

    for (const [id, visual] of this.enemyVisuals) {
      if (present.has(id)) {
        continue;
      }
      if (!this.ended && this.phase === NIGHT_PHASE.night) {
        this.vfx?.emit('death', visual.container.x, visual.container.y);
      }
      visual.container.removeFromParent();
      visual.destroy();
      this.enemyVisuals.delete(id);
      this.enemyMotion.delete(id);
    }
  }

  /**
   * Readability tell from simulation-visible state only. Priority is
   * fuse > contact > aim > none; it never predicts or changes an attack.
   */
  private tellFor(enemy: SnapshotEnemy, radiusPx: number): { kind: EnemyTell; angleRad: number } {
    let contact = false;
    let nearestDistance = Number.POSITIVE_INFINITY;
    let nearestX = enemy.x;
    let nearestY = enemy.y;
    const contactRangePx = radiusPx + PLAYER_RADIUS_PX + 4;

    for (const player of this.latestPlayers) {
      if (player.downed || player.hp <= 0) {
        continue;
      }
      const dx = player.x - enemy.x;
      const dy = player.y - enemy.y;
      const distance = Math.hypot(dx, dy);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestX = player.x;
        nearestY = player.y;
      }
      if (distance <= contactRangePx) {
        contact = true;
      }
    }

    const aim = enemy.kind === SPITTER.kind && nearestDistance <= 320;

    let fuse = false;
    if (enemy.kind === CINDER.kind) {
      const motion = this.enemyMotion.get(enemy.id);
      const speed =
        motion === undefined ? Number.POSITIVE_INFINITY : Math.hypot(motion.vx, motion.vy);
      const fireDistance = Math.hypot(enemy.x - CAMPSITE.fire.x, enemy.y - CAMPSITE.fire.y);
      fuse = fireDistance <= 30 && speed < 20;
    }

    return {
      kind: resolveTell({ fuse, contact, aim }),
      angleRad: Math.atan2(nearestY - enemy.y, nearestX - enemy.x),
    };
  }

  /** Dropped embers are decorative here; the server owns pickup and carry. */
  private syncEmbers(nowMs: number): void {
    const present = new Set<number>();
    for (const ember of this.latestEmbers) {
      present.add(ember.id);
      let visual = this.emberVisuals.get(ember.id);
      if (visual === undefined) {
        visual = new EmberVisual(this.artLoader, this.reducedMotion);
        this.emberVisuals.set(ember.id, visual);
        this.emberLayer.addChild(visual.container);
        this.vfx?.emit('ember', ember.x, ember.y);
      }
      visual.setPosition(ember.x, ember.y);
      visual.update(nowMs);
    }

    for (const [id, visual] of this.emberVisuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      this.emberVisuals.delete(id);
    }
  }

  /** Spitter globs in flight; damage arrives as an `enemyContact`. */
  private syncGlobs(): void {
    const present = new Set<number>();
    for (const glob of this.latestGlobs) {
      present.add(glob.id);
      let visual = this.globVisuals.get(glob.id);
      if (visual === undefined) {
        visual = new GlobVisual(glob.radius, this.artLoader);
        this.globVisuals.set(glob.id, visual);
        this.globLayer.addChild(visual.container);
      }
      visual.setPosition(glob.x, glob.y);
    }

    for (const [id, visual] of this.globVisuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      this.globVisuals.delete(id);
    }
  }

  /** Per-avatar revive visuals: local state for us, the snapshot for everyone else. */
  private reviveStateFor(id: string, nowMs: number): PlayerReviveState {
    const isLocal = id === this.localPlayerId;
    const snapshot = isLocal ? undefined : this.latestPlayers.find((player) => player.id === id);
    const downed = isLocal ? this.health.downed : (snapshot?.downed ?? false);
    const bleedoutMs = isLocal ? this.bleedoutMs : (snapshot?.bleedoutMs ?? 0);
    return {
      downed,
      bleedoutRatio: downed ? bleedoutRingRatio(bleedoutMs, REVIVE.bleedoutMs) : 0,
      reviveRatio:
        this.revive.targetId === id && this.revive.durationMs > 0
          ? Math.min(1, this.revive.progressMs / this.revive.durationMs)
          : 0,
      burstRatio: this.reviveBurstRatio(id, nowMs),
      reducedMotion: this.reducedMotion,
    };
  }

  private reviveBurstRatio(id: string, nowMs: number): number | null {
    const untilMs = this.reviveBursts.get(id);
    if (untilMs === undefined) {
      return null;
    }
    const ratio = (untilMs - nowMs) / REVIVE_BURST_MS;
    if (ratio <= 0) {
      this.reviveBursts.delete(id);
      return null;
    }
    return Math.min(1, ratio);
  }

  private clearHelpPing(): void {
    const ping = this.helpPing;
    if (ping === null) {
      return;
    }
    ping.marker.container.removeFromParent();
    ping.marker.destroy();
    this.helpPing = null;
  }

  private updateHelpPing(nowMs: number): void {
    const ping = this.helpPing;
    if (ping === null) {
      return;
    }
    const remainingMs = helpPingRemainingMs(ping.untilMs, nowMs);
    if (remainingMs === 0) {
      this.clearHelpPing();
      return;
    }
    ping.marker.setProgress(remainingMs / REVIVE.pingTtlMs);
  }

  private render(nowMs: number, deltaMS: number): void {
    for (const [id, untilMs] of this.reviveBursts) {
      if (untilMs <= nowMs) {
        this.reviveBursts.delete(id);
      }
    }

    for (let index = this.flareBursts.length - 1; index >= 0; index -= 1) {
      const burst = this.flareBursts[index];
      if (burst === undefined) {
        continue;
      }
      const ratio = (burst.untilMs - nowMs) / FLARE_BURST_MS;
      if (ratio <= 0) {
        burst.visual.container.removeFromParent();
        burst.visual.destroy();
        this.flareBursts.splice(index, 1);
        continue;
      }
      burst.visual.setProgress(ratio, burst.tier, this.reducedMotion);
    }

    const stoke = this.getStokeState(nowMs);
    this.stokeArc.setProgress(stoke.charge / STOKE.maxCharge, stoke.charging || this.stokeEligible);

    const localVisual = this.visuals.get(this.localPlayerId);
    if (localVisual !== undefined) {
      localVisual.setPosition(this.localState.x, this.localState.y);
      localVisual.setAim(this.aimRad);
      this.updateLocalMotion(nowMs, localVisual);
      localVisual.setReviveState(this.reviveStateFor(this.localPlayerId, nowMs));
    }

    for (const player of this.timeline.sample(nowMs, this.localPlayerId)) {
      const visual = this.ensureVisual(player.id, player.name);
      visual.setPosition(player.x, player.y);
      visual.setAim(player.aim);
      this.updateRemoteMotion(visual, player.id, player.x, player.y, nowMs);
      visual.setReviveState(this.reviveStateFor(player.id, nowMs));
    }

    this.updateHelpPing(nowMs);

    for (const shot of this.projectiles) {
      this.projectileVisuals
        .get(shot.projectile.uid)
        ?.setPosition(shot.projectile.x, shot.projectile.y);
    }

    const liveTrails: Trail[] = [];
    for (const trail of this.trails) {
      trail.visual.update(nowMs);
      if (trail.visual.expired) {
        trail.visual.container.removeFromParent();
        trail.visual.destroy();
        continue;
      }
      liveTrails.push(trail);
    }
    this.trails = liveTrails;

    this.applyBossImpact(nowMs);
    this.syncEnemies(nowMs);
    this.syncBoss(nowMs);
    this.updateBossBursts(nowMs);
    this.syncEmbers(nowMs);
    this.syncGlobs();
    this.arena?.fire.update(nowMs);

    this.camera.update(
      { x: this.localState.x, y: this.localState.y },
      CAMPSITE,
      deltaMS,
      this.reducedMotion,
    );
    const shake = this.shake.sample(nowMs);
    this.camera.applyTo(this.world, shake);
  }

  private readonly handleTick = (): void => {
    if (this.app === undefined) {
      return;
    }
    const nowMs = performance.now();
    const deltaMS = this.app.ticker.deltaMS;
    this.shake.update(deltaMS);
    this.vfx?.update(deltaMS);
    this.afterimages?.update(deltaMS);
    if (nowMs >= this.hitStopUntilMs) {
      this.simulate(nowMs, deltaMS);
    }
    this.render(nowMs, deltaMS);
  };

  /** One-shot teardown; safe to call twice. Keeps art failure non-fatal. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    const app = this.app;
    this.app = undefined;
    if (app !== undefined) {
      app.ticker.remove(this.handleTick);
      app.canvas.removeEventListener('pointermove', this.handlePointerMove);
      app.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    }
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('resize', this.handleResize);

    this.vfx?.destroy();
    this.vfx = undefined;
    this.afterimages?.destroy();
    this.afterimages = undefined;
    this.input.destroy();

    for (const visual of this.visuals.values()) {
      visual.destroy();
    }
    this.visuals.clear();
    for (const visual of this.enemyVisuals.values()) {
      visual.destroy();
    }
    this.enemyVisuals.clear();
    this.clearBossVisual();
    for (const burst of this.bossBursts) {
      burst.visual.destroy();
    }
    this.bossBursts.length = 0;
    this.latestBoss = null;
    this.latestBossAttack = null;
    for (const visual of this.projectileVisuals.values()) {
      visual.destroy();
    }
    this.projectileVisuals.clear();
    for (const visual of this.emberVisuals.values()) {
      visual.destroy();
    }
    this.emberVisuals.clear();
    for (const visual of this.globVisuals.values()) {
      visual.destroy();
    }
    this.globVisuals.clear();
    for (const trail of this.trails) {
      trail.visual.destroy();
    }
    this.trails = [];
    this.reviveBursts.clear();
    for (const burst of this.flareBursts) {
      burst.visual.destroy();
    }
    this.flareBursts.length = 0;
    this.stokeArc.destroy();
    this.clearHelpPing();

    this.arena?.container.destroy({ children: true });
    this.arena = undefined;

    if (app !== undefined) {
      app.destroy({ removeView: true }, { children: true });
    }
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    this.updatePointer(event);
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return;
    }
    this.updatePointer(event);
    this.firing = true;
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.button === 0) {
      this.firing = false;
    }
  };

  private readonly handleBlur = (): void => {
    this.firing = false;
  };

  private updatePointer(event: PointerEvent): void {
    const canvas = this.app?.canvas;
    if (canvas === undefined) {
      return;
    }

    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }

    this.pointer = {
      x: ((event.clientX - rect.left) / rect.width) * PLAYFIELD_WIDTH_PX,
      y: ((event.clientY - rect.top) / rect.height) * PLAYFIELD_HEIGHT_PX,
    };
  }

  /** Integer scale keeps the pixel grid crisp; CSS owns the actual size. */
  private readonly handleResize = (): void => {
    const fit = Math.min(
      window.innerWidth / PLAYFIELD_WIDTH_PX,
      window.innerHeight / PLAYFIELD_HEIGHT_PX,
    );
    const scale = Math.max(1, Math.floor(fit));
    document.documentElement.style.setProperty('--playfield-scale', String(scale));
  };
}
