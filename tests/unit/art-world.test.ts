import { CAMPSITE } from '@emberfall/content';
import { describe, expect, it } from 'vitest';

import { FIRE_STATE_LAYERS, fireStateFor, type FireState } from '../../client/src/render/fire.ts';
import {
  groundTileAt,
  groundTileId,
  layoutObstacleProps,
  sortPropPlacements,
  type GroundTile,
  type PropPlacement,
} from '../../client/src/render/world.ts';

const SEED = 20261203;

function placement(id: string, x: number, y: number, z: number, obstacleIndex = 0): PropPlacement {
  return { id, x, y, width: 16, height: 16, z, obstacleIndex };
}

function intersectsObstacle(prop: PropPlacement, index: number): boolean {
  const obstacle = CAMPSITE.obstacles[index];
  if (obstacle === undefined) {
    return false;
  }
  return (
    prop.x < obstacle.x + obstacle.width &&
    prop.x + prop.width > obstacle.x &&
    prop.y < obstacle.y + obstacle.height &&
    prop.y + prop.height > obstacle.y
  );
}

describe('fireStateFor (FR-4)', () => {
  const cases: ReadonlyArray<[number, number, FireState]> = [
    [0, 100, 'out'],
    [1, 100, 'dying'],
    [24, 100, 'dying'],
    [25, 100, 'low'],
    [59, 100, 'low'],
    [60, 100, 'healthy'],
    [100, 100, 'healthy'],
  ];

  it.each(cases)('maps %d/%d HP to %s', (hp, maxHp, expected) => {
    expect(fireStateFor(hp, maxHp)).toBe(expected);
  });

  it('treats non-finite or malformed HP as out', () => {
    expect(fireStateFor(Number.NaN, 100)).toBe('out');
    expect(fireStateFor(50, Number.NaN)).toBe('out');
    expect(fireStateFor(Number.POSITIVE_INFINITY, 100)).toBe('out');
    expect(fireStateFor(50, Number.POSITIVE_INFINITY)).toBe('out');
    expect(fireStateFor(50, 0)).toBe('out');
    expect(fireStateFor(50, -1)).toBe('out');
    expect(fireStateFor(-5, 100)).toBe('out');
  });

  it('clamps a healed fire above its maximum to healthy', () => {
    expect(fireStateFor(140, 100)).toBe('healthy');
  });
});

describe('fire state layer plan (FR-4)', () => {
  it('uses fewer flame layers at low and dying than healthy', () => {
    const healthy = FIRE_STATE_LAYERS.healthy;
    const low = FIRE_STATE_LAYERS.low;
    const dying = FIRE_STATE_LAYERS.dying;

    expect(healthy.flameCount).toBe(4);
    expect(healthy.fireCount).toBeGreaterThanOrEqual(1);
    expect(healthy.fireCount).toBeLessThanOrEqual(2);
    expect(low.flameCount).toBeLessThan(healthy.flameCount);
    expect(dying.flameCount).toBeLessThan(low.flameCount);
    expect(dying.sparkCount).toBeGreaterThan(0);
  });

  it('draws no flame sprites when the fire is out', () => {
    expect(FIRE_STATE_LAYERS.out.flameCount).toBe(0);
    expect(FIRE_STATE_LAYERS.out.fireCount).toBe(0);
    expect(FIRE_STATE_LAYERS.out.sparkCount).toBe(0);
  });

  it('adds smoke as the fire weakens', () => {
    expect(FIRE_STATE_LAYERS.low.smokeCount).toBeGreaterThanOrEqual(
      FIRE_STATE_LAYERS.healthy.smokeCount,
    );
    expect(FIRE_STATE_LAYERS.dying.smokeCount).toBeGreaterThanOrEqual(
      FIRE_STATE_LAYERS.low.smokeCount,
    );
  });
});

describe('groundTileAt (FR-5)', () => {
  it('is stable for the same inputs', () => {
    const first = groundTileAt(12, 9, CAMPSITE, SEED);
    const second = groundTileAt(12, 9, CAMPSITE, SEED);

    expect(first).toBe(second);
  });

  it('puts ash on the fire cell, path strips through it, and dirt around it', () => {
    const fireColumn = Math.floor(CAMPSITE.fire.x / 16);
    const fireRow = Math.floor(CAMPSITE.fire.y / 16);

    expect(groundTileAt(fireColumn, fireRow, CAMPSITE, SEED)).toBe('ash');
    expect(groundTileAt(0, fireRow, CAMPSITE, SEED)).toBe('path');
    expect(groundTileAt(fireColumn, 0, CAMPSITE, SEED)).toBe('path');
    expect(groundTileAt(fireColumn + 1, fireRow - 1, CAMPSITE, SEED)).toBe('dirt');
  });

  it('returns grass at a far corner for the pinned seed', () => {
    expect(groundTileAt(0, 0, CAMPSITE, SEED)).toBe('grass');
    expect(groundTileAt(CAMPSITE.width / 16 - 1, 0, CAMPSITE, SEED)).toBe('grass');
  });

  it('selects only the declared tile kinds', () => {
    const kinds = new Set<GroundTile>();
    for (let row = 0; row < CAMPSITE.height / 16; row += 1) {
      for (let column = 0; column < CAMPSITE.width / 16; column += 1) {
        kinds.add(groundTileAt(column, row, CAMPSITE, SEED));
      }
    }
    expect([...kinds].sort()).toEqual(['ash', 'dirt', 'grass', 'path']);
  });

  it('maps every tile kind to a manifest id', () => {
    expect(groundTileId('grass', 3, 4, SEED)).toMatch(/^town\.grass\.[012]$/);
    expect(groundTileId('dirt', 3, 4, SEED)).toMatch(/^town\.dirt\.(39|40)$/);
    expect(groundTileId('path', 3, 4, SEED)).toMatch(/^town\.path\.(48|49)$/);
    expect(groundTileId('ash', 3, 4, SEED)).toMatch(/^dungeon\.floor\.(24|25)$/);
  });
});

describe('layoutObstacleProps (FR-5)', () => {
  it('places at least one prop against every obstacle', () => {
    const props = layoutObstacleProps(CAMPSITE);

    for (let index = 0; index < CAMPSITE.obstacles.length; index += 1) {
      expect(props.some((prop) => prop.obstacleIndex === index)).toBe(true);
    }
  });

  it('keeps every placement inside the arena and touching its source obstacle', () => {
    const props = layoutObstacleProps(CAMPSITE);

    for (const prop of props) {
      expect(prop.x).toBeGreaterThanOrEqual(0);
      expect(prop.y).toBeGreaterThanOrEqual(0);
      expect(prop.x + prop.width).toBeLessThanOrEqual(CAMPSITE.width);
      expect(prop.y + prop.height).toBeLessThanOrEqual(CAMPSITE.height);
      expect(prop.z).toBe(prop.y + prop.height);
      expect(intersectsObstacle(prop, prop.obstacleIndex)).toBe(true);
      expect(prop.id).toMatch(/^(town\.tree\.(3|15)|town\.bush\.5|dungeon\.(crate\.51|wall\.2))$/);
    }
  });

  it('uses dungeon wall pieces at the two central low walls', () => {
    const props = layoutObstacleProps(CAMPSITE);
    const centralWalls = props.filter((prop) => prop.id === 'dungeon.wall.2');

    expect(centralWalls).toHaveLength(4);
    expect(centralWalls.every((prop) => prop.obstacleIndex >= 4)).toBe(true);
  });

  it('places trees and bushes along obstacle edges', () => {
    const props = layoutObstacleProps(CAMPSITE);
    const edgeKinds = new Set(
      props
        .filter((prop) => prop.id.startsWith('town.tree.') || prop.id === 'town.bush.5')
        .map((prop) => prop.id),
    );

    expect(edgeKinds.has('town.tree.3')).toBe(true);
    expect(edgeKinds.has('town.bush.5')).toBe(true);
  });

  it('is deterministic', () => {
    expect(layoutObstacleProps(CAMPSITE)).toEqual(layoutObstacleProps(CAMPSITE));
  });
});

describe('prop depth sorting (FR-5)', () => {
  it('orders by feet y', () => {
    const sorted = sortPropPlacements([
      placement('a', 0, 40, 56),
      placement('b', 0, 10, 26),
      placement('c', 0, 30, 46),
    ]);

    expect(sorted.map((prop) => prop.id)).toEqual(['b', 'c', 'a']);
  });

  it('keeps insertion order for equal feet y', () => {
    const sorted = sortPropPlacements([
      placement('first', 0, 20, 36),
      placement('second', 0, 20, 36),
      placement('third', 0, 5, 21),
    ]);

    expect(sorted.map((prop) => prop.id)).toEqual(['third', 'first', 'second']);
  });

  it('never mutates the input array', () => {
    const props = [placement('a', 0, 20, 36), placement('b', 0, 5, 21)];
    sortPropPlacements(props);

    expect(props.map((prop) => prop.id)).toEqual(['a', 'b']);
  });
});
