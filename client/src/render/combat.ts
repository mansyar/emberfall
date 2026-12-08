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
  ENEMY_HIT_FLASH_MIN_INTERVAL_MS,
  ENEMY_HIT_FLASH_MS,
  SHOT_TRAIL_FADE_MS,
  SHOT_TRAIL_LENGTH_PX,
} from '../game/constants';
import { pelletAngles } from '../game/projectiles';
import {
  enemySpriteIdForKind,
  SLOW_MARK_COLOR,
  SLOW_TINT,
  slowMarkerPolygon,
  spriteScaleForRadius,
  type EnemyTell,
} from './actors';
import type { AssetLoader } from './assets';
import { createFireVisual, type FireVisual } from './fire';
import { createLightVisual, ShapeLightVisual, type LightVisual } from './light';
import type { MotionPose } from './motion';
import { createPropsLayer } from './world';

const ENEMY_BAR_WIDTH_PX = 20;
const ENEMY_BAR_HEIGHT_PX = 3;

// Distinct pellet and bolt colors keep each weapon's fire readable.
const SCATTER_PELLET_COLOR = 0xff8a2b;
const SCATTER_TRAIL_COLOR = 0xffb347;
const NEEDLE_CORE_COLOR = 0xfff6df;
const NEEDLE_TRAIL_COLOR = 0xbfefff;
const SCATTER_TRAIL_LENGTH_PX = 22;
const NEEDLE_TRAIL_LENGTH_PX = 110;

// Weapon identity colors: warm ember cone and cold cyan-white chain spark.
const FLAME_CONE_DEEP = 0xe8622c;
const FLAME_CONE_MID = 0xffb347;
const FLAME_CONE_CORE = 0xffe9b0;
const FLAME_CONE_FADE_MS = 160;
const FLAME_CONE_PIXEL_PX = 4;
const SPARK_CORE_COLOR = 0xffffff;
const SPARK_TRAIL_COLOR = 0x8cf4ff;
const SPARK_TRAIL_LENGTH_PX = 26;
const CHAIN_ARC_FADE_MS = 200;
const CHAIN_ARC_PIXEL_PX = 4;
const CHAIN_ARC_JAG_PX = 6;

/** Dawn Bell pulse lifetime, shared by the visual and its presentation timer. */
export const BELL_PULSE_FADE_MS = 400;
/** Crit hit-spark lifetime and the attacker-only hit-stop budget (FR-12). */
export const CRIT_SPARK_FADE_MS = 200;
export const CRIT_HIT_STOP_MS = 40;
const BELL_PULSE_SNAP_PX = 4;

/**
 * Expanding bell ring radius. Pure and pixel-snapped so the pulse reads as a
 * chunky retro ring with or without textures (`?art=off`).
 */
export function bellPulseRadius(progress: number, maxRadiusPx: number): number {
  const clamped = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const radius = Math.max(4, maxRadiusPx * clamped);
  return Math.round(radius / BELL_PULSE_SNAP_PX) * BELL_PULSE_SNAP_PX;
}

/** Ring opacity fades linearly; reduced motion keeps a static visible ring. */
export function bellPulseAlpha(progress: number): number {
  const clamped = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  return 1 - clamped * 0.8;
}

/** Evenly spaced spoke angles give the pulse a distinct silhouette. */
export function bellPulseSpokes(count = 8): number[] {
  const total = Math.max(2, Math.round(count));
  return Array.from({ length: total }, (_, index) => (index * 2 * Math.PI) / total);
}

/** Four-point crit spark outline, pixel-friendly and color-independent. */
export function critSparkPolygon(outerPx: number, innerPx: number): number[] {
  const outer = Math.max(2, Math.round(outerPx));
  const inner = Math.max(1, Math.round(innerPx));
  return [
    0,
    -outer,
    inner,
    -inner,
    outer,
    0,
    inner,
    inner,
    0,
    outer,
    -inner,
    inner,
    -outer,
    0,
    -inner,
    -inner,
  ];
}

/** Pixel-snapped cone outline, grown from the muzzle along its aim. */
export function coneBurstPolygon(rangePx: number, halfAngleRad: number): number[] {
  const points: number[] = [0, 0];
  const steps = 6;
  for (let step = 0; step <= steps; step += 1) {
    const angle = -halfAngleRad + (2 * halfAngleRad * step) / steps;
    points.push(
      Math.round((Math.cos(angle) * rangePx) / FLAME_CONE_PIXEL_PX) * FLAME_CONE_PIXEL_PX,
      Math.round((Math.sin(angle) * rangePx) / FLAME_CONE_PIXEL_PX) * FLAME_CONE_PIXEL_PX,
    );
  }
  return points;
}

/**
 * Pixel-snapped jagged midpoint between two arc points. Fully deterministic,
 * so the same arc always redraws the same lightning shape in tests and renders.
 */
export function chainArcSegments(
  points: readonly { readonly x: number; readonly y: number }[],
): readonly { readonly x: number; readonly y: number }[][] {
  const segments: Array<Array<{ x: number; y: number }>> = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index] as { readonly x: number; readonly y: number };
    const to = points[index + 1] as { readonly x: number; readonly y: number };
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    const zig = length > 0 ? 1 : 0;
    const midX = (from.x + to.x) / 2 + (zig ? (-dy / length) * CHAIN_ARC_JAG_PX : 0);
    const midY = (from.y + to.y) / 2 + (zig ? (dx / length) * CHAIN_ARC_JAG_PX : 0);
    const snap = (value: number): number =>
      Math.round(value / CHAIN_ARC_PIXEL_PX) * CHAIN_ARC_PIXEL_PX;
    segments.push([
      { x: snap(from.x), y: snap(from.y) },
      { x: snap(midX), y: snap(midY) },
      { x: snap(to.x), y: snap(to.y) },
    ]);
  }
  return segments;
}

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

export interface FlashGate {
  /** True when this onset is allowed; records the onset when allowed. */
  allow(nowMs: number): boolean;
}

/**
 * Minimum-interval gate for hit flashes (AC-10). Onsets accepted by the gate are
 * always at least `intervalMs` apart, which caps any rolling second at three.
 */
export function createFlashGate(intervalMs: number): FlashGate {
  let lastOnsetMs = Number.NEGATIVE_INFINITY;
  return {
    allow(nowMs: number): boolean {
      if (nowMs - lastOnsetMs < intervalMs) {
        return false;
      }
      lastOnsetMs = nowMs;
      return true;
    },
  };
}

/** A per-kind idle transform; the returned object is shared between frames. */
export interface EnemyIdlePose {
  bodyY: number;
  rotationRad: number;
  scale: number;
}

const IDLE_POSE: EnemyIdlePose = { bodyY: 0, rotationRad: 0, scale: 1 };

/**
 * Per-kind idle motion so silhouettes read apart in a crowd. Reduced motion
 * returns identity: no bob, rock, or pulse (FR-11, P2.T1.2).
 */
export function enemyIdleTransform(
  kind: number,
  nowMs: number,
  reducedMotion: boolean,
  leanRad = 0,
  bobPx = 0,
): EnemyIdlePose {
  if (reducedMotion) {
    IDLE_POSE.bodyY = 0;
    IDLE_POSE.rotationRad = 0;
    IDLE_POSE.scale = 1;
    return IDLE_POSE;
  }
  IDLE_POSE.bodyY = bobPx;
  if (kind === SWARMLING.kind) {
    IDLE_POSE.rotationRad = Math.sin(nowMs / 90) * 0.25 + leanRad;
    IDLE_POSE.scale = 1;
    return IDLE_POSE;
  }
  if (kind === CINDER.kind) {
    IDLE_POSE.rotationRad = leanRad;
    IDLE_POSE.scale = 1 + Math.sin(nowMs / 110) * 0.08;
    return IDLE_POSE;
  }
  if (kind === SPITTER.kind) {
    IDLE_POSE.rotationRad = Math.sin(nowMs / 700) * 0.08 + leanRad;
    IDLE_POSE.scale = 1;
    return IDLE_POSE;
  }
  if (kind === BRUTE.kind) {
    IDLE_POSE.rotationRad = leanRad;
    IDLE_POSE.scale = 1 + Math.sin(nowMs / 700) * 0.03;
    return IDLE_POSE;
  }
  IDLE_POSE.rotationRad = leanRad;
  IDLE_POSE.scale = 1 + Math.sin(nowMs / 420) * 0.05;
  return IDLE_POSE;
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
 * Dawn Bell's expanding ring. Drawn from geometry only, so the same pulse shows
 * with art on and with `?art=off` (NFR-2, FR-10).
 */
export class BellPulseVisual {
  readonly container = new Container();
  readonly expiresAtMs: number;
  private readonly ring = new Graphics();
  private readonly radiusPx: number;

  constructor(x: number, y: number, nowMs: number, radiusPx = 160) {
    this.radiusPx = radiusPx;
    this.expiresAtMs = nowMs + BELL_PULSE_FADE_MS;
    this.container.position.set(x, y);
    this.container.addChild(this.ring);
    this.setProgress(0);
  }

  setProgress(progress: number, reducedMotion = false): void {
    const shown = reducedMotion ? 0.5 : progress;
    const radius = bellPulseRadius(shown, this.radiusPx);
    const alpha = bellPulseAlpha(shown);
    this.ring.clear();
    this.ring.circle(0, 0, radius).stroke({ width: 2, color: COLOR_FIRE_MID, alpha });
    this.ring
      .circle(0, 0, Math.max(2, radius - BELL_PULSE_SNAP_PX))
      .stroke({ width: 1, color: COLOR_FIRE_CORE, alpha: alpha * 0.8 });
    for (const angle of bellPulseSpokes()) {
      const from = radius * 0.7;
      this.ring
        .moveTo(
          Math.round((Math.cos(angle) * from) / BELL_PULSE_SNAP_PX) * BELL_PULSE_SNAP_PX,
          Math.round((Math.sin(angle) * from) / BELL_PULSE_SNAP_PX) * BELL_PULSE_SNAP_PX,
        )
        .lineTo(
          Math.round((Math.cos(angle) * radius) / BELL_PULSE_SNAP_PX) * BELL_PULSE_SNAP_PX,
          Math.round((Math.sin(angle) * radius) / BELL_PULSE_SNAP_PX) * BELL_PULSE_SNAP_PX,
        )
        .stroke({ width: 2, color: COLOR_FIRE_CORE, alpha: alpha * 0.7 });
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/** Warm four-point spark on a confirmed crit, independent of textures. */
export class CritSparkVisual {
  readonly container = new Container();
  readonly expiresAtMs: number;
  private readonly spark = new Graphics();

  constructor(x: number, y: number, nowMs: number) {
    this.expiresAtMs = nowMs + CRIT_SPARK_FADE_MS;
    this.container.position.set(x, y);
    this.container.addChild(this.spark);
    this.setProgress(0);
  }

  setProgress(progress: number, reducedMotion = false): void {
    const clamped = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
    const alpha = 1 - clamped;
    const size = reducedMotion ? 10 : 6 + clamped * 6;
    this.spark.clear();
    this.spark
      .poly(critSparkPolygon(size, Math.max(2, size * 0.3)))
      .fill({ color: COLOR_FIRE_CORE, alpha });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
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
  private readonly slowMark = new Graphics();
  private readonly tell = new Graphics();
  private readonly reducedMotion: boolean;
  private readonly flashGate = createFlashGate(ENEMY_HIT_FLASH_MIN_INTERVAL_MS);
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
  private slowed = false;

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

    this.container.addChild(
      this.shadow,
      this.body,
      this.flashRing,
      this.slowMark,
      this.bar,
      this.tell,
    );
    this.drawSlowMark();
  }

  /** Slowdown is shape + tint + motion, never color alone (NFR-4). */
  setSlowed(slowed: boolean): void {
    if (this.slowed === slowed) {
      return;
    }
    this.slowed = slowed;
    this.applySlowTint();
    this.drawSlowMark();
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
    if (this.flashing || !this.flashGate.allow(nowMs)) {
      return;
    }
    this.flashing = true;
    this.applySlowTint();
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
      this.applySlowTint();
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
    const pose = enemyIdleTransform(
      this.kind,
      nowMs,
      this.reducedMotion,
      this.motionLeanRad,
      this.motionBobPx,
    );
    this.body.y = pose.bodyY;
    this.body.rotation = pose.rotationRad;
    this.body.scale.set(pose.scale);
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

  private applySlowTint(): void {
    this.body.tint = this.slowed && !this.flashing ? SLOW_TINT : 0xffffff;
  }

  /** Dashed ice ring plus a diamond above the head: shape reads without color. */
  private drawSlowMark(): void {
    this.slowMark.clear();
    if (!this.slowed) {
      return;
    }
    const ringRadius = this.radiusPx + 4;
    for (const angle of bellPulseSpokes(6)) {
      const start = angle;
      const end = angle + Math.PI / 9;
      this.slowMark
        .moveTo(Math.cos(start) * ringRadius, Math.sin(start) * ringRadius)
        .lineTo(Math.cos(end) * ringRadius, Math.sin(end) * ringRadius)
        .stroke({ width: 2, color: SLOW_MARK_COLOR, alpha: 0.9 });
    }
    const diamondY = -(this.radiusPx + 14);
    this.slowMark
      .poly(
        slowMarkerPolygon(4).map((value, index) => (index % 2 === 0 ? value : value + diamondY)),
      )
      .fill(SLOW_MARK_COLOR);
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
 * Slow 1.2 s glow pulse. Reduced motion freezes it at 1 so the ember stays a
 * static marker (FR-11).
 */
export function emberPulseScale(nowMs: number, reducedMotion = false): number {
  if (reducedMotion) {
    return 1;
  }
  return 1 + Math.sin((nowMs / 1200) * Math.PI * 2) * 0.12;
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
  private readonly reducedMotion: boolean;

  constructor(loader: AssetLoader | null = null, reducedMotion = false) {
    this.reducedMotion = reducedMotion;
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
    const pulse = emberPulseScale(nowMs, this.reducedMotion);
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
 * A locally simulated bolt oriented along `aim`. Its silhouette comes from the
 * weapon that fired it, captured at construction: a warm 5 px Ember Pistol
 * bolt, a compact orange Scattergun pellet, or a long ivory Needle Bow needle.
 * With art, a tinted Particle Pack spark sits at the nose of each shape; the
 * collision point never moves.
 */
export class ProjectileVisual {
  readonly container = new Container();

  private readonly core = new Graphics();
  private readonly trail = new Graphics();

  constructor(aim: number, loader: AssetLoader | null = null, weaponId = 'ember_pistol') {
    const texture =
      loader !== null ? (loader.get('fx.trace_01') ?? loader.get('fx.spark_01')) : null;

    if (weaponId === 'scatter') {
      this.trail.rect(-10, -1, 10, 2).fill({ color: SCATTER_TRAIL_COLOR, alpha: 0.4 });
      if (texture === null) {
        this.core.circle(0, 0, 2.5).fill(SCATTER_PELLET_COLOR);
        this.container.addChild(this.trail, this.core);
      } else {
        this.addSprite(texture as Texture, SCATTER_PELLET_COLOR, 7);
      }
    } else if (weaponId === 'needle') {
      this.trail.rect(-34, -1.5, 34, 3).fill({ color: NEEDLE_TRAIL_COLOR, alpha: 0.45 });
      if (texture === null) {
        this.core
          .poly([-5, 0, 1, -2.5, 8, 0, 1, 2.5])
          .fill(NEEDLE_CORE_COLOR)
          .stroke({ width: 1, color: NEEDLE_TRAIL_COLOR });
        this.container.addChild(this.trail, this.core);
      } else {
        this.addSprite(texture as Texture, NEEDLE_CORE_COLOR, 16);
      }
    } else if (weaponId === 'spark') {
      this.trail
        .rect(-SPARK_TRAIL_LENGTH_PX, -1, SPARK_TRAIL_LENGTH_PX, 2)
        .fill({ color: SPARK_TRAIL_COLOR, alpha: 0.5 });
      if (texture === null) {
        this.core
          .poly([-4, 0, 0, -3, 7, 0, 0, 3])
          .fill(SPARK_CORE_COLOR)
          .stroke({ width: 1, color: SPARK_TRAIL_COLOR });
        this.container.addChild(this.trail, this.core);
      } else {
        this.addSprite(texture as Texture, SPARK_CORE_COLOR, 14);
      }
    } else {
      this.trail.rect(-24, -1, 24, 2).fill({ color: COLOR_AMBER, alpha: 0.35 });
      if (texture === null) {
        this.core.circle(0, 0, 5).fill(COLOR_AMBER);
        this.container.addChild(this.trail, this.core);
      } else {
        this.addSprite(texture as Texture, COLOR_AMBER, 12);
      }
    }
    this.container.rotation = aim;
  }

  private addSprite(texture: Texture, tint: number | string, sizePx: number): void {
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.tint = tint;
    sprite.roundPixels = true;
    sprite.scale.set(sizePx / Math.max(texture.width, texture.height));
    this.container.addChild(this.trail, sprite);
  }

  setPosition(x: number, y: number): void {
    this.container.position.set(x, y);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/**
 * Another player's muzzle flash, drawn in the firing weapon's identity: one
 * amber line for the Pistol, six short fanned orange lines for the Scattergun,
 * or one long crisp ivory/cyan piercing line for the Needle Bow.
 */
export class ShotTrailVisual {
  readonly container = new Container();
  readonly expiresAtMs: number;

  constructor(
    x: number,
    y: number,
    aim: number,
    nowMs: number,
    weaponId = 'ember_pistol',
    pellets = 1,
    spreadDeg = 0,
  ) {
    if (weaponId === 'scatter') {
      const angles = pelletAngles(0, pellets, spreadDeg);
      for (const angle of angles) {
        const line = new Graphics();
        line
          .moveTo(0, 0)
          .lineTo(SCATTER_TRAIL_LENGTH_PX, 0)
          .stroke({ width: 1.5, color: SCATTER_TRAIL_COLOR, alpha: 0.85 });
        line.rotation = angle;
        this.container.addChild(line);
      }
    } else if (weaponId === 'spark') {
      const line = new Graphics();
      line
        .moveTo(0, 0)
        .lineTo(SPARK_TRAIL_LENGTH_PX, 0)
        .stroke({ width: 2, color: SPARK_TRAIL_COLOR, alpha: 0.95 });
      line
        .moveTo(0, 0)
        .lineTo(SPARK_TRAIL_LENGTH_PX / 2, 0)
        .stroke({ width: 1, color: SPARK_CORE_COLOR, alpha: 1 });
      this.container.addChild(line);
    } else {
      const needle = weaponId === 'needle';
      const line = new Graphics();
      line
        .moveTo(0, 0)
        .lineTo(needle ? NEEDLE_TRAIL_LENGTH_PX : SHOT_TRAIL_LENGTH_PX, 0)
        .stroke({
          width: needle ? 1.5 : 2,
          color: needle ? NEEDLE_TRAIL_COLOR : COLOR_AMBER,
          alpha: needle ? 0.95 : 0.8,
        });
      this.container.addChild(line);
    }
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

/**
 * Short amber flame cone drawn from a muzzle. Three nested pixel-snapped bands
 * read as a hot core inside a cooler burst and fade in ~160 ms.
 */
export class ConeBurstVisual {
  readonly container = new Container();
  readonly expiresAtMs: number;

  constructor(x: number, y: number, aim: number, nowMs: number, rangePx = 180, coneAngleDeg = 50) {
    const halfAngleRad = (coneAngleDeg * Math.PI) / 360;
    const bands: ReadonlyArray<readonly [number, number, number]> = [
      [rangePx, FLAME_CONE_DEEP, 0.28],
      [rangePx * 0.78, FLAME_CONE_MID, 0.5],
      [rangePx * 0.5, FLAME_CONE_CORE, 0.65],
    ];
    for (const [radius, color, alpha] of bands) {
      const cone = new Graphics();
      cone.poly(coneBurstPolygon(radius, halfAngleRad)).fill({ color, alpha });
      this.container.addChild(cone);
    }
    this.container.position.set(x, y);
    this.container.rotation = Math.round(aim * 64) / 64;
    this.expiresAtMs = nowMs + FLAME_CONE_FADE_MS;
  }

  update(nowMs: number): void {
    this.container.alpha = Math.max(0, (this.expiresAtMs - nowMs) / FLAME_CONE_FADE_MS);
  }

  get expired(): boolean {
    return this.container.alpha <= 0;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/** Jagged cyan-white lightning drawn between consecutive arc points. */
export class ChainArcVisual {
  readonly container = new Container();
  readonly expiresAtMs: number;

  constructor(points: readonly { readonly x: number; readonly y: number }[], nowMs: number) {
    for (const segment of chainArcSegments(points)) {
      for (const [index, point] of segment.entries()) {
        if (index === 0) continue;
        const previous = segment[index - 1] as { readonly x: number; readonly y: number };
        const line = new Graphics();
        line
          .moveTo(previous.x, previous.y)
          .lineTo(point.x, point.y)
          .stroke({ width: 2, color: SPARK_TRAIL_COLOR, alpha: 0.85 });
        line
          .moveTo(previous.x, previous.y)
          .lineTo(point.x, point.y)
          .stroke({ width: 1, color: SPARK_CORE_COLOR, alpha: 1 });
        this.container.addChild(line);
      }
    }
    this.expiresAtMs = nowMs + CHAIN_ARC_FADE_MS;
  }

  update(nowMs: number): void {
    this.container.alpha = Math.max(0, (this.expiresAtMs - nowMs) / CHAIN_ARC_FADE_MS);
  }

  get expired(): boolean {
    return this.container.alpha <= 0;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
