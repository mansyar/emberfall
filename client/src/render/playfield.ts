/**
 * Pixi drawing for the fixed playfield and player avatars (GDD §18).
 *
 * Nothing here reads game state; the game loop owns positions and calls these
 * setters once per frame.
 */
import { CAMPSITE, STOKE, type Arena } from '@emberfall/content';
import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';

import {
  AIM_LINE_LENGTH_PX,
  COLOR_COLD_HIGHLIGHT,
  COLOR_COOL_MID,
  COLOR_DEEP_SHADOW,
  COLOR_FIRE_CORE,
  COLOR_FIRE_DEEP,
  COLOR_FIRE_MID,
  COLOR_NIGHT,
  COLOR_PLAYER_OUTLINE,
  COLOR_TEXT,
  GRID_SPACING_PX,
  PLAYER_VISUAL_RADIUS_PX,
} from '../game/constants';
import { createPlayerTexture } from './actors';
import type { AssetLoader } from './assets';
import type { MotionPose } from './motion';
import { createWorldLayer } from './world';

/**
 * Background for the arena. With art loaded, the campsite world layer replaces
 * the shape grid; otherwise the original 80 px grid and border stay in place.
 */
export function createPlayfieldBackground(
  loader: AssetLoader | null = null,
  arena: Arena = CAMPSITE,
): Container {
  const world = createWorldLayer(arena, loader);
  const root = new Container();
  root.addChild(world ?? createShapeBackground(arena));
  const dressing = createArenaDressing(arena);
  if (dressing !== null) {
    root.addChild(dressing);
  }
  return root;
}

/**
 * Shape-only ground dressing that separates the non-campsite arenas with the
 * existing palette (no new art): the pond reads as a pale ice sheet with
 * crack strokes, the chapel as a stone floor inset with a central aisle.
 * Campsite dressing is `null`, so its painted background is untouched. The
 * pillars/pews and boulders/pines are the arena's real obstacles, already
 * drawn as rects by `createArena` on the arena layer above this one.
 */
export function createArenaDressing(arena: Arena): Container | null {
  if (arena.id === 'pond') {
    const layer = new Container();
    const ice = new Graphics();
    ice
      .ellipse(arena.width / 2, arena.height / 2, 540, 290)
      .fill({ color: COLOR_COLD_HIGHLIGHT, alpha: 0.13 })
      .stroke({ width: 2, color: COLOR_COLD_HIGHLIGHT, alpha: 0.55 });
    layer.addChild(ice);
    const cracks = new Graphics();
    const crackSegments: readonly (readonly [number, number, number, number])[] = [
      [300, 220, 460, 300],
      [460, 300, 560, 285],
      [700, 180, 760, 320],
      [760, 320, 920, 360],
      [420, 480, 600, 430],
      [820, 520, 940, 440],
    ];
    for (const [x1, y1, x2, y2] of crackSegments) {
      cracks.moveTo(x1, y1).lineTo(x2, y2);
    }
    cracks.stroke({ width: 1.5, color: COLOR_TEXT, alpha: 0.35 });
    layer.addChild(cracks);
    return layer;
  }
  if (arena.id === 'chapel') {
    const layer = new Container();
    const floor = new Graphics();
    floor
      .rect(110, 70, arena.width - 220, arena.height - 140)
      .fill({ color: COLOR_COOL_MID, alpha: 0.28 })
      .stroke({ width: 2, color: COLOR_COLD_HIGHLIGHT, alpha: 0.5 });
    layer.addChild(floor);
    const aisle = new Graphics();
    aisle
      .rect(arena.width / 2 - 80, 70, 160, arena.height - 140)
      .fill({ color: COLOR_COLD_HIGHLIGHT, alpha: 0.1 });
    layer.addChild(aisle);
    return layer;
  }
  return null;
}

/** The `?art=off` background: night fill, 80 px grid, and a 2 px border. */
function createShapeBackground(arena: Arena = CAMPSITE): Container {
  const layer = new Container();
  const { width, height } = arena;

  const background = new Graphics();
  background.rect(0, 0, width, height).fill(COLOR_NIGHT);
  layer.addChild(background);

  const grid = new Graphics();
  for (let x = GRID_SPACING_PX; x < width; x += GRID_SPACING_PX) {
    grid.moveTo(x, 0).lineTo(x, height);
  }
  for (let y = GRID_SPACING_PX; y < height; y += GRID_SPACING_PX) {
    grid.moveTo(0, y).lineTo(width, y);
  }
  grid.stroke({ width: 1, color: COLOR_DEEP_SHADOW });
  layer.addChild(grid);

  const border = new Graphics();
  border.rect(1, 1, width - 2, height - 2).stroke({ width: 2, color: COLOR_COOL_MID });
  layer.addChild(border);

  return layer;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

/**
 * Wisp glow radius: two body radii, matching the tuned
 * `REVIVE.wispLightRadiusPx`. Kept derived so the glow tracks the drawn body.
 */
export const WISP_GLOW_RADIUS_PX = PLAYER_VISUAL_RADIUS_PX * 2;

/** Revive burst ring radius in px: body-sized at full burst, 2x as it fades. */
export function reviveBurstRadiusPx(ratio: number): number {
  return PLAYER_VISUAL_RADIUS_PX * (1 + (1 - clamp01(ratio)));
}

/** Remaining bleedout as the ring sweep, 1 (full) down to 0 (expired). */
export function bleedoutRingRatio(remainingMs: number, totalMs: number): number {
  if (!Number.isFinite(totalMs) || totalMs <= 0) {
    return 0;
  }
  return clamp01(remainingMs / totalMs);
}

/** The revive burst starts at 0.6 alpha and fades to nothing. */
export function reviveBurstAlpha(ratio: number): number {
  return 0.6 * clamp01(ratio);
}

/**
 * Wisp body styling. Art-on tints the survivor sprite cool; art-off keeps the
 * shape's seat color and lets the alpha alone mark the wisp.
 */
export function wispBodyStyle(artOn: boolean): { alpha: number; tint: string } {
  return { alpha: 0.55, tint: artOn ? COLOR_COLD_HIGHLIGHT : '#ffffff' };
}

export interface PlayerReviveState {
  readonly downed: boolean;
  /** Remaining bleedout 0..1. */
  readonly bleedoutRatio: number;
  /** Channel progress 0..1 for this avatar's revive target. */
  readonly reviveRatio: number;
  /** Revive burst 1..0, or null when no burst is running. */
  readonly burstRatio: number | null;
  readonly reducedMotion: boolean;
}

/** One avatar: body, aim line, and a 12 px name tag. */
export class PlayerVisual {
  readonly container = new Container();
  readonly colorHex: string;

  private readonly body = new Container();
  private readonly shapeBody = new Graphics();
  private readonly shadow = new Graphics();
  private readonly wispGlow = new Graphics();
  private readonly bleedoutRing = new Graphics();
  private readonly reviveBar = new Graphics();
  private readonly burstRing = new Graphics();
  private readonly label: Text;
  private readonly aimLine = new Graphics();
  private sprite: Sprite | null = null;
  private name: string;

  constructor(name: string, color: string, loader: AssetLoader | null = null) {
    this.name = name;
    this.colorHex = color;

    this.aimLine
      .moveTo(PLAYER_VISUAL_RADIUS_PX + 2, 0)
      .lineTo(PLAYER_VISUAL_RADIUS_PX + 2 + AIM_LINE_LENGTH_PX, 0)
      .stroke({ width: 2, color: COLOR_FIRE_CORE });

    this.shadow
      .ellipse(0, PLAYER_VISUAL_RADIUS_PX - 1, PLAYER_VISUAL_RADIUS_PX + 2, 2.5)
      .fill({ color: COLOR_NIGHT, alpha: 0.45 });

    // Revive overlays are Graphics, so `?art=off` and art-on share one path.
    this.wispGlow
      .circle(0, 0, WISP_GLOW_RADIUS_PX)
      .fill({ color: COLOR_COLD_HIGHLIGHT, alpha: 0.12 });
    this.wispGlow.visible = false;
    this.bleedoutRing.visible = false;
    this.reviveBar.visible = false;
    this.burstRing.visible = false;

    const texture = createPlayerTexture(loader, color);
    this.applyBody(color, texture);

    this.label = new Text({
      text: name,
      style: {
        fontFamily: 'Kenpixel',
        fontSize: 12,
        fill: COLOR_TEXT,
        align: 'center',
      },
    });
    this.label.anchor.set(0.5, 1);
    this.label.position.set(0, -PLAYER_VISUAL_RADIUS_PX - 4);

    // Aim line and name tag stay outside the body so they never bob or lean.
    this.container.addChild(
      this.shadow,
      this.wispGlow,
      this.bleedoutRing,
      this.aimLine,
      this.body,
      this.reviveBar,
      this.label,
      this.burstRing,
    );
  }

  /**
   * Players are created on welcome, which can arrive before `Game.start` has
   * finished loading art. Re-apply the texture once the loader is available so
   * the first roster members do not stay as plain circles.
   */
  upgradeArt(loader: AssetLoader | null): void {
    if (this.sprite !== null || loader === null) {
      return;
    }
    const texture = createPlayerTexture(loader, this.colorHex);
    if (texture !== null) {
      this.applyBody(this.colorHex, texture);
    }
  }

  private applyBody(color: string, texture: Texture | null): void {
    this.sprite = null;
    for (const child of this.body.removeChildren()) {
      child.destroy();
    }

    if (texture === null) {
      this.shapeBody
        .circle(0, 0, PLAYER_VISUAL_RADIUS_PX)
        .fill(color)
        .stroke({ width: 1, color: COLOR_PLAYER_OUTLINE });
      this.body.addChild(this.shapeBody);
      return;
    }

    const groundRing = new Graphics();
    groundRing
      .ellipse(0, PLAYER_VISUAL_RADIUS_PX - 1, PLAYER_VISUAL_RADIUS_PX + 2, 3)
      .stroke({ width: 1.5, color, alpha: 0.9 });
    const outline = new Graphics();
    outline
      .circle(0, 0, PLAYER_VISUAL_RADIUS_PX + 2)
      .stroke({ width: 1.5, color: COLOR_PLAYER_OUTLINE });
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.roundPixels = true;
    sprite.scale.set((PLAYER_VISUAL_RADIUS_PX * 2) / texture.width);
    this.sprite = sprite;
    this.body.addChild(groundRing, outline, sprite);
  }

  setName(name: string): void {
    if (name === this.name) {
      return;
    }
    this.name = name;
    this.label.text = name;
  }

  setPosition(x: number, y: number): void {
    this.container.position.set(x, y);
  }

  setAim(aim: number): void {
    this.aimLine.rotation = aim;
  }

  /**
   * Applies the pure motion pose: bob and lean move only the body, while the aim
   * line and name tag stay fixed. Frame 1 shifts half a pixel for the step.
   */
  setMotion(pose: MotionPose): void {
    this.body.y = pose.bobPx;
    this.body.rotation = pose.leanRad;
    this.body.scale.x = 1;
    this.body.x = pose.stepFrame === 1 ? 0.5 : 0;
  }

  /**
   * Wisp tint/glow, bleedout ring, channel bar, and revive burst. Everything is
   * Graphics on this container, so art-on and `?art=off` render identically and
   * reduced motion only removes the glow pulse.
   */
  setReviveState(state: PlayerReviveState): void {
    const style = wispBodyStyle(this.sprite !== null);
    this.body.alpha = state.downed ? style.alpha : 1;
    this.body.tint = state.downed ? style.tint : '#ffffff';

    this.wispGlow.visible = state.downed;
    if (state.downed) {
      const pulse = state.reducedMotion ? 1 : 1 + 0.1 * Math.sin(performance.now() / 220);
      this.wispGlow.scale.set(pulse);
    }

    const bleedout = clamp01(state.bleedoutRatio);
    this.bleedoutRing.clear();
    this.bleedoutRing.visible = state.downed && bleedout > 0;
    if (this.bleedoutRing.visible) {
      const radius = PLAYER_VISUAL_RADIUS_PX + 6;
      this.bleedoutRing
        .moveTo(0, -radius)
        .arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + bleedout * Math.PI * 2)
        .stroke({ width: 3, color: COLOR_COLD_HIGHLIGHT });
    }

    const channel = clamp01(state.reviveRatio);
    this.reviveBar.clear();
    this.reviveBar.visible = channel > 0;
    if (channel > 0) {
      const barY = -PLAYER_VISUAL_RADIUS_PX - 26;
      this.reviveBar.rect(-10, barY, 20, 3).fill({ color: COLOR_NIGHT, alpha: 0.85 });
      this.reviveBar.rect(-10, barY, 20 * channel, 3).fill(COLOR_FIRE_MID);
    }

    this.burstRing.clear();
    this.burstRing.visible = state.burstRatio !== null;
    if (state.burstRatio !== null) {
      const burst = clamp01(state.burstRatio);
      this.burstRing
        .circle(0, 0, reviveBurstRadiusPx(burst))
        .stroke({ width: 2, color: COLOR_COLD_HIGHLIGHT, alpha: reviveBurstAlpha(burst) });
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/** The dawn-flare ring lives as long as the revive burst. */
export const FLARE_BURST_MS = 450;

/** Tier 0 is the smallest ring; each tier widens it by 35%. */
export function flareBurstRadiusPx(tier: number, ratio: number, reducedMotion: boolean): number {
  const strength = 1 + Math.max(0, Math.min(2, Math.floor(tier))) * 0.35;
  if (reducedMotion) {
    return STOKE.rangePx * strength;
  }
  const progress = 1 - clamp01(ratio);
  return STOKE.rangePx * strength * (0.35 + 0.65 * progress);
}

/** Each tier adds 2 px of stroke; tier 0 stays a thin 2 px ring. */
export function flareBurstWidthPx(tier: number): number {
  return 2 + Math.max(0, Math.min(2, Math.floor(tier))) * 2;
}

export function flareBurstAlpha(ratio: number): number {
  return 0.8 * clamp01(ratio);
}

/**
 * One expanding dawn-flare ring. Graphics only, so art-on and `?art=off` share
 * this path. Reduced motion keeps the radius fixed: a static flash, no growth.
 */
export class FlareBurstVisual {
  readonly container = new Container();
  private readonly ring = new Graphics();

  constructor() {
    this.container.addChild(this.ring);
  }

  setProgress(ratio: number, tier: number, reducedMotion: boolean): void {
    this.ring.clear();
    this.ring.circle(0, 0, flareBurstRadiusPx(tier, ratio, reducedMotion)).stroke({
      width: flareBurstWidthPx(tier),
      color: COLOR_FIRE_CORE,
      alpha: flareBurstAlpha(ratio),
    });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/**
 * Fire-anchored charge gauge: a 40 px ring with a warm arc sweeping clockwise
 * from the top. It is Graphics, so it renders identically without art assets.
 */
export class StokeArcVisual {
  readonly container = new Container();
  private readonly ring = new Graphics();
  private readonly arc = new Graphics();
  private lastPercent = -1;
  /** Redraw counters for the node-side no-per-frame-allocation assertion. */
  guideDraws = 0;
  arcRedraws = 0;

  constructor() {
    this.ring.circle(0, 0, STOKE.rangePx).stroke({ width: 2, color: COLOR_FIRE_DEEP, alpha: 0.45 });
    this.container.addChild(this.ring, this.arc);
    this.guideDraws = 1;
    this.reset();
  }

  setProgress(progress: number, visible: boolean): void {
    this.container.visible = visible;
    if (!visible) {
      if (this.lastPercent !== -1) {
        this.arc.clear();
        this.arcRedraws += 1;
        this.lastPercent = -1;
      }
      return;
    }
    const percent = Math.round(clamp01(progress) * 100);
    if (percent === this.lastPercent) {
      return;
    }
    this.lastPercent = percent;
    this.arc.clear();
    this.arcRedraws += 1;
    if (percent > 0) {
      const ratio = percent / 100;
      this.arc
        .arc(0, 0, STOKE.rangePx, -Math.PI / 2, -Math.PI / 2 + ratio * Math.PI * 2)
        .stroke({ width: 4, color: COLOR_FIRE_MID });
    }
  }

  reset(): void {
    this.setProgress(0, false);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
