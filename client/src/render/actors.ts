/**
 * Actor sprite selection and palette helpers (FR-2, FR-3, FR-7).
 *
 * One Tiny Dungeon survivor is recolored into the four player palettes, and the
 * five enemy kinds map to their Tiny Creatures sprites. Everything here is pure
 * except `createPlayerTexture`, which needs a canvas and is only called in the
 * browser. Missing art returns `null` so callers keep their shape fallback.
 */
import { BRUTE, CINDER, SHADE, SPITTER, SWARMLING } from '@emberfall/content';
import { Texture } from 'pixi.js';

import { applyScaleMode, recolorSurvivorPixels, type RgbColor } from './assets';
import type { AssetLoader } from './assets';

/** The survivor asset id in the pinned manifest. */
export const PLAYER_SPRITE_ID = 'actor.survivor';

const ENEMY_SPRITE_IDS: Readonly<Record<number, string>> = {
  [SHADE.kind]: 'enemy.shade',
  [SWARMLING.kind]: 'enemy.swarmling',
  [CINDER.kind]: 'enemy.cinder',
  [SPITTER.kind]: 'enemy.spitter',
  [BRUTE.kind]: 'enemy.brute',
};

/** Manifest sprite id for an enemy kind, or `null` for an unknown kind. */
export function enemySpriteIdForKind(kind: number): string | null {
  return ENEMY_SPRITE_IDS[kind] ?? null;
}

/**
 * Fit the 16 px actor art to an existing collision radius without changing the
 * radius. Clamped so a tiny swarmling still reads and a brute never dominates.
 */
export function spriteScaleForRadius(radiusPx: number): number {
  if (!Number.isFinite(radiusPx) || radiusPx <= 0) {
    return 0.5;
  }
  const scale = (radiusPx * 2) / 16;
  return Math.min(2.25, Math.max(0.5, scale));
}

/** Parse a `#rrggbb` player color into the palette helper's RGB triple. */
export function playerColorRgb(hex: string): RgbColor {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (match === null) {
    return { r: 0, g: 0, b: 0 };
  }
  const value = Number.parseInt(match[1] ?? '000000', 16);
  return {
    r: (value >> 16) & 0xff,
    g: (value >> 8) & 0xff,
    b: value & 0xff,
  };
}

/** Frost/indigo tint for slowed threats: motion reads before color (NFR-4). */
export const SLOW_TINT = 0xa9b8ff;
/** Pale ice color for the dashed ring and diamond marker. */
export const SLOW_MARK_COLOR = 0xbfefff;

/**
 * Pixel-snapped ice diamond vertices around an anchor. The diamond is a shape
 * change, so slowdown still reads without color or art.
 */
export function slowMarkerPolygon(radiusPx: number): number[] {
  const radius = Math.max(2, Math.round(radiusPx));
  return [0, -radius, radius, 0, 0, radius, -radius, 0];
}

/** High-contrast outline ring color: pure white reads against every backdrop. */
export const HIGH_CONTRAST_OUTLINE_COLOR = 0xffffff;
/** High-contrast outline stroke width in pixels. */
export const HIGH_CONTRAST_OUTLINE_WIDTH_PX = 2;
/** Gap between the enemy body radius and the outline ring centerline. */
export const HIGH_CONTRAST_OUTLINE_GAP_PX = 2;

export interface EnemyOutlineSpec {
  readonly radiusPx: number;
  readonly widthPx: number;
  readonly color: number;
}

/**
 * Outline ring for the high-contrast enemy variant. `null` when disabled, so
 * the default rendering path draws nothing extra. Invalid radii heal to 0.
 */
export function enemyOutlineSpec(enabled: boolean, radiusPx: number): EnemyOutlineSpec | null {
  if (enabled !== true) {
    return null;
  }
  const radius = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx : 0;
  return {
    radiusPx: radius + HIGH_CONTRAST_OUTLINE_GAP_PX,
    widthPx: HIGH_CONTRAST_OUTLINE_WIDTH_PX,
    color: HIGH_CONTRAST_OUTLINE_COLOR,
  };
}

/** Readability tell priority: fuse beats contact, which beats aim. */
export type EnemyTell = 'none' | 'fuse' | 'aim' | 'contact';

export function resolveTell(flags: {
  readonly fuse: boolean;
  readonly contact: boolean;
  readonly aim: boolean;
}): EnemyTell {
  if (flags.fuse) {
    return 'fuse';
  }
  if (flags.contact) {
    return 'contact';
  }
  if (flags.aim) {
    return 'aim';
  }
  return 'none';
}

const playerTextureCache = new Map<string, Texture>();

function drawableSource(texture: Texture): CanvasImageSource | null {
  const source = texture.source?.resource;
  if (
    source instanceof HTMLImageElement ||
    source instanceof HTMLCanvasElement ||
    source instanceof ImageBitmap
  ) {
    return source;
  }
  return null;
}

/**
 * Build (and cache) a recolored survivor texture. Returns `null` when the
 * loader or survivor texture is absent, or when the source cannot be read, so
 * the caller falls back to the shape avatar.
 */
export function createPlayerTexture(loader: AssetLoader | null, color: string): Texture | null {
  if (loader === null) {
    return null;
  }
  const cached = playerTextureCache.get(color);
  if (cached !== undefined) {
    return cached;
  }

  const sourceTexture = loader.get(PLAYER_SPRITE_ID);
  if (sourceTexture === null || typeof document === 'undefined') {
    return null;
  }
  const texture = sourceTexture as Texture;
  const source = drawableSource(texture);
  if (source === null) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = texture.width;
  canvas.height = texture.height;
  const context = canvas.getContext('2d');
  if (context === null) {
    return null;
  }
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  recolorSurvivorPixels(image.data, playerColorRgb(color));
  context.putImageData(image, 0, 0);

  const recolored = Texture.from(canvas);
  applyScaleMode(recolored, 'actor');
  playerTextureCache.set(color, recolored);
  return recolored;
}
