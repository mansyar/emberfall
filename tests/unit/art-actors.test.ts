import { BRUTE, CINDER, SHADE, SPITTER, SWARMLING } from '@emberfall/content';
import { describe, expect, it } from 'vitest';

import {
  enemySpriteIdForKind,
  playerColorRgb,
  resolveTell,
  spriteScaleForRadius,
} from '../../client/src/render/actors.ts';
import {
  keyConnectedBackgroundPixels,
  recolorSurvivorPixels,
  type RgbColor,
} from '../../client/src/render/assets.ts';
import { EnemyVisual } from '../../client/src/render/combat.ts';
import { PLAYER_COLORS } from '../../client/src/game/constants.ts';

type Rgba = readonly [number, number, number, number];

function fillPixels(width: number, height: number, rgba: Rgba): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = rgba[0];
    data[index + 1] = rgba[1];
    data[index + 2] = rgba[2];
    data[index + 3] = rgba[3];
  }
  return data;
}

function setPixel(data: Uint8ClampedArray, width: number, x: number, y: number, rgba: Rgba): void {
  const offset = (y * width + x) * 4;
  data[offset] = rgba[0];
  data[offset + 1] = rgba[1];
  data[offset + 2] = rgba[2];
  data[offset + 3] = rgba[3];
}

function alphaAt(data: Uint8ClampedArray, width: number, x: number, y: number): number {
  return data[(y * width + x) * 4 + 3] ?? -1;
}

const BLACK: Rgba = [0, 0, 0, 255];
const BROWN: Rgba = [63, 38, 49, 255];
const WHITE: Rgba = [255, 255, 255, 255];
const RED: Rgba = [200, 20, 20, 255];

describe('keyConnectedBackgroundPixels (FR-3)', () => {
  it('clears a black and brown field connected to the border', () => {
    const width = 5;
    const height = 5;
    const data = fillPixels(width, height, BLACK);
    setPixel(data, width, 2, 2, BROWN);

    expect(keyConnectedBackgroundPixels(data, width, height)).toBe(true);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        expect(alphaAt(data, width, x, y)).toBe(0);
      }
    }
  });

  it('keeps an enclosed dark pixel that the flood fill cannot reach', () => {
    const width = 7;
    const height = 7;
    const data = fillPixels(width, height, BLACK);
    for (let y = 2; y <= 4; y += 1) {
      for (let x = 2; x <= 4; x += 1) {
        setPixel(data, width, x, y, RED);
      }
    }
    setPixel(data, width, 3, 3, BROWN);

    expect(keyConnectedBackgroundPixels(data, width, height)).toBe(true);

    expect(alphaAt(data, width, 3, 3)).toBe(255);
    expect(alphaAt(data, width, 2, 2)).toBe(255);
    expect(alphaAt(data, width, 0, 0)).toBe(0);
  });

  it('reports false and changes nothing when no pixel matches', () => {
    const width = 4;
    const height = 4;
    const data = fillPixels(width, height, WHITE);

    expect(keyConnectedBackgroundPixels(data, width, height)).toBe(false);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        expect(alphaAt(data, width, x, y)).toBe(255);
      }
    }
  });
});

describe('recolorSurvivorPixels (FR-2)', () => {
  it('swaps the tunic and highlight and leaves other pixels alone', () => {
    const data = new Uint8ClampedArray([
      37,
      149,
      106,
      255, // tunic
      67,
      225,
      179,
      255, // highlight
      10,
      20,
      30,
      255, // untouched
      37,
      149,
      106,
      255, // second tunic pixel
    ]);
    const color: RgbColor = { r: 0x3d, g: 0xd6, b: 0xc4 };

    recolorSurvivorPixels(data, color);

    expect([data[0], data[1], data[2], data[3]]).toEqual([0x3d, 0xd6, 0xc4, 255]);
    // #3dd6c4 lightened 50% toward white.
    expect([data[4], data[5], data[6], data[7]]).toEqual([158, 235, 226, 255]);
    expect([data[8], data[9], data[10], data[11]]).toEqual([10, 20, 30, 255]);
    expect([data[12], data[13], data[14], data[15]]).toEqual([0x3d, 0xd6, 0xc4, 255]);
  });

  it('does not touch pixels whose color is not the tunic or highlight', () => {
    const data = new Uint8ClampedArray([255, 255, 255, 255]);
    recolorSurvivorPixels(data, { r: 0, g: 0, b: 0 });

    expect([data[0], data[1], data[2], data[3]]).toEqual([255, 255, 255, 255]);
  });
});

describe('enemySpriteIdForKind (FR-3)', () => {
  it('maps all five enemy kinds', () => {
    expect(enemySpriteIdForKind(SHADE.kind)).toBe('enemy.shade');
    expect(enemySpriteIdForKind(SWARMLING.kind)).toBe('enemy.swarmling');
    expect(enemySpriteIdForKind(CINDER.kind)).toBe('enemy.cinder');
    expect(enemySpriteIdForKind(SPITTER.kind)).toBe('enemy.spitter');
    expect(enemySpriteIdForKind(BRUTE.kind)).toBe('enemy.brute');
  });

  it('returns null for an unknown kind', () => {
    expect(enemySpriteIdForKind(0)).toBeNull();
    expect(enemySpriteIdForKind(99)).toBeNull();
  });
});

describe('spriteScaleForRadius (FR-3)', () => {
  it('fits the 16 px art to the Shade and Brute radii', () => {
    expect(spriteScaleForRadius(SHADE.radius)).toBeCloseTo(1.25);
    expect(spriteScaleForRadius(BRUTE.radius)).toBeCloseTo(1.75);
  });

  it('clamps to 0.5–2.25', () => {
    expect(spriteScaleForRadius(1)).toBe(0.5);
    expect(spriteScaleForRadius(0)).toBe(0.5);
    expect(spriteScaleForRadius(100)).toBe(2.25);
    expect(spriteScaleForRadius(Number.NaN)).toBe(0.5);
  });
});

describe('playerColorRgb (FR-2)', () => {
  it('parses the four palette colors', () => {
    expect(playerColorRgb(PLAYER_COLORS[0])).toEqual({ r: 61, g: 214, b: 196 });
    expect(playerColorRgb(PLAYER_COLORS[1])).toEqual({ r: 242, g: 109, b: 133 });
    expect(playerColorRgb(PLAYER_COLORS[2])).toEqual({ r: 169, g: 139, b: 255 });
    expect(playerColorRgb(PLAYER_COLORS[3])).toEqual({ r: 184, g: 227, b: 110 });
  });

  it('accepts a color without the leading hash', () => {
    expect(playerColorRgb('3dd6c4')).toEqual({ r: 61, g: 214, b: 196 });
  });
});

describe('EnemyVisual fallback (FR-3)', () => {
  it('builds the shape body when the loader is null', () => {
    const visual = new EnemyVisual(SHADE.kind, SHADE.hp, SHADE.radius);

    expect(visual.kind).toBe(SHADE.kind);
    expect(visual.container.children.length).toBeGreaterThan(0);

    visual.destroy();
  });
});

describe('resolveTell (FR-7)', () => {
  it('orders fuse before contact before aim before none', () => {
    expect(resolveTell({ fuse: true, contact: true, aim: true })).toBe('fuse');
    expect(resolveTell({ fuse: false, contact: true, aim: true })).toBe('contact');
    expect(resolveTell({ fuse: false, contact: false, aim: true })).toBe('aim');
    expect(resolveTell({ fuse: false, contact: false, aim: false })).toBe('none');
  });
});
