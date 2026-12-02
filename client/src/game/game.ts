/**
 * The in-room client: Pixi application, local simulation, and remote avatars.
 *
 * Authority stays where the GDD puts it (§16): this client owns its own position,
 * HP, projectiles, and damage reports; remote positions, enemies, and the fire
 * come from snapshots.
 */
import { CAMPSITE, PISTOL, SHADE } from '@emberfall/content';
import type {
  EnemyContactMessage,
  HitMessage,
  HitResultMessage,
  RosterEntry,
  ShotEventMessage,
  ShotMessage,
  SnapshotEnemy,
  SnapshotMessage,
  SnapshotPlayer,
} from '@emberfall/shared';
import { DASH_SPEED } from '@emberfall/shared';
import { Application, Container } from 'pixi.js';

import {
  createArena,
  EnemyVisual,
  ProjectileVisual,
  ShotTrailVisual,
  type ArenaVisual,
} from '../render/combat';
import { createPlayfieldBackground, PlayerVisual } from '../render/playfield';
import { moveWithCollision } from './collision';
import { canPlayerAct } from './control';
import {
  KILL_HIT_STOP_MS,
  PISTOL_MUZZLE_OFFSET_PX,
  PLAYER_RADIUS_PX,
  PLAYFIELD_HEIGHT_PX,
  PLAYFIELD_WIDTH_PX,
  SHAKE_AMPLITUDE_PX,
  SHAKE_DURATION_MS,
} from './constants';
import { beginDash, dashCooldownRemainingMs, IDLE_DASH, stepDash, type DashState } from './dash';
import { shakeOffset } from './feedback';
import { adoptServerHealth, applyContact, FULL_HEALTH, type HealthState } from './health';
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

const FIRE_INTERVAL_MS = 1000 / PISTOL.fireRatePerSecond;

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
  private readonly world = new Container();
  private readonly backgroundLayer = new Container();
  private readonly enemyLayer = new Container();
  private readonly playerLayer = new Container();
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
  private dash: DashState = IDLE_DASH;
  private projectiles: Projectile[] = [];
  private latestEnemies: readonly SnapshotEnemy[] = [];
  private latestPlayers: readonly SnapshotPlayer[] = [];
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
      this.enemyLayer,
      this.playerLayer,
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
    this.ended = message.ended;
    const local = message.players.find((player) => player.id === this.localPlayerId);
    if (local !== undefined) {
      this.health = adoptServerHealth(this.health, local.hp, local.downed);
    }
    this.arena?.fire.setHp(message.fireHp, message.fireMaxHp);
  }

  getHealth(): HealthState {
    return this.health;
  }

  getDashCooldownMs(nowMs: number): number {
    return dashCooldownRemainingMs(this.dash, nowMs);
  }

  /** A Shade touched us: damage is ours to apply, but only within reach. */
  handleEnemyContact(message: EnemyContactMessage): void {
    if (this.ended || this.debugInvulnerable) {
      return;
    }
    this.health = applyContact(
      this.health,
      { x: this.localState.x, y: this.localState.y },
      message,
      PLAYER_RADIUS_PX,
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
    this.callbacks.sendHit({ enemyId, seq, damage: PISTOL.damage });
    return true;
  }

  /** Debug hook: take the local avatar down without ending a teammate's room. */
  debugDown(): void {
    this.health = { hp: 0, downed: true };
  }

  /** Debug hook: ignore contact damage so the E2E can drive movement and kills. */
  debugInvulnerableOn(): void {
    this.debugInvulnerable = true;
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
    if (blocked) {
      if (this.dash.active) {
        this.dash = { ...this.dash, active: false, elapsedMs: 0 };
      }
    } else if (this.input.consumeDash()) {
      this.dash = beginDash(this.dash, nowMs, directionFromInput(movement), this.aimRad);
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
      const stepped = stepMovement(this.localState, movement, deltaMS);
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

    if (this.firing && !blocked) {
      this.tryFire(nowMs);
    }

    if (!this.ended) {
      this.advanceProjectiles(deltaMS);
    }
  }

  private nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  private tryFire(nowMs: number): void {
    if (nowMs < this.nextFireAtMs) {
      return;
    }
    this.nextFireAtMs = nowMs + FIRE_INTERVAL_MS;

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
    };
    this.nextProjectileUid += 1;
    this.projectiles.push(projectile);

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
    }));
    const environment = {
      obstacles: CAMPSITE.obstacles,
      targets,
      targetRadiusPx: SHADE.radius,
      radiusPx: PISTOL.projectileRadius,
      speedPxPerSec: PISTOL.projectileSpeed,
      rangePx: PISTOL.range,
    };

    const survivors: Projectile[] = [];
    for (const projectile of this.projectiles) {
      const step = advanceProjectile(projectile, deltaMS, environment);
      if (step.hitEnemyId !== null) {
        this.callbacks.sendHit({
          enemyId: step.hitEnemyId,
          seq: projectile.seq,
          damage: PISTOL.damage,
        });
      }
      if (step.projectile !== null) {
        survivors.push(step.projectile);
        continue;
      }
      const visual = this.projectileVisuals.get(projectile.uid);
      if (visual !== undefined) {
        visual.container.removeFromParent();
        visual.destroy();
        this.projectileVisuals.delete(projectile.uid);
      }
    }
    this.projectiles = survivors;
  }

  /** Reuses one visual per Shade id and destroys vanished ones immediately. */
  private syncEnemies(nowMs: number): void {
    const present = new Set<number>();
    for (const enemy of this.timeline.sampleEnemies(nowMs)) {
      present.add(enemy.id);
      let visual = this.enemyVisuals.get(enemy.id);
      if (visual === undefined) {
        visual = new EnemyVisual(SHADE.hp);
        this.enemyVisuals.set(enemy.id, visual);
        this.enemyLayer.addChild(visual.container);
      }
      visual.setState(enemy.x, enemy.y, enemy.hp);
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

    for (const projectile of this.projectiles) {
      this.projectileVisuals.get(projectile.uid)?.setPosition(projectile.x, projectile.y);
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
