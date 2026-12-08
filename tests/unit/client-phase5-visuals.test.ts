/**
 * Phase 5 visuals: deterministic cone/arc geometry, burning propagation, and
 * HUD weapon labels/capacities.
 */
import { CARDS, CHAIN_SPARK, FLAME_WAND, PISTOL } from '@emberfall/content';
import {
  BASE_MAX_HP,
  computeStats,
  type Loadout,
  type SnapshotEnemy,
  type WeaponProfile,
} from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import { MOVE_SPEED_PX_PER_SEC } from '../../client/src/game/constants';
import { BURN_EMIT_INTERVAL_MS, burnGateKey, dueBurnIds } from '../../client/src/game/entity-sync';
import { SnapshotTimeline, type InterpolatedEnemy } from '../../client/src/game/interpolation';
import { chainArcSegments, coneBurstPolygon } from '../../client/src/render/combat';
import { vfxBurst } from '../../client/src/render/vfx';
import { formatWeaponName } from '../../client/src/ui/hud';

function enemy(id: number, burning: boolean): SnapshotEnemy {
  return { id, kind: 1, x: id * 10, y: id * 20, hp: 5, maxHp: 10, burning, slowed: false };
}

function interpolated(id: number, burning: boolean): InterpolatedEnemy {
  return { id, kind: 1, x: id * 10, y: id * 20, hp: 5, maxHp: 10, burning, slowed: false };
}

function magazineFor(weapon: WeaponProfile, loadout: Loadout = {}): number {
  return computeStats(
    { maxHp: BASE_MAX_HP, moveSpeed: MOVE_SPEED_PX_PER_SEC, weapon },
    loadout,
    CARDS,
  ).magazineSize;
}

describe('Phase 5 cone and lightning geometry', () => {
  it('builds a pixel-snapped 50-degree cone starting at the muzzle', () => {
    const polygon = coneBurstPolygon(180, (50 * Math.PI) / 180);

    expect(polygon.slice(0, 2)).toEqual([0, 0]);
    expect(polygon.length).toBe(16);
    for (const coordinate of polygon) {
      expect(Math.abs(coordinate % 4)).toBe(0);
    }
    expect(Math.max(...polygon.filter((_, index) => index % 2 === 0))).toBeLessThanOrEqual(180);
  });

  it('produces one jagged three-point segment per consecutive arc pair', () => {
    const points = [
      { x: 1, y: 3 },
      { x: 41, y: 15 },
      { x: 79, y: -6 },
    ];
    const segments = chainArcSegments(points);

    expect(segments).toHaveLength(2);
    expect(segments[0]?.[0]).toEqual({ x: 0, y: 4 });
    expect(segments[0]?.[2]).toEqual({ x: 40, y: 16 });
    for (const segment of segments) {
      expect(segment).toHaveLength(3);
      for (const point of segment) {
        expect(Math.abs(point.x % 4)).toBe(0);
        expect(Math.abs(point.y % 4)).toBe(0);
      }
    }
  });

  it('emits cone and burn particle groups from the existing art manifest', () => {
    expect(vfxBurst('cone', 0.5, false).groups.length).toBeGreaterThan(0);
    expect(vfxBurst('burn', 0, false).groups.length).toBeGreaterThan(0);
    for (const group of [
      ...vfxBurst('cone', 0, false).groups,
      ...vfxBurst('burn', 0, false).groups,
    ]) {
      expect(group.textureId.startsWith('fx.flame_')).toBe(true);
      expect(group.count).toBeGreaterThan(0);
    }
  });
});

describe('Phase 5 burning propagation', () => {
  it('carries the burning flag through enemy interpolation', () => {
    const timeline = new SnapshotTimeline();
    timeline.push({
      tick: 1,
      receivedAtMs: 0,
      players: [],
      enemies: [enemy(1, false), enemy(2, true)],
    });

    const sampled = timeline.sampleEnemies(0);
    expect(sampled.find((entry) => entry.id === 1)?.burning).toBe(false);
    expect(sampled.find((entry) => entry.id === 2)?.burning).toBe(true);
  });

  it('gates ember emission to at most 3 Hz per burning actor', () => {
    const enemies = [interpolated(1, true), interpolated(2, false)];
    const gate = new Map<string, number>([
      [burnGateKey('enemy', 1), 0],
      [burnGateKey('boss', 'boss'), 0],
    ]);

    expect(dueBurnIds(enemies, true, BURN_EMIT_INTERVAL_MS - 1, gate)).toEqual({
      enemyIds: [],
      bossDue: false,
    });

    const due = dueBurnIds(enemies, true, BURN_EMIT_INTERVAL_MS, gate);
    expect(due.enemyIds).toEqual([1]);
    expect(due.bossDue).toBe(true);
  });
});

describe('Phase 5 HUD readouts', () => {
  it('shows canonical weapon names and correct magazine capacities', () => {
    expect(formatWeaponName(FLAME_WAND.id)).toBe('Flame Wand');
    expect(formatWeaponName(CHAIN_SPARK.id)).toBe('Chain Spark');
    expect(formatWeaponName(PISTOL.id)).toBe('Ember Pistol');
    expect(magazineFor(FLAME_WAND)).toBe(40);
    expect(magazineFor(CHAIN_SPARK)).toBe(10);
  });
});
