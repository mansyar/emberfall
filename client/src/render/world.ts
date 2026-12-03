/**
 * The campsite world: deterministic ground, a readable arena edge, and props
 * aligned to the existing obstacle rectangles (FR-5, GDD §18).
 *
 * Everything here is visual-only. The obstacle rectangles and their collision
 * data are read, never written, so the dressing can never change gameplay.
 */
import type { Arena } from '@emberfall/content';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';

import { COLOR_COOL_MID, COLOR_NIGHT } from '../game/constants';
import type { AssetLoader } from './assets';

/** Ground cells are one 16 px tile, matching the Tiny Town art (GDD §18). */
export const GROUND_TILE_PX = 16;

export type GroundTile = 'grass' | 'dirt' | 'path' | 'ash';

/** One prop on the ground; `z` is the sprite's feet for depth sorting. */
export interface PropPlacement {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly z: number;
  /** Index into `arena.obstacles`; the placement always touches this rectangle. */
  readonly obstacleIndex: number;
}

const ASH_RADIUS_PX = 24;
const DIRT_RADIUS_PX = 48;
const GROUND_TILES: readonly GroundTile[] = ['grass', 'dirt', 'path', 'ash'];

/** One fixed seed for the campsite dressing; the world never reshuffles. */
const WORLD_SEED = 0x51a7;

/** Every ground kind can degrade to another tile when its own art is missing. */
const TILE_FALLBACKS: Readonly<Record<GroundTile, readonly string[]>> = {
  grass: ['town.grass.0', 'town.grass.1', 'town.grass.2', 'town.dirt.39'],
  dirt: ['town.dirt.39', 'town.dirt.40', 'dungeon.floor.24'],
  path: ['town.path.48', 'town.path.49', 'town.dirt.39'],
  ash: ['dungeon.floor.24', 'dungeon.floor.25', 'town.dirt.40'],
};

/**
 * A deterministic 2D hash. The same seed, column, and row always pick the same
 * tile, so a rejoin or a resize never reshuffles the campsite.
 */
function tileHash(seed: number, column: number, row: number): number {
  let hash = (seed ^ 0x9e3779b9) >>> 0;
  hash = Math.imul(hash ^ (column + 0x7f4a7c15), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (row + 0x165667b1), 0xc2b2ae35) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0x27d4eb2d) >>> 0;
  hash ^= hash >>> 15;
  return hash >>> 0;
}

/**
 * The ground tile for one cell. Ash hugs the fire, a one-cell path crosses the
 * arena through it, a dirt clearing rings the fire, and grass fills the rest
 * with a sparse deterministic dirt patch.
 */
export function groundTileAt(column: number, row: number, arena: Arena, seed: number): GroundTile {
  const fireColumn = Math.floor(arena.fire.x / GROUND_TILE_PX);
  const fireRow = Math.floor(arena.fire.y / GROUND_TILE_PX);
  const centerX = column * GROUND_TILE_PX + GROUND_TILE_PX / 2;
  const centerY = row * GROUND_TILE_PX + GROUND_TILE_PX / 2;
  const dx = centerX - arena.fire.x;
  const dy = centerY - arena.fire.y;
  const distanceSq = dx * dx + dy * dy;

  if (distanceSq <= ASH_RADIUS_PX * ASH_RADIUS_PX) {
    return 'ash';
  }
  if (row === fireRow || column === fireColumn) {
    return 'path';
  }
  if (distanceSq <= DIRT_RADIUS_PX * DIRT_RADIUS_PX) {
    return 'dirt';
  }
  return (tileHash(seed, column, row) & 0xf) === 0 ? 'dirt' : 'grass';
}

/** The manifest id for one tile, including a deterministic grass variant. */
export function groundTileId(tile: GroundTile, column: number, row: number, seed: number): string {
  const hash = tileHash(seed, column, row);
  switch (tile) {
    case 'ash':
      return (hash & 1) === 0 ? 'dungeon.floor.24' : 'dungeon.floor.25';
    case 'path':
      return ((hash >>> 1) & 1) === 0 ? 'town.path.48' : 'town.path.49';
    case 'dirt':
      return ((hash >>> 2) & 1) === 0 ? 'town.dirt.39' : 'town.dirt.40';
    default: {
      const variant = (hash >>> 3) & 7;
      if (variant === 0) {
        return 'town.grass.2';
      }
      return variant === 1 ? 'town.grass.1' : 'town.grass.0';
    }
  }
}

/** Resolve a loaded texture to something a 2D canvas can draw. */
function drawableFor(texture: unknown): CanvasImageSource | null {
  if (texture === null || typeof texture !== 'object') {
    return null;
  }
  const source = (texture as { source?: { resource?: unknown } }).source?.resource;
  if (
    source instanceof HTMLImageElement ||
    source instanceof HTMLCanvasElement ||
    source instanceof ImageBitmap
  ) {
    return source;
  }
  return null;
}

function firstDrawable(loader: AssetLoader, ids: readonly string[]): CanvasImageSource | null {
  for (const id of ids) {
    const image = drawableFor(loader.get(id));
    if (image !== null) {
      return image;
    }
  }
  return null;
}

/**
 * Draw the whole ground once into an offscreen 1280×720 canvas, then add that
 * texture as one sprite. This keeps the scene at two draw calls instead of
 * thousands of per-cell sprites.
 */
export function createWorldLayer(arena: Arena, loader: AssetLoader | null): Container | null {
  if (loader === null || typeof document === 'undefined') {
    return null;
  }

  const kindImages = new Map<GroundTile, CanvasImageSource>();
  for (const tile of GROUND_TILES) {
    const image = firstDrawable(loader, TILE_FALLBACKS[tile]);
    if (image !== null) {
      kindImages.set(tile, image);
    }
  }
  if (kindImages.size === 0) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = arena.width;
  canvas.height = arena.height;
  const context = canvas.getContext('2d');
  if (context === null) {
    return null;
  }

  const idImages = new Map<string, CanvasImageSource | null>();
  const imageFor = (tile: GroundTile, id: string): CanvasImageSource | null => {
    if (!idImages.has(id)) {
      idImages.set(id, drawableFor(loader.get(id)));
    }
    return idImages.get(id) ?? kindImages.get(tile) ?? null;
  };

  context.imageSmoothingEnabled = false;
  context.fillStyle = COLOR_NIGHT;
  context.fillRect(0, 0, arena.width, arena.height);

  const columns = Math.ceil(arena.width / GROUND_TILE_PX);
  const rows = Math.ceil(arena.height / GROUND_TILE_PX);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const tile = groundTileAt(column, row, arena, WORLD_SEED);
      const image = imageFor(tile, groundTileId(tile, column, row, WORLD_SEED));
      if (image !== null) {
        context.drawImage(
          image,
          column * GROUND_TILE_PX,
          row * GROUND_TILE_PX,
          GROUND_TILE_PX,
          GROUND_TILE_PX,
        );
      }
    }
  }

  const layer = new Container();
  layer.addChild(new Sprite(Texture.from(canvas)));

  const edge = createEdgeSprite(arena, loader);
  if (edge !== null) {
    layer.addChild(edge);
  }

  const night = new Graphics();
  night.rect(0, 0, arena.width, arena.height).fill({ color: COLOR_NIGHT, alpha: 0.4 });
  layer.addChild(night);

  const border = new Graphics();
  border.rect(1, 1, arena.width - 2, arena.height - 2).stroke({ width: 2, color: COLOR_COOL_MID });
  layer.addChild(border);

  return layer;
}

/** A single transparent canvas with wall or fence pieces along the four edges. */
function createEdgeSprite(arena: Arena, loader: AssetLoader): Sprite | null {
  const horizontal = firstDrawable(loader, ['dungeon.wall.2', 'town.fence.h']);
  const vertical = firstDrawable(loader, ['town.fence.v', 'town.fence.h', 'dungeon.wall.2']);
  if (horizontal === null && vertical === null) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = arena.width;
  canvas.height = arena.height;
  const context = canvas.getContext('2d');
  if (context === null) {
    return null;
  }
  context.imageSmoothingEnabled = false;

  const bottom = arena.height - GROUND_TILE_PX;
  const right = arena.width - GROUND_TILE_PX;
  for (let x = 0; x < arena.width; x += GROUND_TILE_PX) {
    if (horizontal !== null) {
      context.drawImage(horizontal, x, 0, GROUND_TILE_PX, GROUND_TILE_PX);
      context.drawImage(horizontal, x, bottom, GROUND_TILE_PX, GROUND_TILE_PX);
    }
  }
  for (let y = GROUND_TILE_PX; y < bottom; y += GROUND_TILE_PX) {
    if (vertical !== null) {
      context.drawImage(vertical, 0, y, GROUND_TILE_PX, GROUND_TILE_PX);
      context.drawImage(vertical, right, y, GROUND_TILE_PX, GROUND_TILE_PX);
    }
  }

  return new Sprite(Texture.from(canvas));
}

/**
 * Place trees, rocks, bushes, walls, and dungeon clutter against the six
 * obstacle rectangles. Every placement stays inside its source rectangle so the
 * dressing never implies a collision area the server does not have.
 */
export function layoutObstacleProps(arena: Arena): PropPlacement[] {
  const props: PropPlacement[] = [];

  arena.obstacles.forEach((obstacle, index) => {
    const centralLowWall = obstacle.width <= 160;
    const endId = centralLowWall
      ? 'dungeon.wall.2'
      : index % 2 === 0
        ? 'town.tree.3'
        : 'town.tree.15';
    const midY = clampInside(
      obstacle.y + Math.round((obstacle.height - GROUND_TILE_PX) / 2),
      obstacle.y,
      obstacle.y + obstacle.height - GROUND_TILE_PX,
    );

    addProp(props, endId, obstacle.x + 2, midY, index);
    addProp(props, endId, obstacle.x + obstacle.width - GROUND_TILE_PX - 2, midY, index);

    const edgeIdA = (index + 0) % 2 === 0 ? 'town.bush.5' : 'town.tree.3';
    const edgeIdB = (index + 1) % 2 === 0 ? 'town.bush.5' : 'town.tree.15';
    addProp(
      props,
      edgeIdA,
      obstacle.x + Math.max(2, Math.round(obstacle.width * 0.3)),
      obstacle.y,
      index,
    );
    addProp(
      props,
      edgeIdB,
      obstacle.x + Math.min(obstacle.width - GROUND_TILE_PX - 2, Math.round(obstacle.width * 0.7)),
      obstacle.y + obstacle.height - GROUND_TILE_PX,
      index,
    );

    if (obstacle.width >= 160) {
      addProp(
        props,
        'dungeon.crate.51',
        obstacle.x + Math.round((obstacle.width - GROUND_TILE_PX) / 2),
        obstacle.y + Math.round((obstacle.height - GROUND_TILE_PX) / 2),
        index,
      );
    }
  });

  return props;
}

function addProp(
  props: PropPlacement[],
  id: string,
  x: number,
  y: number,
  obstacleIndex: number,
): void {
  props.push({
    id,
    x,
    y,
    width: GROUND_TILE_PX,
    height: GROUND_TILE_PX,
    z: y + GROUND_TILE_PX,
    obstacleIndex,
  });
}

function clampInside(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

/** Stable feet-first sort; equal feet keep the order the layout produced. */
export function sortPropPlacements(placements: readonly PropPlacement[]): PropPlacement[] {
  return [...placements].sort((a, b) => a.z - b.z);
}

function insideArena(prop: PropPlacement, arena: Arena): boolean {
  return (
    prop.x >= 0 &&
    prop.y >= 0 &&
    prop.x + prop.width <= arena.width &&
    prop.y + prop.height <= arena.height
  );
}

/**
 * The prop layer sorts itself by feet y so props sort against each other; actors
 * draw above the arena layer. Missing textures are skipped; the shape obstacle
 * layer is the caller's fallback when nothing loads.
 */
export function createPropsLayer(arena: Arena, loader: AssetLoader): Container {
  const layer = new Container();
  layer.sortableChildren = true;

  for (const prop of sortPropPlacements(layoutObstacleProps(arena))) {
    if (!insideArena(prop, arena)) {
      continue;
    }
    const texture = loader.get(prop.id);
    if (texture === null) {
      continue;
    }
    const sprite = new Sprite(texture as Texture);
    sprite.position.set(prop.x, prop.y);
    sprite.zIndex = prop.z;
    sprite.roundPixels = true;
    sprite.tint = '#c9c4de';
    sprite.alpha = 0.96;
    layer.addChild(sprite);
  }

  return layer;
}
