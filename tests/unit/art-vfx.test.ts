import { describe, expect, it } from 'vitest';

import {
  AFTERIMAGE_TTL_MS,
  AfterimagePool,
  ScreenShake,
  vfxBurst,
  type ParticleGroup,
  type VfxKind,
} from '../../client/src/render/vfx.ts';

function groupsFor(kind: VfxKind, reducedMotion = false): readonly ParticleGroup[] {
  return vfxBurst(kind, 0, reducedMotion).groups;
}

function totalCount(groups: readonly ParticleGroup[]): number {
  return groups.reduce((total, group) => total + group.count, 0);
}

describe('art VFX burst specs', () => {
  it('builds the muzzle burst from the manifest ids', () => {
    const groups = groupsFor('muzzle');
    const group = groups[0];

    expect(groups).toHaveLength(1);
    expect(group?.textureId).toBe('fx.muzzle_01');
    expect(group?.count).toBe(3);
    expect(group?.speedMinPxPerSec).toBe(40);
    expect(group?.speedMaxPxPerSec).toBe(90);
    expect(group?.ttlMinMs).toBe(80);
    expect(group?.ttlMaxMs).toBe(120);
    expect(group?.scaleMin).toBe(0.5);
    expect(group?.scaleMax).toBe(0.7);
    expect(group?.blend).toBe('add');
  });

  it('builds a full-circle impact burst', () => {
    const group = groupsFor('impact')[0];

    expect(group?.textureId).toBe('fx.spark_01');
    expect(group?.count).toBe(5);
    expect(group?.speedMinPxPerSec).toBe(60);
    expect(group?.speedMaxPxPerSec).toBe(140);
    expect(group?.ttlMinMs).toBe(120);
    expect(group?.ttlMaxMs).toBe(180);
    expect(group?.spreadRad).toBeCloseTo(Math.PI * 2);
  });

  it('builds the hit burst', () => {
    const group = groupsFor('hit')[0];

    expect(group?.textureId).toBe('fx.spark_02');
    expect(group?.count).toBe(2);
    expect(group?.ttlMinMs).toBe(90);
    expect(group?.ttlMaxMs).toBe(130);
    expect(group?.scaleMin).toBe(0.35);
    expect(group?.scaleMax).toBe(0.5);
  });

  it('builds death smoke and sparks together', () => {
    const groups = groupsFor('death');
    const smoke = groups.find((group) => group.style === 'smoke');
    const sparks = groups.find((group) => group.style === 'spark');

    expect(groups).toHaveLength(2);
    expect(smoke?.textureId).toBe('fx.smoke_01');
    expect(smoke?.count).toBe(4);
    expect(smoke?.ttlMinMs).toBe(250);
    expect(smoke?.ttlMaxMs).toBe(320);
    expect(smoke?.blend).toBe('normal');
    expect(sparks?.textureId).toBe('fx.star_01');
    expect(sparks?.count).toBe(3);
    expect(sparks?.ttlMinMs).toBe(180);
  });

  it('throws dash dirt opposite the supplied direction', () => {
    const group = vfxBurst('dash', 1, false).groups[0];

    expect(group?.textureId).toBe('fx.dirt_01');
    expect(group?.count).toBe(4);
    expect(group?.ttlMinMs).toBe(220);
    expect(group?.ttlMaxMs).toBe(300);
    expect(group?.directionRad).toBeCloseTo(1 + Math.PI);
    expect(group?.blend).toBe('normal');
  });

  it('builds a growing spawn ring and a small ember flame', () => {
    const ring = groupsFor('spawn')[0];
    const flame = groupsFor('ember')[0];

    expect(ring?.textureId).toBe('fx.circle_01');
    expect(ring?.count).toBe(1);
    expect(ring?.ttlMinMs).toBe(250);
    expect(ring?.scaleMin).toBe(0.4);
    expect(ring?.scaleEnd).toBe(1);
    expect(ring?.motion).toBe('ring');
    expect(flame?.textureId).toBe('fx.flame_01');
    expect(flame?.count).toBe(1);
    expect(flame?.ttlMinMs).toBe(450);
    expect(flame?.scaleMin).toBe(0.35);
    expect(flame?.scaleMax).toBe(0.35);
  });

  it('keeps every non-reduced group inside sane bounds', () => {
    const kinds: VfxKind[] = ['muzzle', 'impact', 'death', 'dash', 'spawn', 'hit', 'ember'];

    for (const kind of kinds) {
      for (const group of groupsFor(kind)) {
        expect(group.textureId.startsWith('fx.')).toBe(true);
        expect(group.count).toBeGreaterThan(0);
        expect(group.speedMinPxPerSec).toBeLessThanOrEqual(group.speedMaxPxPerSec);
        expect(group.ttlMinMs).toBeLessThanOrEqual(group.ttlMaxMs);
        expect(group.scaleMin).toBeLessThanOrEqual(group.scaleMax);
      }
    }
  });

  it('halves counts, caps ttl at 160 ms, and drops smoke under reduced motion', () => {
    expect(totalCount(groupsFor('muzzle', true))).toBe(1);
    expect(totalCount(groupsFor('impact', true))).toBe(2);
    expect(totalCount(groupsFor('hit', true))).toBe(1);
    expect(totalCount(groupsFor('dash', true))).toBe(2);
    expect(totalCount(groupsFor('death', true))).toBe(1);
    expect(groupsFor('death', true).some((group) => group.style === 'smoke')).toBe(false);
    expect(groupsFor('spawn', true)[0]?.ttlMaxMs).toBe(160);
    expect(groupsFor('ember', true)[0]?.ttlMaxMs).toBe(160);

    for (const kind of ['muzzle', 'impact', 'death', 'dash', 'spawn', 'hit', 'ember'] as const) {
      for (const group of groupsFor(kind, true)) {
        expect(group.count).toBeGreaterThanOrEqual(1);
        expect(group.ttlMinMs).toBeLessThanOrEqual(160);
        expect(group.ttlMaxMs).toBeLessThanOrEqual(160);
      }
    }
  });

  it('is deterministic for the same kind, angle, and reduced flag', () => {
    expect(vfxBurst('impact', 1.25, false)).toEqual(vfxBurst('impact', 1.25, false));
    expect(vfxBurst('death', -0.5, true)).toEqual(vfxBurst('death', -0.5, true));
  });
});

describe('ScreenShake', () => {
  it('clamps trauma to one', () => {
    const shake = new ScreenShake(false);

    shake.addTrauma(0.6);
    shake.addTrauma(0.6);
    expect(shake.level).toBe(1);
    shake.addTrauma(-5);
    expect(shake.level).toBe(1);
  });

  it('decays trauma at about 0.9 per second', () => {
    const shake = new ScreenShake(false);

    shake.addTrauma(1);
    shake.update(500);
    expect(shake.level).toBeCloseTo(0.55);
    shake.update(2000);
    expect(shake.level).toBe(0);
  });

  it('samples a deterministic offset capped at the shake amplitude', () => {
    const first = new ScreenShake(false);
    const second = new ScreenShake(false);
    first.addTrauma(1);
    second.addTrauma(1);

    const a = first.sample(1234);
    const ax = a.x;
    const ay = a.y;
    const b = second.sample(1234);

    expect(b.x).toBeCloseTo(ax);
    expect(b.y).toBeCloseTo(ay);
    expect(Math.abs(ax)).toBeLessThanOrEqual(2);
    expect(Math.abs(ay)).toBeLessThanOrEqual(2);
  });

  it('samples zero under reduced motion', () => {
    const shake = new ScreenShake(true);

    shake.addTrauma(1);
    expect(shake.sample(1234)).toEqual({ x: 0, y: 0 });
  });
});

describe('AfterimagePool', () => {
  it('never grows past its capacity and drops the oldest slot', () => {
    const pool = new AfterimagePool(false);

    for (let index = 0; index < 5; index += 1) {
      pool.spawn(index * 10, 0, 6, '#ffcc66');
    }

    expect(pool.capacity).toBe(3);
    expect(pool.activeCount).toBe(3);
    pool.destroy();
  });

  it('expires every afterimage after its fade', () => {
    const pool = new AfterimagePool(false);

    pool.spawn(10, 10, 6, '#ffcc66');
    pool.spawn(20, 10, 6, '#ffcc66');
    expect(pool.activeCount).toBe(2);

    pool.update(AFTERIMAGE_TTL_MS);
    expect(pool.activeCount).toBe(0);
    pool.destroy();
  });

  it('emits nothing under reduced motion', () => {
    const pool = new AfterimagePool(true);

    pool.spawn(10, 10, 6, '#ffcc66');
    expect(pool.activeCount).toBe(0);
    pool.destroy();
  });
});
