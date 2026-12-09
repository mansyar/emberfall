/**
 * The in-room client: Pixi application, local simulation, and remote avatars.
 *
 * Authority stays where the GDD puts it (§16): this client owns its own position,
 * HP, projectiles, and damage reports; remote positions, enemies, and the fire
 * come from snapshots. The focused controllers in this folder own the individual
 * systems; this class wires their lifecycle and the public API together.
 */
import { CAMPSITE, PISTOL, type Arena } from '@emberfall/content';
import type {
  ArenaId,
  BellPulseMessage,
  DifficultyPreset,
  BossAttackMessage,
  ChainArcMessage,
  EnemyContactMessage,
  HitResultMessage,
  RosterEntry,
  ShotEventMessage,
  SnapshotBoss,
  SnapshotEmber,
  SnapshotEnemy,
  SnapshotMessage,
  SnapshotHazard,
  SnapshotPlayer,
  SnapshotProjectile,
} from '@emberfall/shared';
import {
  isInsideLight,
  NIGHT_PHASE,
  type Loadout,
  type LoadoutCard,
  type PlayerStats,
  type WeaponProfile,
} from '@emberfall/shared';
import { DEFAULT_ARENA_ID } from '@emberfall/shared';
import { Application, Container } from 'pixi.js';

import { createArena, type ArenaVisual } from '../render/arena';
import {
  AssetLoader,
  createPixiTextureLoader,
  loadArtManifest,
  readArtMode,
} from '../render/assets';
import type { BossVisual } from '../render/boss';
import { FollowCamera } from '../render/camera';
import type { EmberVisual, EnemyVisual, GlobVisual, ProjectileVisual } from '../render/fx';
import type { HelpPingMarker } from '../render/markers';
import { createAfterimageSink, ParticleSystem } from '../render/particles';
import { createPlayfieldBackground, PlayerVisual, StokeArcVisual } from '../render/playfield';
import { AfterimagePool, ScreenShake, VfxSystem } from '../render/vfx';
import { loadUiFont } from '../ui/font';
import { cooldownStatus, createAmmo, reloadProgress } from './ammo';
import { BossController } from './boss-controller';
import { applyLocalContact, CombatController } from './combat-controller';
import { PLAYER_RADIUS_PX, PLAYFIELD_HEIGHT_PX, PLAYFIELD_WIDTH_PX } from './constants';
import { resolveConditions } from './conditions';
import { isSpectating } from './control';
import { dashCooldownRemainingMs, IDLE_DASH } from './dash';
import {
  debugAttackEnemy,
  debugDown,
  debugEnemiesOf,
  debugPlayersOf,
  debugSetInvulnerable,
  debugStateOf,
  localStateOf,
} from './debug-bridge';
import { EntitySync } from './entity-sync';
import type {
  BellPulseEvent,
  DebugEnemy,
  DebugPlayer,
  DebugState,
  GameAudio,
  GameCallbacks,
  GameOptions,
  LocalShot,
  LocalState,
  PendingBossAttack,
} from './core-types';
import type {
  BossBurst,
  ChainArc,
  ConeBurst,
  FlareBurst,
  GameInternals,
  LocalMotionTracker,
  Trail,
  VisualMotion,
} from './visuals-types';
import { FULL_HEALTH, grantShield, healBy, type HealthState } from './health';
import { KeyboardInput } from './input';
import { SnapshotTimeline } from './interpolation';
import { createPlayerColors, type PlayerColors } from './player-color';
import {
  clearFlareBursts as clearFlareVisuals,
  renderWorld as renderFrame,
  resizePlayfield as fitPlayfield,
  showFlareBurst as showFlareVisual,
  updatePointer as mapPointer,
} from './presentation';
import { normalizeArenaId, resolveArena } from './arena-selection';
import { IDLE_REVIVE } from './revive';
import {
  applyLoadout as applyLoadoutTo,
  applyRevive as applyReviveTo,
  centeredState,
  initialStats,
  pushSnapshot as pushSnapshotTo,
  resetRun as resetRunTo,
} from './run-controller';
import { SimulationController } from './simulation-controller';
import { IDLE_STOKE, stokeChargeAt } from './stoke';
import { createLocalMotionTracker } from './visual-motion';
import { createWorldLayers } from './world-layers';

export type {
  GameAudio,
  GameCallbacks,
  GameOptions,
  HitUpload,
  LocalState,
  ShotUpload,
} from './core-types';
export { aimRadFromPointer } from './simulation-controller';

export class Game implements GameInternals {
  localPlayerId: string;
  callbacks: GameCallbacks;
  playerColors: PlayerColors;
  audio: GameAudio | undefined;
  readonly input: KeyboardInput;
  readonly timeline = new SnapshotTimeline();
  readonly visuals = new Map<string, PlayerVisual>();
  readonly rosterSlots = new Map<string, number>();
  readonly enemyVisuals = new Map<number, EnemyVisual>();
  readonly enemyVisualMaxHp = new WeakMap<EnemyVisual, number>();
  readonly projectileVisuals = new Map<number, ProjectileVisual>();
  readonly emberVisuals = new Map<number, EmberVisual>();
  readonly globVisuals = new Map<number, GlobVisual>();
  readonly remoteMotion = new Map<string, VisualMotion>();
  readonly enemyMotion = new Map<number, VisualMotion>();
  bossVisual: BossVisual | null = null;
  readonly bossBursts: BossBurst[] = [];
  readonly appliedBossAttacks = new Set<number>();
  nextLocalBossAttackId = -1;
  pendingRoster: readonly RosterEntry[] | null = null;
  world = new Container();
  backgroundLayer = new Container();
  groundEffectLayer = new Container();
  enemyLayer = new Container();
  bossLayer = new Container();
  emberLayer = new Container();
  playerLayer = new Container();
  globLayer = new Container();
  projectileLayer = new Container();
  effectLayer = new Container();
  vfx: VfxSystem | undefined;
  afterimages: AfterimagePool | undefined;
  arena: ArenaVisual | undefined;
  artLoader: AssetLoader | null = null;

  app: Application | undefined;
  localState = centeredState();
  aimRad = 0;
  pointer: { x: number; y: number } | null = null;
  firing = false;
  seq = 0;
  nextFireAtMs = 0;
  ammo = createAmmo(PISTOL.magazineSize, PISTOL.id);
  wasReloading = false;
  dash = IDLE_DASH;
  projectiles: LocalShot[] = [];
  latestEnemies: readonly SnapshotEnemy[] = [];
  latestPlayers: readonly SnapshotPlayer[] = [];
  latestEmbers: readonly SnapshotEmber[] = [];
  latestGlobs: readonly SnapshotProjectile[] = [];
  latestBoss: SnapshotBoss | null = null;
  previousBoss: SnapshotBoss | null = null;
  latestBossAttack: PendingBossAttack | null = null;
  readonly bellPulses: BellPulseEvent[] = [];
  lastHitCrit = false;
  lastHitCritAtMs = Number.NEGATIVE_INFINITY;
  serverTimeOffsetMs = 0;
  serverTimeOffsetKnown = false;
  lastCarriedEmbers = 0;
  lightRadiusPx = 0;
  night = 0;
  preset: DifficultyPreset = 'blaze';
  arenaId: ArenaId = DEFAULT_ARENA_ID;
  arenaContent: Arena = CAMPSITE;
  latestHazards: readonly SnapshotHazard[] = [];
  localSlowed = false;
  phase: number = NIGHT_PHASE.night;
  remainingMs = 0;
  loadout: Loadout = {};
  activeWeapon: WeaponProfile = PISTOL;
  stats: PlayerStats = initialStats();
  conditions = resolveConditions(this.stats, false, 0);
  lastDamageAtMs = Number.NEGATIVE_INFINITY;
  trails: Trail[] = [];
  coneBursts: ConeBurst[] = [];
  chainArcs: ChainArc[] = [];
  combatWeaponId = PISTOL.id;
  readonly burnGateAtMs = new Map<string, number>();
  nextProjectileUid = 1;
  health: HealthState = FULL_HEALTH;
  bleedoutMs = 0;
  damagedThisFrame = false;
  revive = IDLE_REVIVE;
  readonly reviveBursts = new Map<string, number>();
  stoke = IDLE_STOKE;
  stokeEligible = false;
  flareCharge = 0;
  /** One presentation object mutated per frame; callers read it synchronously. */
  readonly stokeState = { charge: 0, charging: false };
  /** Last fire HP adopted from a snapshot; no visual reads in the frame loop. */
  fireAlive = true;
  readonly flareBursts: FlareBurst[] = [];
  readonly stokeArc = new StokeArcVisual();
  helpPing: { readonly marker: HelpPingMarker; readonly untilMs: number } | null = null;
  ended = false;
  debugInvulnerable = false;
  readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  readonly shake = new ScreenShake(this.reducedMotion);
  highContrastOutlines = false;
  readonly camera: FollowCamera;
  readonly localMotion: LocalMotionTracker;
  lastLocalX = 0;
  lastLocalY = 0;
  localMotionAtMs = 0;
  dashAfterimagesLeft = 0;
  nextAfterimageAtMs = 0;
  hitStopUntilMs = 0;
  destroyed = false;

  readonly boss = new BossController(this);
  readonly combat = new CombatController(this);
  readonly entities = new EntitySync(this);
  readonly simulation = new SimulationController(this);

  constructor(localPlayerId: string, callbacks: GameCallbacks, options: GameOptions = {}) {
    this.localPlayerId = localPlayerId;
    this.callbacks = callbacks;
    this.input = new KeyboardInput(window, options.keyBindings);
    this.input.onEscape = () => callbacks.onEscape?.();
    this.input.onHidden = () => callbacks.onHidden?.();
    this.playerColors = options.playerColors ?? createPlayerColors();
    this.audio = options.audio;
    if (options.shakeScale !== undefined) {
      this.shake.setScale(options.shakeScale);
    }
    this.highContrastOutlines = options.highContrastOutlines === true;
    // Welcome (which arrives before a run) locks the arena; a later snapshot
    // may override it in pushSnapshot (snapshot stays the source of truth).
    this.arenaId = normalizeArenaId(options.arenaId);
    this.arenaContent = resolveArena(this.arenaId);
    this.localState = centeredState(this.arenaContent);
    this.localMotion = createLocalMotionTracker(localPlayerId);
    this.camera = new FollowCamera(options.cameraMode ?? 'follow', {
      width: PLAYFIELD_WIDTH_PX,
      height: PLAYFIELD_HEIGHT_PX,
    });
  }

  /** Apply remapped keyboard bindings live, without restarting input. */
  setKeyBindings(bindings: unknown): void {
    this.input.setBindings(bindings);
  }

  /** Apply the settings shake intensity live; 0 disables shake. */
  setShakeScale(scale: number): void {
    this.shake.setScale(scale);
  }

  /** Apply the high-contrast outline variant to current and future enemies. */
  setHighContrastOutlines(enabled: boolean): void {
    this.highContrastOutlines = enabled === true;
    for (const visual of this.enemyVisuals.values()) {
      visual.setHighContrastOutline(this.highContrastOutlines);
    }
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
    this.arena = createArena(this.arenaContent, loader, this.reducedMotion);
    const layers = createWorldLayers(this.arena.container);
    this.world = layers.world;
    this.backgroundLayer = layers.backgroundLayer;
    this.groundEffectLayer = layers.groundEffectLayer;
    this.emberLayer = layers.emberLayer;
    this.enemyLayer = layers.enemyLayer;
    this.bossLayer = layers.bossLayer;
    this.playerLayer = layers.playerLayer;
    this.globLayer = layers.globLayer;
    this.projectileLayer = layers.projectileLayer;
    this.effectLayer = layers.effectLayer;
    this.backgroundLayer.addChild(createPlayfieldBackground(loader, this.arenaContent));
    app.stage.addChild(this.world);
    this.stokeArc.container.position.set(this.arenaContent.fire.x, this.arenaContent.fire.y);
    this.effectLayer.addChild(this.stokeArc.container);
    // Open on the player instead of panning in from the world origin.
    this.camera.snap({ x: this.localState.x, y: this.localState.y }, this.arenaContent);
    app.canvas.classList.add('playfield-canvas');
    host.append(app.canvas);

    this.app = app;
    if (this.pendingRoster !== null) {
      const roster = this.pendingRoster;
      this.pendingRoster = null;
      this.setRoster(roster);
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

  /** Art is optional: any failure leaves the shape renderer running. */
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
    this.entities.applyRoster(roster);
  }

  pushSnapshot(message: SnapshotMessage): void {
    // A solo pause (snapshot flag) suppresses local gameplay input.
    this.input.setPaused(message.paused === true);
    pushSnapshotTo(this, message);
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

  /** Reused object: callers read the local-leading stoke gauge synchronously. */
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

  getDashCooldownMs(nowMs: number): number {
    return dashCooldownRemainingMs(this.dash, nowMs, this.stats.dashCooldownMs);
  }

  /** What the ammo line shows: rounds left, reload progress, or bell cooldown. */
  getAmmoStatus(nowMs: number): {
    rounds: number;
    magazineSize: number;
    reloading: boolean;
    progress: number;
    cooldownRemainingMs: number;
    cooldownTotalMs: number;
    cooldownProgress: number;
  } {
    const cooldown = cooldownStatus(nowMs, this.nextFireAtMs, this.conditions.fireRatePerSecond);
    return {
      rounds: this.ammo.rounds,
      magazineSize: this.ammo.magazineSize,
      reloading: this.ammo.reloading,
      progress: reloadProgress(this.ammo, nowMs),
      cooldownRemainingMs: cooldown.remainingMs,
      cooldownTotalMs: cooldown.totalMs,
      cooldownProgress: cooldown.progress,
    };
  }

  getLocalState(): LocalState {
    return localStateOf(this);
  }

  /** Read-only telemetry for the browser E2E; it never changes state. */
  getDebugState(): DebugState {
    return debugStateOf(this);
  }

  debugPlayers(): DebugPlayer[] {
    return debugPlayersOf(this);
  }

  debugEnemies(): DebugEnemy[] {
    return debugEnemiesOf(this);
  }

  debugAttackEnemy(enemyId: number): boolean {
    return debugAttackEnemy(this, enemyId);
  }

  debugDown(): void {
    debugDown(this);
  }

  debugInvulnerableOn(): void {
    debugSetInvulnerable(this, true);
  }

  debugSetInvulnerable(on: boolean): void {
    debugSetInvulnerable(this, on);
  }

  /** Phase 4's `revived` handler: the server grants the force-up, we apply it. */
  applyRevive(hp: number, shield: number = 0): void {
    applyReviveTo(this, hp);
    if (shield > 0) {
      // Kind Hands: the overshield is server-granted at the same moment.
      this.health = grantShield(this.health, shield, this.stats.maxHp);
    }
  }

  /** The server granted us a Kind Hands overshield for a revive we completed. */
  applyReviverShield(shield: number): void {
    if (shield > 0) {
      this.health = grantShield(this.health, shield, this.stats.maxHp);
    }
  }

  /**
   * Server-confirmed Dawn Bell pulse. The ring is queued for presentation even
   * when we are out of range; only a living player inside the radius is healed.
   */
  handleBellPulse(message: BellPulseMessage): void {
    this.bellPulses.push({
      playerId: message.playerId,
      x: message.x,
      y: message.y,
      radius: message.radius,
      healAmount: message.healAmount,
      localReceivedAtMs: performance.now(),
    });
    if (this.ended || this.health.downed || message.healAmount <= 0) {
      return;
    }
    if (Math.hypot(this.localState.x - message.x, this.localState.y - message.y) > message.radius) {
      return;
    }
    this.health = healBy(this.health, message.healAmount, this.stats.maxHp);
  }

  /** In-place reset after the server restarts the run. */
  resetRun(): void {
    resetRunTo(this);
  }

  /** A revive completed: ring the target's avatar for 450 ms. */
  showReviveBurst(targetId: string): void {
    this.entities.showReviveBurst(targetId);
  }

  /** A dawn flare fired: show one fire-anchored ring on the ground layer. */
  showFlareBurst(charge: number, tier: number): void {
    showFlareVisual(this, charge, tier);
  }

  showHelpPing(_playerId: string, x: number, y: number): void {
    this.entities.showHelpPing(x, y);
  }

  /** A Shade touched us: damage is ours to apply, but only within reach. */
  handleEnemyContact(message: EnemyContactMessage): void {
    if (message.enemyId === 0) {
      // Hazard sentinel: the server already judged this hit by plain centre
      // distance (centre <= radius), while `applyContact` adds our own
      // radius on top. Subtract it back out (floored at 0) so the client
      // reproduces the server's plain centre-distance rule exactly.
      applyLocalContact(this, {
        ...message,
        radius: Math.max(0, message.radius - PLAYER_RADIUS_PX),
      });
      return;
    }
    applyLocalContact(this, message);
  }

  /** Server attack broadcast: scheduled on the local clock, resolved at impact. */
  pushBossAttack(message: BossAttackMessage, localReceivedAtMs: number): void {
    this.boss.pushAttack(message, localReceivedAtMs);
  }

  handleShotEvent(message: ShotEventMessage): void {
    this.combat.handleShotEvent(message);
  }

  handleChainArc(message: ChainArcMessage): void {
    this.combat.handleChainArc(message);
  }

  handleHitResult(result: HitResultMessage): void {
    this.combat.handleHitResult(result);
  }

  nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  /** The light radius the server reported plus any local light bonus. */
  effectiveLightRadiusPx(): number {
    return this.lightRadiusPx + this.stats.lightRadiusFlat;
  }

  isInsideLight(): boolean {
    const position = { x: this.localState.x, y: this.localState.y };
    return isInsideLight(position, this.arenaContent.fire, this.effectiveLightRadiusPx());
  }

  applyConditions(): void {
    const lightRadiusPx = this.effectiveLightRadiusPx();
    this.conditions = resolveConditions(this.stats, this.isInsideLight(), lightRadiusPx);
    this.arena?.light.setRadius(lightRadiusPx);
  }

  /** Applies the private loadout, including the active weapon from its wire id. */
  applyLoadout(cards: readonly LoadoutCard[], weaponId?: number): void {
    applyLoadoutTo(this, cards, weaponId);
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
      this.simulation.step(this.combat, nowMs, deltaMS);
    }
    renderFrame(this, nowMs, deltaMS);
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

    this.entities.destroy();
    this.boss.destroy();
    this.combat.destroy();
    this.reviveBursts.clear();
    clearFlareVisuals(this);
    this.stokeArc.destroy();

    this.arena?.container.destroy({ children: true });
    this.arena = undefined;

    if (app !== undefined) {
      app.destroy({ removeView: true }, { children: true });
    }
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    mapPointer(this, event);
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return;
    }
    mapPointer(this, event);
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

  /** Integer scale keeps the pixel grid crisp; CSS owns the actual size. */
  private readonly handleResize = (): void => {
    fitPlayfield();
  };
}
