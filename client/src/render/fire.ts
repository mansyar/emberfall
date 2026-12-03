/**
 * The composite campfire: stone ring, crossed logs, layered flames, embers, and
 * smoke, with three HP-driven states (FR-4, GDD §18).
 *
 * The fire never derives the light radius; the server owns it. A missing loader
 * or a missing flame texture falls back to the original shape fire so
 * `?art=off` and partial loads both keep working.
 */
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';

import {
  COLOR_COLD_HIGHLIGHT,
  COLOR_DEEP_SHADOW,
  COLOR_FIRE_CORE,
  COLOR_FIRE_DEEP,
  COLOR_FIRE_MID,
  COLOR_MUTED_STONE,
} from '../game/constants';
import type { AssetLoader } from './assets';

export type FireState = 'healthy' | 'low' | 'dying' | 'out';

/** How many sprite layers each fire state shows. */
export interface FireStateLayers {
  readonly flameCount: number;
  readonly fireCount: number;
  readonly sparkCount: number;
  readonly smokeCount: number;
  readonly emberCount: number;
  readonly glowAlpha: number;
}

/**
 * The visual budget per state. Healthy is four flame sprites plus two fire
 * sprites; low halves the flames; dying keeps one small flame and a spark; out
 * keeps only embers and ash.
 */
export const FIRE_STATE_LAYERS: Readonly<Record<FireState, FireStateLayers>> = {
  healthy: {
    flameCount: 4,
    fireCount: 2,
    sparkCount: 0,
    smokeCount: 2,
    emberCount: 4,
    glowAlpha: 0.24,
  },
  low: {
    flameCount: 2,
    fireCount: 1,
    sparkCount: 0,
    smokeCount: 3,
    emberCount: 3,
    glowAlpha: 0.16,
  },
  dying: {
    flameCount: 1,
    fireCount: 0,
    sparkCount: 2,
    smokeCount: 4,
    emberCount: 2,
    glowAlpha: 0.1,
  },
  out: {
    flameCount: 0,
    fireCount: 0,
    sparkCount: 0,
    smokeCount: 2,
    emberCount: 1,
    glowAlpha: 0,
  },
};

/**
 * Select the fire visual state from HP. Non-finite input reads as `out`, because
 * a malformed snapshot must not make the fire look healthy.
 */
export function fireStateFor(hp: number, maxHp: number): FireState {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0 || hp <= 0) {
    return 'out';
  }
  const ratio = Math.min(hp, maxHp) / maxHp;
  if (ratio < 0.25) {
    return 'dying';
  }
  if (ratio < 0.6) {
    return 'low';
  }
  return 'healthy';
}

export interface FireVisual {
  readonly container: Container;
  setHp(hp: number, maxHp: number): void;
  update(nowMs: number): void;
  destroy(): void;
}

export function createFireVisual(
  x: number,
  y: number,
  hp: number,
  maxHp: number,
  loader: AssetLoader | null,
  reducedMotion = false,
): FireVisual {
  if (loader === null) {
    return new ShapeFireVisual(x, y, hp, reducedMotion);
  }

  const flameTextures = firstTextures(loader, [
    'fx.flame_01',
    'fx.flame_02',
    'fx.flame_03',
    'fx.flame_04',
  ]);
  const fireTextures = firstTextures(loader, ['fx.fire_01', 'fx.fire_02']);
  if (flameTextures.length === 0 && fireTextures.length === 0) {
    return new ShapeFireVisual(x, y, hp, reducedMotion);
  }

  return new ArtFireVisual(x, y, hp, maxHp, loader, flameTextures, fireTextures, reducedMotion);
}

function firstTextures(loader: AssetLoader, ids: readonly string[]): Texture[] {
  const textures: Texture[] = [];
  for (const id of ids) {
    const texture = loader.get(id);
    if (texture !== null) {
      textures.push(texture as Texture);
    }
  }
  return textures;
}

const FIRE_BAR_WIDTH_PX = 40;
const FIRE_BAR_HEIGHT_PX = 4;
const FIRE_BAR_OFFSET_PX = 34;

const STONE_COUNT = 10;
const FLAME_COUNT = 4;
const FIRE_SPRITE_COUNT = 2;
const SPARK_COUNT = 2;
const SMOKE_COUNT = 4;
const EMBER_COUNT = 4;

const FLAME_OFFSETS = [
  { x: 0, y: -10, scale: 0.042 },
  { x: -7, y: -7, scale: 0.034 },
  { x: 7, y: -7, scale: 0.034 },
  { x: 0, y: -17, scale: 0.028 },
] as const;

const FIRE_OFFSETS = [
  { x: 0, y: -6, scale: 0.062 },
  { x: 0, y: -14, scale: 0.046 },
] as const;

const LOG_LAYOUT = [
  { x: -2, y: 2, rotation: 0.18, scale: 1.15 },
  { x: 1, y: -1, rotation: -0.5, scale: 1.05 },
  { x: -1, y: 0, rotation: 1.1, scale: 1.2 },
  { x: 2, y: 2, rotation: -1.25, scale: 0.95 },
] as const;

/**
 * The art fire. All layer sprites exist for the whole fire's lifetime and only
 * `visible`/transform change with HP, so `setHp` never allocates.
 */
class ArtFireVisual implements FireVisual {
  readonly container = new Container();

  private readonly glow = new Sprite();
  private readonly bar = new Graphics();
  private readonly flames: Sprite[] = [];
  private readonly fires: Sprite[] = [];
  private readonly sparks: Sprite[] = [];
  private readonly smoke: Sprite[] = [];
  private readonly embers: Sprite[] = [];
  private readonly flameBase = new Map<Sprite, { x: number; y: number; scale: number }>();
  private readonly fireBase = new Map<Sprite, { x: number; y: number; scale: number }>();
  private readonly smokeBase = new Map<Sprite, { x: number; y: number; scale: number }>();
  private readonly reducedMotion: boolean;
  private hp = 0;
  private maxHp = 0;
  private state: FireState = 'out';

  constructor(
    x: number,
    y: number,
    hp: number,
    maxHp: number,
    loader: AssetLoader,
    flameTextures: readonly Texture[],
    fireTextures: readonly Texture[],
    reducedMotion: boolean,
  ) {
    this.reducedMotion = reducedMotion;
    this.container.position.set(x, y);

    const glowTexture = loader.get('fx.light_01');
    if (glowTexture !== null) {
      this.glow.texture = glowTexture as Texture;
      this.glow.anchor.set(0.5);
      this.glow.position.set(0, -6);
      this.glow.scale.set(0.2);
      this.glow.tint = COLOR_FIRE_MID;
      this.glow.blendMode = 'add';
      this.container.addChild(this.glow);
    }

    this.buildStoneRing();
    this.buildLogs();
    this.buildEmbers(loader);
    this.buildFires(loader, flameTextures, fireTextures);
    this.buildSmoke(loader);

    this.container.addChild(this.bar);
    this.setHp(hp, maxHp);
  }

  setHp(hp: number, maxHp: number): void {
    const safeMax = Number.isFinite(maxHp) && maxHp > 0 ? maxHp : 0;
    const safeHp = Number.isFinite(hp) ? Math.min(Math.max(hp, 0), safeMax) : 0;
    const nextState = fireStateFor(hp, maxHp);
    if (safeHp === this.hp && safeMax === this.maxHp && nextState === this.state) {
      return;
    }

    this.hp = safeHp;
    this.maxHp = safeMax;
    this.applyState(nextState);
    this.drawBar();
  }

  /** Slow deterministic flicker; reduced motion keeps the static layers. */
  update(nowMs: number): void {
    if (this.reducedMotion || !Number.isFinite(nowMs)) {
      return;
    }

    this.flames.forEach((sprite, index) => {
      if (!sprite.visible) {
        return;
      }
      const base = this.flameBase.get(sprite);
      if (base === undefined) {
        return;
      }
      const phase = index * 1.7;
      sprite.scale.set(base.scale * (1 + Math.sin(nowMs / 120 + phase) * 0.1));
      sprite.position.set(
        base.x + Math.sin(nowMs / 200 + phase) * 1.5,
        base.y + Math.sin(nowMs / 160 + phase) * 1.5,
      );
      sprite.alpha = 0.92 + Math.sin(nowMs / 140 + phase) * 0.08;
    });

    this.fires.forEach((sprite, index) => {
      if (!sprite.visible) {
        return;
      }
      const base = this.fireBase.get(sprite);
      if (base === undefined) {
        return;
      }
      sprite.scale.set(base.scale * (1 + Math.sin(nowMs / 210 + index) * 0.06));
    });

    this.sparks.forEach((sprite, index) => {
      if (!sprite.visible) {
        return;
      }
      sprite.alpha = 0.55 + Math.sin(nowMs / 90 + index * 2.1) * 0.35;
    });

    this.smoke.forEach((sprite, index) => {
      if (!sprite.visible) {
        return;
      }
      const base = this.smokeBase.get(sprite);
      if (base === undefined) {
        return;
      }
      const progress = (((nowMs / 4200 + index * 0.27) % 1) + 1) % 1;
      sprite.position.set(base.x + Math.sin(nowMs / 900 + index) * 4, base.y - progress * 20);
      sprite.scale.set(base.scale * (1 + progress * 0.5));
      sprite.alpha = (1 - progress) * 0.28;
    });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  /**
   * The ring is authored in vector pixels rather than taken from a tile: the
   * Tiny Dungeon stone tiles are full opaque 16×16 blocks and read as squares
   * when scattered. Small stepped rectangles keep the fire grounded at 16 px.
   */
  private buildStoneRing(): void {
    const stones = new Graphics();
    for (let index = 0; index < STONE_COUNT; index += 1) {
      const angle = (index / STONE_COUNT) * Math.PI * 2 + 0.2;
      const x = Math.round(Math.cos(angle) * 27);
      const y = Math.round(Math.sin(angle) * 14 + 4);
      stones
        .rect(x - 4, y - 3, 8, 6)
        .fill(COLOR_MUTED_STONE)
        .rect(x - 4, y - 3, 8, 1)
        .fill(COLOR_COLD_HIGHLIGHT)
        .rect(x - 3, y + 2, 6, 1)
        .fill(COLOR_DEEP_SHADOW);
    }
    this.container.addChild(stones);
  }

  /** Four crossed charcoal logs with ember-lit ends, drawn as crisp pixels. */
  private buildLogs(): void {
    for (const layout of LOG_LAYOUT) {
      const log = new Graphics();
      log
        .roundRect(-8, -2, 16, 4, 1)
        .fill(COLOR_DEEP_SHADOW)
        .roundRect(-8, -2, 16, 1, 1)
        .fill(COLOR_MUTED_STONE)
        .rect(-8, -1, 2, 2)
        .fill(COLOR_FIRE_DEEP);
      log.position.set(layout.x, layout.y + 2);
      log.rotation = layout.rotation;
      log.scale.set(layout.scale);
      this.container.addChild(log);
    }
  }

  private buildEmbers(loader: AssetLoader): void {
    const texture = loader.get('fx.spark_01');
    if (texture === null) {
      return;
    }

    for (let index = 0; index < EMBER_COUNT; index += 1) {
      const angle = (index / EMBER_COUNT) * Math.PI * 2;
      const sprite = new Sprite(texture as Texture);
      sprite.anchor.set(0.5);
      sprite.position.set(Math.cos(angle) * 13, Math.sin(angle) * 6 + 5);
      sprite.scale.set(0.012);
      sprite.tint = COLOR_FIRE_DEEP;
      this.embers.push(sprite);
      this.container.addChild(sprite);
    }
  }

  private buildFires(
    loader: AssetLoader,
    flameTextures: readonly Texture[],
    fireTextures: readonly Texture[],
  ): void {
    for (let index = 0; index < FLAME_COUNT; index += 1) {
      if (flameTextures.length === 0) {
        break;
      }
      const layout = FLAME_OFFSETS[index];
      if (layout === undefined) {
        continue;
      }
      const sprite = new Sprite(flameTextures[index % flameTextures.length]);
      sprite.anchor.set(0.5);
      sprite.position.set(layout.x, layout.y);
      sprite.scale.set(layout.scale);
      this.flameBase.set(sprite, { x: layout.x, y: layout.y, scale: layout.scale });
      this.flames.push(sprite);
      this.container.addChild(sprite);
    }

    for (let index = 0; index < FIRE_SPRITE_COUNT; index += 1) {
      if (fireTextures.length === 0) {
        break;
      }
      const layout = FIRE_OFFSETS[index];
      if (layout === undefined) {
        continue;
      }
      const sprite = new Sprite(fireTextures[index % fireTextures.length]);
      sprite.anchor.set(0.5);
      sprite.position.set(layout.x, layout.y);
      sprite.scale.set(layout.scale);
      sprite.tint = '#ffd08a';
      this.fireBase.set(sprite, { x: layout.x, y: layout.y, scale: layout.scale });
      this.fires.push(sprite);
      this.container.addChild(sprite);
    }

    const sparkTexture =
      (loader.get('fx.spark_01') as Texture | null) ??
      this.fires[0]?.texture ??
      this.flames[0]?.texture ??
      null;
    if (sparkTexture === null) {
      return;
    }
    for (let index = 0; index < SPARK_COUNT; index += 1) {
      const sprite = new Sprite(sparkTexture);
      sprite.anchor.set(0.5);
      sprite.position.set(index === 0 ? -5 : 5, -26 - index * 4);
      sprite.scale.set(0.012);
      sprite.tint = COLOR_FIRE_CORE;
      this.sparks.push(sprite);
      this.container.addChild(sprite);
    }
  }

  private buildSmoke(loader: AssetLoader): void {
    const texture = loader.get('fx.smoke_01');
    if (texture === null) {
      return;
    }

    for (let index = 0; index < SMOKE_COUNT; index += 1) {
      const layout = {
        x: (index - 1.5) * 5,
        y: -32 - index * 3,
        scale: 0.045 + index * 0.004,
      };
      const sprite = new Sprite(texture as Texture);
      sprite.anchor.set(0.5);
      sprite.position.set(layout.x, layout.y);
      sprite.scale.set(layout.scale);
      sprite.alpha = 0.22;
      this.smokeBase.set(sprite, layout);
      this.smoke.push(sprite);
      this.container.addChild(sprite);
    }
  }

  private applyState(state: FireState): void {
    this.state = state;
    const plan = FIRE_STATE_LAYERS[state];

    this.glow.visible = plan.glowAlpha > 0;
    this.glow.alpha = plan.glowAlpha;

    this.flames.forEach((sprite, index) => {
      sprite.visible = index < plan.flameCount;
    });
    this.fires.forEach((sprite, index) => {
      sprite.visible = index < plan.fireCount;
    });
    this.sparks.forEach((sprite, index) => {
      sprite.visible = index < plan.sparkCount;
    });
    this.smoke.forEach((sprite, index) => {
      sprite.visible = index < plan.smokeCount;
    });
    this.embers.forEach((sprite, index) => {
      sprite.visible = index < plan.emberCount;
    });

    this.resetStaticPose();
  }

  private resetStaticPose(): void {
    this.flames.forEach((sprite) => {
      const base = this.flameBase.get(sprite);
      if (base !== undefined) {
        sprite.position.set(base.x, base.y);
        sprite.scale.set(base.scale);
      }
      sprite.alpha = 1;
    });
    this.fires.forEach((sprite) => {
      const base = this.fireBase.get(sprite);
      if (base !== undefined) {
        sprite.position.set(base.x, base.y);
        sprite.scale.set(base.scale);
      }
    });
    this.sparks.forEach((sprite) => {
      sprite.alpha = 0.7;
    });
    this.smoke.forEach((sprite) => {
      const base = this.smokeBase.get(sprite);
      if (base !== undefined) {
        sprite.position.set(base.x, base.y);
        sprite.scale.set(base.scale);
      }
      sprite.alpha = 0.22;
    });
  }

  private drawBar(): void {
    const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 0;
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
 * Gentle shape-fire breathe. Reduced motion freezes it at 1 (FR-11); the HP
 * radius and bar still update.
 */
export function firePulseScale(nowMs: number, reducedMotion = false): number {
  if (reducedMotion) {
    return 1;
  }
  return 1 + Math.sin(nowMs / 180) * 0.05;
}

/**
 * The original shape fire, kept as the `?art=off` and missing-texture fallback.
 * Its radius still shrinks with HP and it still shows the small HP bar.
 */
export class ShapeFireVisual implements FireVisual {
  readonly container = new Container();

  private readonly glow = new Graphics();
  private readonly bar = new Graphics();
  private readonly reducedMotion: boolean;
  private hp: number;
  private maxHp: number;

  constructor(x: number, y: number, hp: number, reducedMotion = false) {
    this.reducedMotion = reducedMotion;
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
    this.glow.scale.set(firePulseScale(nowMs, this.reducedMotion));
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

    this.drawBar(ratio);
  }

  private drawBar(ratio: number): void {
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
