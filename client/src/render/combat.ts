/**
 * Pixi drawing for combat entities: the arena, the fire, Shades, projectiles,
 * and shot trails. Nothing here reads game state; the game loop pushes values
 * into these visuals once per frame (GDD §18).
 */
import { Container, Graphics } from 'pixi.js';
import { SHADE, type Arena } from '@emberfall/content';

import {
  COLOR_AMBER,
  COLOR_COLD_HIGHLIGHT,
  COLOR_COOL_MID,
  COLOR_DEEP_SHADOW,
  COLOR_FIRE_CORE,
  COLOR_FIRE_DEEP,
  COLOR_FIRE_MID,
  COLOR_MUTED_STONE,
  ENEMY_HIT_FLASH_MS,
  SHOT_TRAIL_FADE_MS,
  SHOT_TRAIL_LENGTH_PX,
} from '../game/constants';

const FIRE_BAR_WIDTH_PX = 40;
const FIRE_BAR_HEIGHT_PX = 4;
const FIRE_BAR_OFFSET_PX = 30;
const ENEMY_BAR_WIDTH_PX = 20;
const ENEMY_BAR_HEIGHT_PX = 3;
const ENEMY_BAR_OFFSET_PX = 16;

/** The static arena: six obstacle walls under a pulsing fire. */
export interface ArenaVisual {
  readonly container: Container;
  readonly fire: FireVisual;
}

export function createArena(arena: Arena): ArenaVisual {
  const container = new Container();

  const obstacles = new Graphics();
  for (const obstacle of arena.obstacles) {
    obstacles
      .rect(obstacle.x, obstacle.y, obstacle.width, obstacle.height)
      .fill(COLOR_COOL_MID)
      .stroke({ width: 2, color: COLOR_MUTED_STONE });
  }
  container.addChild(obstacles);

  const fire = new FireVisual(arena.fire.x, arena.fire.y, arena.fire.hp);
  container.addChild(fire.container);

  return { container, fire };
}

/**
 * The campsite fire. Its radius shrinks with HP but stays visible at zero, and
 * a small bar above it mirrors the top-centre HUD bar.
 */
export class FireVisual {
  readonly container = new Container();

  private readonly glow = new Graphics();
  private readonly bar = new Graphics();
  private hp: number;
  private maxHp: number;

  constructor(x: number, y: number, hp: number) {
    this.container.position.set(x, y);
    this.hp = hp;
    this.maxHp = hp;
    this.container.addChild(this.glow, this.bar);
    this.redraw();
  }

  setHp(hp: number, maxHp: number): void {
    const nextHp = Math.max(0, Math.min(hp, maxHp));
    if (nextHp === this.hp && maxHp === this.maxHp) {
      return;
    }
    this.hp = nextHp;
    this.maxHp = maxHp;
    this.redraw();
  }

  /** Breathes with time; the caller passes the frame clock. */
  update(nowMs: number): void {
    const pulse = 1 + Math.sin(nowMs / 180) * 0.05;
    this.glow.scale.set(pulse);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private redraw(): void {
    const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 0;
    const coreRadius = 4 + 8 * ratio;

    this.glow.clear();
    this.glow.circle(0, 0, coreRadius + 10).fill({ color: COLOR_FIRE_DEEP, alpha: 0.2 });
    this.glow.circle(0, 0, coreRadius + 5).fill({ color: COLOR_FIRE_MID, alpha: 0.4 });
    this.glow.circle(0, 0, coreRadius).fill(COLOR_FIRE_CORE);
    this.glow.circle(0, 0, coreRadius * 0.5).fill(COLOR_DEEP_SHADOW);

    const halfBar = FIRE_BAR_WIDTH_PX / 2;
    const barY = -FIRE_BAR_OFFSET_PX;
    this.bar.clear();
    this.bar
      .rect(-halfBar, barY, FIRE_BAR_WIDTH_PX, FIRE_BAR_HEIGHT_PX)
      .fill(COLOR_DEEP_SHADOW)
      .stroke({ width: 1, color: COLOR_MUTED_STONE });
    if (ratio > 0) {
      this.bar
        .rect(-halfBar, barY, FIRE_BAR_WIDTH_PX * ratio, FIRE_BAR_HEIGHT_PX)
        .fill(COLOR_FIRE_MID);
    }
  }
}

/**
 * One Shade body with a damage-only HP bar and an 80 ms white hit flash.
 * Identity is the server id; the game reuses one instance per live Shade.
 */
export class EnemyVisual {
  readonly container = new Container();

  private readonly body = new Graphics();
  private readonly bar = new Graphics();
  private readonly maxHp: number;
  private hp: number;
  private flashUntilMs = 0;
  private flashing = false;

  constructor(maxHp: number) {
    this.maxHp = maxHp;
    this.hp = maxHp;
    this.container.addChild(this.body, this.bar);
    this.drawBody(false);
  }

  setState(x: number, y: number, hp: number): void {
    this.container.position.set(x, y);
    if (hp !== this.hp) {
      this.hp = hp;
      this.drawBar();
    }
  }

  /** White body for 80 ms after an accepted hit. */
  flash(nowMs: number): void {
    if (this.flashing) {
      return;
    }
    this.flashing = true;
    this.flashUntilMs = nowMs + ENEMY_HIT_FLASH_MS;
    this.drawBody(true);
  }

  update(nowMs: number): void {
    if (this.flashing && nowMs >= this.flashUntilMs) {
      this.flashing = false;
      this.drawBody(false);
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private drawBody(flash: boolean): void {
    this.body.clear();
    this.body
      .circle(0, 0, SHADE.radius)
      .fill(flash ? '#ffffff' : COLOR_DEEP_SHADOW)
      .stroke({ width: 1, color: COLOR_COLD_HIGHLIGHT });
  }

  private drawBar(): void {
    this.bar.clear();
    if (this.hp <= 0 || this.hp >= this.maxHp) {
      return;
    }
    const ratio = Math.min(Math.max(this.hp / this.maxHp, 0), 1);
    const halfBar = ENEMY_BAR_WIDTH_PX / 2;
    const barY = -ENEMY_BAR_OFFSET_PX;
    this.bar.rect(-halfBar, barY, ENEMY_BAR_WIDTH_PX, ENEMY_BAR_HEIGHT_PX).fill(COLOR_DEEP_SHADOW);
    this.bar
      .rect(-halfBar, barY, ENEMY_BAR_WIDTH_PX * ratio, ENEMY_BAR_HEIGHT_PX)
      .fill(COLOR_FIRE_MID);
  }
}

/** A 3 px amber bullet with a short trail behind it, oriented along `aim`. */
export class ProjectileVisual {
  readonly container = new Container();

  private readonly core = new Graphics();
  private readonly trail = new Graphics();

  constructor(aim: number) {
    this.trail.rect(-14, -0.5, 14, 1).fill({ color: COLOR_AMBER, alpha: 0.35 });
    this.core.circle(0, 0, 3).fill(COLOR_AMBER);
    this.container.addChild(this.trail, this.core);
    this.container.rotation = aim;
  }

  setPosition(x: number, y: number): void {
    this.container.position.set(x, y);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/** Another player's muzzle flash: a 64 px amber line fading over 120 ms. */
export class ShotTrailVisual {
  readonly container = new Container();
  readonly expiresAtMs: number;

  constructor(x: number, y: number, aim: number, nowMs: number) {
    const line = new Graphics();
    line
      .moveTo(0, 0)
      .lineTo(SHOT_TRAIL_LENGTH_PX, 0)
      .stroke({ width: 1, color: COLOR_AMBER, alpha: 0.8 });
    this.container.addChild(line);
    this.container.position.set(x, y);
    this.container.rotation = aim;
    this.expiresAtMs = nowMs + SHOT_TRAIL_FADE_MS;
  }

  update(nowMs: number): void {
    const remainingMs = Math.max(0, this.expiresAtMs - nowMs);
    this.container.alpha = remainingMs / SHOT_TRAIL_FADE_MS;
  }

  get expired(): boolean {
    return this.container.alpha <= 0;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
