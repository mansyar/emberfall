/**
 * The in-room client: Pixi application, local simulation, and remote avatars.
 *
 * Authority stays where the GDD puts it (§16): this client owns its own position,
 * HP, projectiles, and damage reports; remote positions, enemies, and the fire
 * come from snapshots.
 */
import { CAMPSITE, CARDS, enemyByKind, PISTOL, SHADE } from '@emberfall/content';
import type {
  EnemyContactMessage,
  HitMessage,
  HitResultMessage,
  RosterEntry,
  ShotEventMessage,
  ShotMessage,
  SnapshotEmber,
  SnapshotEnemy,
  SnapshotMessage,
  SnapshotPlayer,
  SnapshotProjectile,
} from '@emberfall/shared';
import {
  BASE_MAX_HP,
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

import {
  createArena,
  EmberVisual,
  EnemyVisual,
  GlobVisual,
  ProjectileVisual,
  ShotTrailVisual,
  type ArenaVisual,
} from '../render/combat';
import { createPlayfieldBackground, PlayerVisual } from '../render/playfield';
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
import { moveWithCollision } from './collision';
import { canPlayerAct } from './control';
import {
  KILL_HIT_STOP_MS,
  MOVE_SPEED_PX_PER_SEC,
  PISTOL_MUZZLE_OFFSET_PX,
  PLAYER_RADIUS_PX,
  PLAYFIELD_HEIGHT_PX,
  PLAYFIELD_WIDTH_PX,
  SHAKE_AMPLITUDE_PX,
  SHAKE_DURATION_MS,
} from './constants';
import { regenRatePerSecond, resolveConditions, type ResolvedConditions } from './conditions';
import { beginDash, dashCooldownRemainingMs, IDLE_DASH, stepDash, type DashState } from './dash';
import { shakeOffset } from './feedback';
import {
  adoptServerHealth,
  applyContact,
  FULL_HEALTH,
  stepRegen,
  type HealthState,
} from './health';
import { KeyboardInput } from './input';
import { SnapshotTimeline } from './interpolation';
import { directionFromInput, stepMovement, type MovementState } from './movement';
import { playerColor } from './player-color';
import { advanceProjectile, type Projectile, type ProjectileTarget } from './projectiles';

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
}

interface Trail {
  readonly visual: ShotTrailVisual;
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

function centeredState(): MovementState {
  return {
    x: CAMPSITE.fire.x,
    y: CAMPSITE.fire.y + 80,
    vx: 0,
    vy: 0,
  };
}

export class Game {
  private readonly localPlayerId: string;
  private readonly callbacks: GameCallbacks;
  private readonly input = new KeyboardInput(window);
  private readonly timeline = new SnapshotTimeline();
  private readonly visuals = new Map<string, PlayerVisual>();
  private readonly enemyVisuals = new Map<number, EnemyVisual>();
  private readonly projectileVisuals = new Map<number, ProjectileVisual>();
  private readonly emberVisuals = new Map<number, EmberVisual>();
  private readonly globVisuals = new Map<number, GlobVisual>();
  private readonly world = new Container();
  private readonly backgroundLayer = new Container();
  private readonly enemyLayer = new Container();
  private readonly emberLayer = new Container();
  private readonly playerLayer = new Container();
  private readonly globLayer = new Container();
  private readonly projectileLayer = new Container();
  private readonly effectLayer = new Container();
  private arena: ArenaVisual | undefined;

  private app: Application | undefined;
  private localState: MovementState = centeredState();
  private aimRad = 0;
  private pointer: { x: number; y: number } | null = null;
  private firing = false;
  private seq = 0;
  private nextFireAtMs = 0;
  private ammo: AmmoState = createAmmo(PISTOL.magazineSize);
  private dash: DashState = IDLE_DASH;
  private projectiles: LocalShot[] = [];
  private latestEnemies: readonly SnapshotEnemy[] = [];
  private latestPlayers: readonly SnapshotPlayer[] = [];
  private latestEmbers: readonly SnapshotEmber[] = [];
  private latestGlobs: readonly SnapshotProjectile[] = [];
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
  private ended = false;
  private debugInvulnerable = false;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private hitStopUntilMs = 0;
  private shakeStartedAtMs = 0;
  private shakeUntilMs = 0;

  constructor(localPlayerId: string, callbacks: GameCallbacks) {
    this.localPlayerId = localPlayerId;
    this.callbacks = callbacks;
  }

  async start(host: HTMLElement): Promise<void> {
    if (this.app !== undefined) {
      return;
    }

    const app = new Application();
    await app.init({
      width: PLAYFIELD_WIDTH_PX,
      height: PLAYFIELD_HEIGHT_PX,
      antialias: true,
    });

    this.backgroundLayer.addChild(createPlayfieldBackground());
    this.arena = createArena(CAMPSITE);
    this.world.addChild(
      this.backgroundLayer,
      this.arena.container,
      this.emberLayer,
      this.enemyLayer,
      this.playerLayer,
      this.globLayer,
      this.projectileLayer,
      this.effectLayer,
    );
    app.stage.addChild(this.world);
    app.canvas.classList.add('playfield-canvas');
    host.append(app.canvas);

    this.app = app;
    app.canvas.addEventListener('pointermove', this.handlePointerMove);
    app.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('resize', this.handleResize);
    this.handleResize();

    app.ticker.add(this.handleTick);
  }

  /** Replaces the roster, keeping existing avatars so colors never flicker. */
  setRoster(roster: readonly RosterEntry[]): void {
    const present = new Set<string>();
    for (const entry of roster) {
      present.add(entry.id);
      const visual = this.ensureVisual(entry.id, entry.displayName);
      if (entry.id === this.localPlayerId) {
        visual.setPosition(this.localState.x, this.localState.y);
        visual.setAim(this.aimRad);
      }
    }

    for (const [id, visual] of this.visuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      this.visuals.delete(id);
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
      const wasDowned = this.health.downed;
      this.health = adoptServerHealth(
        this.health,
        local.hp,
        local.downed,
        this.stats.maxHp,
        this.phase === NIGHT_PHASE.dawn,
      );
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
  } {
    return {
      night: this.night,
      phase: this.phase,
      remainingMs: this.remainingMs,
      lightRadiusPx: this.effectiveLightRadiusPx(),
      ammoRounds: this.ammo.rounds,
      ammoMagazineSize: this.ammo.magazineSize,
      insideLight: this.isInsideLight(),
    };
  }

  /** A Shade touched us: damage is ours to apply, but only within reach. */
  handleEnemyContact(message: EnemyContactMessage): void {
    if (this.ended || this.debugInvulnerable) {
      return;
    }
    const next = applyContact(
      this.health,
      { x: this.localState.x, y: this.localState.y },
      message,
      PLAYER_RADIUS_PX,
    );
    if (next !== this.health) {
      this.lastDamageAtMs = performance.now();
    }
    this.health = next;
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
   * Debug hook: reports one shot and its hit from the local muzzle. The server
   * still checks sequence, damage, and range; the caller spaces calls to stay
   * inside the accepted hit rate.
   */
  debugAttackEnemy(enemyId: number): boolean {
    if (!canPlayerAct({ downed: this.health.downed, ended: this.ended })) {
      return false;
    }
    const enemy = this.latestEnemies.find((candidate) => candidate.id === enemyId);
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
    this.callbacks.sendHit({ enemyId, seq, damage: this.conditions.damage });
    return true;
  }

  /** Debug hook: take the local avatar down without ending a teammate's room. */
  debugDown(): void {
    this.health = { hp: 0, downed: true };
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
    const visual = new ShotTrailVisual(message.x, message.y, message.aim, performance.now());
    this.effectLayer.addChild(visual.container);
    this.trails.push({ visual });
  }

  /** Accepted hits flash the enemy; a kill adds a short hit-stop and a stage shake. */
  handleHitResult(result: HitResultMessage): void {
    if (!result.accepted) {
      return;
    }
    const nowMs = performance.now();
    this.enemyVisuals.get(result.enemyId)?.flash(nowMs);

    if (result.killed) {
      this.hitStopUntilMs = nowMs + KILL_HIT_STOP_MS;
      if (!this.reducedMotion) {
        this.shakeStartedAtMs = nowMs;
        this.shakeUntilMs = nowMs + SHAKE_DURATION_MS;
      }
    }
  }

  private ensureVisual(id: string, name: string): PlayerVisual {
    const existing = this.visuals.get(id);
    if (existing !== undefined) {
      existing.setName(name);
      return existing;
    }

    const visual = new PlayerVisual(name, playerColor(id));
    this.visuals.set(id, visual);
    this.playerLayer.addChild(visual.container);
    return visual;
  }

  private simulate(nowMs: number, deltaMS: number): void {
    const blocked = !canPlayerAct({ downed: this.health.downed, ended: this.ended });
    const movement = blocked
      ? { up: false, down: false, left: false, right: false }
      : this.input.read();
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
      this.dash = beginDash(
        this.dash,
        nowMs,
        directionFromInput(movement),
        this.aimRad,
        conditions.dashCooldownMs,
      );
    }

    const previous = { x: this.localState.x, y: this.localState.y };
    if (blocked) {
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
      const stepped = stepMovement(this.localState, movement, deltaMS, conditions.moveSpeed);
      const resolved = moveWithCollision(
        previous,
        { x: stepped.x, y: stepped.y },
        PLAYER_RADIUS_PX,
        CAMPSITE,
      );
      this.localState = { x: resolved.x, y: resolved.y, vx: stepped.vx, vy: stepped.vy };
    }

    if (!this.health.downed && this.pointer !== null) {
      const dx = this.pointer.x - this.localState.x;
      const dy = this.pointer.y - this.localState.y;
      if (dx !== 0 || dy !== 0) {
        this.aimRad = Math.atan2(dy, dx);
      }
    }

    this.ammo = stepAmmo(this.ammo, nowMs);
    if (this.firing && !blocked) {
      this.tryFire(nowMs, conditions);
    }

    if (this.phase === NIGHT_PHASE.night && !this.ended && !this.health.downed) {
      const rate = regenRatePerSecond(this.stats, insideLight, nowMs, this.lastDamageAtMs);
      this.health = stepRegen(this.health, rate, deltaMS, this.stats.maxHp);
    }

    if (!this.ended) {
      this.advanceProjectiles(deltaMS);
    }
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

  private tryFire(nowMs: number, conditions: ResolvedConditions): void {
    if (nowMs < this.nextFireAtMs || !canFire(this.ammo, nowMs)) {
      return;
    }
    this.nextFireAtMs = nowMs + 1000 / conditions.fireRatePerSecond;
    const reloadMs = reloadDurationMs(this.isInsideLight());
    this.ammo = consumeRound(this.ammo, nowMs, reloadMs);

    const muzzleX = this.localState.x + Math.cos(this.aimRad) * PISTOL_MUZZLE_OFFSET_PX;
    const muzzleY = this.localState.y + Math.sin(this.aimRad) * PISTOL_MUZZLE_OFFSET_PX;
    const seq = this.nextSeq();

    this.callbacks.sendShot({ seq, x: muzzleX, y: muzzleY, aim: this.aimRad });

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
      damage: conditions.damage,
      pierce: this.stats.pierce,
    });

    const visual = new ProjectileVisual(projectile.aim);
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

  /** Reuses one visual per enemy id, rebuilding it when the kind changes. */
  private syncEnemies(nowMs: number): void {
    const present = new Set<number>();
    for (const enemy of this.timeline.sampleEnemies(nowMs)) {
      present.add(enemy.id);
      const definition = enemyByKind(enemy.kind) ?? SHADE;
      let visual = this.enemyVisuals.get(enemy.id);
      if (visual !== undefined && visual.kind !== definition.kind) {
        visual.container.removeFromParent();
        visual.destroy();
        visual = undefined;
      }
      if (visual === undefined) {
        visual = new EnemyVisual(definition.kind, enemy.maxHp, definition.radius);
        this.enemyVisuals.set(enemy.id, visual);
        this.enemyLayer.addChild(visual.container);
      }
      visual.setState(enemy.x, enemy.y, enemy.hp, enemy.maxHp);
      visual.update(nowMs);
    }

    for (const [id, visual] of this.enemyVisuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      this.enemyVisuals.delete(id);
    }
  }

  /** Dropped embers are decorative here; the server owns pickup and carry. */
  private syncEmbers(): void {
    const present = new Set<number>();
    for (const ember of this.latestEmbers) {
      present.add(ember.id);
      let visual = this.emberVisuals.get(ember.id);
      if (visual === undefined) {
        visual = new EmberVisual();
        this.emberVisuals.set(ember.id, visual);
        this.emberLayer.addChild(visual.container);
      }
      visual.setPosition(ember.x, ember.y);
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
        visual = new GlobVisual(glob.radius);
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

  private render(nowMs: number): void {
    const localVisual = this.visuals.get(this.localPlayerId);
    if (localVisual !== undefined) {
      localVisual.setPosition(this.localState.x, this.localState.y);
      localVisual.setAim(this.aimRad);
    }

    for (const player of this.timeline.sample(nowMs, this.localPlayerId)) {
      const visual = this.ensureVisual(player.id, player.name);
      visual.setPosition(player.x, player.y);
      visual.setAim(player.aim);
    }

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

    this.syncEnemies(nowMs);
    this.syncEmbers();
    this.syncGlobs();
    this.arena?.fire.update(nowMs);

    const shake = shakeOffset(
      nowMs,
      this.shakeStartedAtMs,
      this.shakeUntilMs - this.shakeStartedAtMs,
      SHAKE_AMPLITUDE_PX,
      this.reducedMotion,
    );
    this.world.position.set(shake.x, shake.y);
  }

  private readonly handleTick = (): void => {
    if (this.app === undefined) {
      return;
    }
    const nowMs = performance.now();
    if (nowMs >= this.hitStopUntilMs) {
      this.simulate(nowMs, this.app.ticker.deltaMS);
    }
    this.render(nowMs);
  };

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
