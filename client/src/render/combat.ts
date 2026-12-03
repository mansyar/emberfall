/**
 * Pixi drawing for combat entities: the arena, the fire, Shades, projectiles,
 * and shot trails. Nothing here reads game state; the game loop pushes values
 * into these visuals once per frame (GDD §18).
 */
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { BRUTE, CINDER, SPITTER, SWARMLING, type Arena } from '@emberfall/content';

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
import { enemySpriteIdForKind, spriteScaleForRadius, type EnemyTell } from './actors';
import type { AssetLoader } from './assets';
import { createFireVisual, type FireVisual } from './fire';
import { createLightVisual, ShapeLightVisual, type LightVisual } from './light';
import type { MotionPose } from './motion';
import { createPropsLayer } from './world';

const ENEMY_BAR_WIDTH_PX = 20;
const ENEMY_BAR_HEIGHT_PX = 3;

/**
 * Fill fraction for an enemy HP bar, or `null` when the bar is hidden. Hidden at
 * full HP (and for a dead or malformed enemy), so a scaled spawn shows no bar
 * until the first hit.
 */
export function enemyBarRatio(hp: number, maxHp: number): number | null {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0 || hp <= 0 || hp >= maxHp) {
    return null;
  }
  return Math.min(Math.max(hp / maxHp, 0), 1);
}

/** The static arena: props or shape walls, the light, and the fire. */
export interface ArenaVisual {
  readonly container: Container;
  readonly fire: FireVisual;
  readonly light: LightVisual;
}

export function createArena(
  arena: Arena,
  loader: AssetLoader | null = null,
  reducedMotion = false,
): ArenaVisual {
  const container = new Container();

  const light =
    loader === null
      ? new ShapeLightVisual(arena.fire.x, arena.fire.y)
      : createLightVisual(arena.fire.x, arena.fire.y, arena.width, arena.height);
  container.addChild(light.container);
  container.addChild(createObstacleShapes(arena));

  if (loader !== null) {
    const props = createPropsLayer(arena, loader);
    container.addChild(props);
  }

  const fire = createFireVisual(
    arena.fire.x,
    arena.fire.y,
    arena.fire.hp,
    arena.fire.hp,
    loader,
    reducedMotion,
  );
  container.addChild(fire.container);

  return { container, fire, light };
}

/** The shape obstacle walls, used by `?art=off` and when no prop texture loads. */
function createObstacleShapes(arena: Arena): Graphics {
  const obstacles = new Graphics();
  for (const obstacle of arena.obstacles) {
    obstacles
      .rect(obstacle.x, obstacle.y, obstacle.width, obstacle.height)
      .fill(COLOR_COOL_MID)
      .stroke({ width: 2, color: COLOR_MUTED_STONE });
  }
  return obstacles;
}

/**
 * One trash body. The silhouette and idle motion follow the enemy kind, and the
 * HP bar is damage-only, scaled by that kind's max HP. Identity is the server
 * id; the game rebuilds the visual if a reused id changes kind.
 *
 * With a sprite texture the shape body is hidden and the same idle motion moves
 * the sprite; the hit flash becomes a white ring so the art stays visible.
 */
export class EnemyVisual {
  readonly container = new Container();
  readonly kind: number;

  private readonly body = new Container();
  private readonly shape = new Graphics();
  private readonly sprite: Sprite | null;
  private readonly shadow = new Graphics();
  private readonly bar = new Graphics();
  private readonly flashRing = new Graphics();
  private readonly tell = new Graphics();
  private readonly reducedMotion: boolean;
  private maxHp: number;
  private readonly radiusPx: number;
  private hp: number;
  private flashUntilMs = 0;
  private flashing = false;
  private motionBobPx = 0;
  private motionLeanRad = 0;
  private tellKind: EnemyTell = 'none';
  private tellAngleRad = 0;
  private tellDrawn = false;

  constructor(
    kind: number,
    maxHp: number,
    radiusPx: number,
    loader: AssetLoader | null = null,
    reducedMotion = false,
  ) {
    this.kind = kind;
    this.maxHp = maxHp;
    this.radiusPx = radiusPx;
    this.reducedMotion = reducedMotion;
    this.hp = maxHp;
    this.shadow
      .ellipse(0, radiusPx - 1, radiusPx + 2, Math.max(2, radiusPx * 0.28))
      .fill({ color: COLOR_DEEP_SHADOW, alpha: 0.55 });

    const spriteId = enemySpriteIdForKind(kind);
    const texture = spriteId !== null && loader !== null ? loader.get(spriteId) : null;
    if (texture !== null) {
      const sprite = new Sprite(texture as Texture);
      sprite.anchor.set(0.5, 0.72);
      sprite.roundPixels = true;
      sprite.scale.set(spriteScaleForRadius(radiusPx));
      this.sprite = sprite;
      this.body.addChild(sprite);
    } else {
      this.sprite = null;
      this.body.addChild(this.shape);
      this.drawShape(false);
    }

    this.container.addChild(this.shadow, this.body, this.flashRing, this.bar, this.tell);
  }

  setState(x: number, y: number, hp: number, maxHp: number): void {
    this.container.position.set(x, y);
    if (hp !== this.hp) {
      this.hp = hp;
      this.drawBar();
    }
    if (maxHp !== this.maxHp) {
      this.maxHp = maxHp;
      this.drawBar();
    }
  }

  /** Stores the pure motion pose; `animate` composes it with the kind idle. */
  setMotion(pose: MotionPose): void {
    this.motionBobPx = pose.bobPx;
    this.motionLeanRad = pose.leanRad;
  }

  /**
   * Readability tell. The game computes the kind from simulation state; this is
   * decoration only and never feeds back into movement or damage.
   */
  setTell(tell: EnemyTell, angleRad = 0): void {
    this.tellKind = tell;
    this.tellAngleRad = Number.isFinite(angleRad) ? angleRad : 0;
  }

  /** White ring (sprite) or white body (shape) for 80 ms after an accepted hit. */
  flash(nowMs: number): void {
    if (this.flashing) {
      return;
    }
    this.flashing = true;
    this.flashUntilMs = nowMs + ENEMY_HIT_FLASH_MS;
    if (this.sprite !== null) {
      this.drawFlashRing(true);
    } else {
      this.drawShape(true);
    }
  }

  update(nowMs: number): void {
    if (this.flashing && nowMs >= this.flashUntilMs) {
      this.flashing = false;
      if (this.sprite !== null) {
        this.drawFlashRing(false);
      } else {
        this.drawShape(false);
      }
    }
    this.animate(nowMs);
    this.drawTell(nowMs);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  /** Per-kind idle motion, so silhouettes read apart in a crowd. */
  private animate(nowMs: number): void {
    this.body.y = this.motionBobPx;
    if (this.kind === SWARMLING.kind) {
      this.body.rotation = Math.sin(nowMs / 90) * 0.25 + this.motionLeanRad;
      this.body.scale.set(1);
      return;
    }
    if (this.kind === CINDER.kind) {
      this.body.rotation = this.motionLeanRad;
      this.body.scale.set(1 + Math.sin(nowMs / 110) * 0.08);
      return;
    }
    if (this.kind === SPITTER.kind) {
      this.body.rotation = Math.sin(nowMs / 700) * 0.08 + this.motionLeanRad;
      this.body.scale.set(1);
      return;
    }
    if (this.kind === BRUTE.kind) {
      this.body.rotation = this.motionLeanRad;
      this.body.scale.set(1 + Math.sin(nowMs / 700) * 0.03);
      return;
    }
    this.body.rotation = this.motionLeanRad;
    this.body.scale.set(1 + Math.sin(nowMs / 420) * 0.05);
  }

  private drawShape(flash: boolean): void {
    const radius = this.radiusPx;
    this.shape.clear();

    if (this.kind === SWARMLING.kind) {
      this.shape
        .poly([0, -radius, radius * 0.72, 0, 0, radius, -radius * 0.72, 0])
        .fill(flash ? '#ffffff' : COLOR_MUTED_STONE)
        .stroke({ width: 1, color: COLOR_COLD_HIGHLIGHT });
      return;
    }
    if (this.kind === CINDER.kind) {
      this.shape
        .poly([0, -radius, radius * 0.9, radius * 0.8, -radius * 0.9, radius * 0.8])
        .fill(flash ? '#ffffff' : COLOR_FIRE_DEEP)
        .stroke({ width: 1, color: COLOR_FIRE_MID });
      return;
    }
    if (this.kind === SPITTER.kind) {
      this.shape
        .rect(-radius * 0.8, -radius * 0.8, radius * 1.6, radius * 1.6)
        .fill(flash ? '#ffffff' : COLOR_COLD_HIGHLIGHT)
        .stroke({ width: 1, color: COLOR_DEEP_SHADOW });
      return;
    }
    if (this.kind === BRUTE.kind) {
      this.shape
        .poly(polygonPoints(6, radius, -Math.PI / 2))
        .fill(flash ? '#ffffff' : COLOR_DEEP_SHADOW)
        .stroke({ width: 1.5, color: COLOR_MUTED_STONE });
      return;
    }
    this.shape
      .circle(0, 0, radius)
      .fill(flash ? '#ffffff' : COLOR_DEEP_SHADOW)
      .stroke({ width: 1, color: COLOR_COLD_HIGHLIGHT });
  }

  private drawFlashRing(visible: boolean): void {
    this.flashRing.clear();
    if (!visible) {
      return;
    }
    this.flashRing.circle(0, 0, this.radiusPx + 1).stroke({ width: 2, color: '#ffffff' });
  }

  private drawTell(nowMs: number): void {
    if (this.tellKind === 'none') {
      if (this.tellDrawn) {
        this.tell.clear();
        this.tellDrawn = false;
      }
      return;
    }
    this.tell.clear();
    this.tellDrawn = true;
    if (this.tellKind === 'fuse') {
      const progress = this.reducedMotion ? 0.5 : (nowMs % 1400) / 1400;
      this.tell
        .circle(0, 0, this.radiusPx + 2 + progress * 8)
        .stroke({ width: 1.5, color: COLOR_FIRE_DEEP, alpha: 1 - progress * 0.7 });
      return;
    }
    if (this.tellKind === 'contact') {
      this.tell
        .circle(0, 0, this.radiusPx)
        .stroke({ width: 1.5, color: COLOR_FIRE_MID, alpha: 0.85 });
      return;
    }
    const startX = Math.cos(this.tellAngleRad) * this.radiusPx;
    const startY = Math.sin(this.tellAngleRad) * this.radiusPx;
    this.tell
      .moveTo(startX, startY)
      .lineTo(
        Math.cos(this.tellAngleRad) * (this.radiusPx + 10),
        Math.sin(this.tellAngleRad) * (this.radiusPx + 10),
      )
      .stroke({ width: 2, color: COLOR_COLD_HIGHLIGHT, alpha: 0.55 });
  }

  private drawBar(): void {
    this.bar.clear();
    const ratio = enemyBarRatio(this.hp, this.maxHp);
    if (ratio === null) {
      return;
    }
    const halfBar = ENEMY_BAR_WIDTH_PX / 2;
    const barY = -(this.radiusPx + 6);
    this.bar.rect(-halfBar, barY, ENEMY_BAR_WIDTH_PX, ENEMY_BAR_HEIGHT_PX).fill(COLOR_DEEP_SHADOW);
    this.bar
      .rect(-halfBar, barY, ENEMY_BAR_WIDTH_PX * ratio, ENEMY_BAR_HEIGHT_PX)
      .fill(COLOR_FIRE_MID);
  }
}

/**
 * A ground ember: the Tiny ember sprite with a soft amber glow behind it, or
 * the 4 px shape diamond when art is absent. The pickup radius stays
 * server-owned at 24 px; this is decoration only.
 */
export class EmberVisual {
  readonly container = new Container();

  private readonly body = new Graphics();
  private readonly glowSprite: Sprite | null;
  private readonly sprite: Sprite | null;
  private readonly glowBaseScale: number;
  private readonly spriteBaseScale: number;

  constructor(loader: AssetLoader | null = null) {
    const emberTexture = loader !== null ? loader.get('fx.ember') : null;
    if (emberTexture === null) {
      this.body
        .poly([0, -4, 3, 0, 0, 4, -3, 0])
        .fill(COLOR_AMBER)
        .stroke({ width: 1, color: COLOR_FIRE_CORE, alpha: 0.7 });
      this.container.addChild(this.body);
      this.glowSprite = null;
      this.sprite = null;
      this.glowBaseScale = 1;
      this.spriteBaseScale = 1;
      return;
    }

    const ember = emberTexture as Texture;
    this.spriteBaseScale = 12 / Math.max(ember.width, ember.height);
    const sprite = new Sprite(ember);
    sprite.anchor.set(0.5);
    sprite.roundPixels = true;
    sprite.scale.set(this.spriteBaseScale);
    this.sprite = sprite;

    const glowTexture = loader !== null ? loader.get('fx.circle_01') : null;
    if (glowTexture === null) {
      this.glowSprite = null;
      this.glowBaseScale = 1;
      this.container.addChild(sprite);
      return;
    }

    const glow = glowTexture as Texture;
    this.glowBaseScale = 24 / Math.max(glow.width, glow.height);
    const glowSprite = new Sprite(glow);
    glowSprite.anchor.set(0.5);
    glowSprite.tint = COLOR_AMBER;
    glowSprite.blendMode = 'add';
    glowSprite.alpha = 0.5;
    glowSprite.scale.set(this.glowBaseScale);
    this.glowSprite = glowSprite;
    this.container.addChild(glowSprite, sprite);
  }

  setPosition(x: number, y: number): void {
    this.container.position.set(x, y);
  }

  /** Slow 1.2 s glow pulse; the sprite breathes half as much. */
  update(nowMs: number): void {
    if (this.sprite === null) {
      return;
    }
    const pulse = 1 + Math.sin((nowMs / 1200) * Math.PI * 2) * 0.12;
    this.sprite.scale.set(this.spriteBaseScale * (1 + (pulse - 1) * 0.5));
    if (this.glowSprite !== null) {
      this.glowSprite.scale.set(this.glowBaseScale * pulse);
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/**
 * A spitter glob in flight; damage is reported by the server, not here. With
 * art, a cold-tinted Particle Pack disc sits inside a thin dark rim.
 */
export class GlobVisual {
  readonly container = new Container();

  private readonly body = new Graphics();

  constructor(radiusPx: number, loader: AssetLoader | null = null) {
    const texture = loader !== null ? loader.get('fx.circle_01') : null;
    if (texture === null) {
      this.body
        .circle(0, 0, Math.max(2, radiusPx))
        .fill({ color: COLOR_COLD_HIGHLIGHT, alpha: 0.9 })
        .stroke({ width: 1, color: COLOR_DEEP_SHADOW });
      this.container.addChild(this.body);
      return;
    }

    const radius = Math.max(2, radiusPx);
    const rim = new Graphics();
    rim.circle(0, 0, radius).stroke({ width: 1, color: COLOR_DEEP_SHADOW });
    const circle = texture as Texture;
    const sprite = new Sprite(circle);
    sprite.anchor.set(0.5);
    sprite.tint = COLOR_COLD_HIGHLIGHT;
    sprite.alpha = 0.9;
    sprite.scale.set((radius * 2) / Math.max(circle.width, circle.height));
    this.container.addChild(rim, sprite);
  }

  setPosition(x: number, y: number): void {
    this.container.position.set(x, y);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

function polygonPoints(sides: number, radius: number, rotation: number): number[] {
  const points: number[] = [];
  for (let index = 0; index < sides; index += 1) {
    const angle = rotation + (index * Math.PI * 2) / sides;
    points.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  return points;
}

/**
 * A 3 px amber bullet with a short trail behind it, oriented along `aim`. With
 * art, a small amber-tinted Particle Pack spark sits at the bullet nose; the
 * trail and the collision point do not move.
 */
export class ProjectileVisual {
  readonly container = new Container();

  private readonly core = new Graphics();
  private readonly trail = new Graphics();

  constructor(aim: number, loader: AssetLoader | null = null) {
    this.trail.rect(-14, -0.5, 14, 1).fill({ color: COLOR_AMBER, alpha: 0.35 });
    const texture =
      loader !== null ? (loader.get('fx.trace_01') ?? loader.get('fx.spark_01')) : null;
    if (texture === null) {
      this.core.circle(0, 0, 3).fill(COLOR_AMBER);
      this.container.addChild(this.trail, this.core);
    } else {
      const spark = texture as Texture;
      const sprite = new Sprite(spark);
      sprite.anchor.set(0.5);
      sprite.tint = COLOR_AMBER;
      sprite.roundPixels = true;
      sprite.scale.set(8 / Math.max(spark.width, spark.height));
      this.container.addChild(this.trail, sprite);
    }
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
