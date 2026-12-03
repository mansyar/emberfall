import { describe, expect, it } from 'vitest';

import { CINDER, SPITTER, SWARMLING } from '@emberfall/content';

import { ENEMY_HIT_FLASH_MIN_INTERVAL_MS } from '../../client/src/game/constants';
import {
  createFlashGate,
  emberPulseScale,
  enemyIdleTransform,
} from '../../client/src/render/combat';
import { firePulseScale, ShapeFireVisual } from '../../client/src/render/fire';

describe('enemy hit flash rate (AC-10)', () => {
  it('accepts onsets at 0, 400 and 800 but not the sub-interval requests', () => {
    const gate = createFlashGate(ENEMY_HIT_FLASH_MIN_INTERVAL_MS);
    const accepted = [0, 100, 400, 500, 800].filter((nowMs) => gate.allow(nowMs));
    expect(accepted).toEqual([0, 400, 800]);
  });

  it('never allows more than three onsets in any rolling second', () => {
    const gate = createFlashGate(ENEMY_HIT_FLASH_MIN_INTERVAL_MS);
    const onsets: number[] = [];
    for (let nowMs = 0; nowMs <= 10_000; nowMs += 10) {
      if (gate.allow(nowMs)) {
        onsets.push(nowMs);
      }
    }
    expect(onsets.length).toBeGreaterThan(20);
    for (const end of onsets) {
      const inWindow = onsets.filter((onset) => onset >= end - 1000 && onset <= end);
      expect(inWindow.length).toBeLessThanOrEqual(3);
    }
  });

  it('requires a full interval between accepted onsets', () => {
    const gate = createFlashGate(ENEMY_HIT_FLASH_MIN_INTERVAL_MS);
    expect(gate.allow(1_000)).toBe(true);
    expect(gate.allow(1_000 + ENEMY_HIT_FLASH_MIN_INTERVAL_MS - 1)).toBe(false);
    expect(gate.allow(1_000 + ENEMY_HIT_FLASH_MIN_INTERVAL_MS)).toBe(true);
  });
});

describe('enemy idle motion under reduced motion (FR-11)', () => {
  it('returns identity for every kind at every sampled frame', () => {
    for (const kind of [SWARMLING.kind, CINDER.kind, SPITTER.kind, 99]) {
      for (const nowMs of [0, 137, 900, 3_333]) {
        const pose = enemyIdleTransform(kind, nowMs, true, 0.7, 6);
        expect(pose.bodyY).toBe(0);
        expect(pose.rotationRad).toBe(0);
        expect(pose.scale).toBe(1);
      }
    }
  });

  it('keeps the animatable kind motion when motion is allowed', () => {
    const peakMs = (Math.PI / 2) * 90;
    const swarmling = enemyIdleTransform(SWARMLING.kind, peakMs, false, 0.4, 2);
    expect(swarmling.bodyY).toBe(2);
    expect(swarmling.rotationRad).toBeCloseTo(0.65);

    const cinder = enemyIdleTransform(CINDER.kind, peakMs, false);
    expect(cinder.scale).toBeCloseTo(1.08);
  });
});

describe('pulsing fire and embers under reduced motion (FR-11)', () => {
  it('freezes the shape-fire glow scale at 1', () => {
    expect(firePulseScale(0, true)).toBe(1);
    expect(firePulseScale(200, true)).toBe(1);
    expect(firePulseScale(400, true)).toBe(1);
    expect(firePulseScale(90, false)).not.toBe(1);

    const fire = new ShapeFireVisual(0, 0, 10, true);
    fire.update(0);
    const first = fire.container.children[0]?.scale.x;
    fire.update(200);
    const second = fire.container.children[0]?.scale.x;
    fire.update(400);
    expect(first).toBe(1);
    expect(second).toBe(1);
    expect(fire.container.children[0]?.scale.x).toBe(1);
    fire.destroy();
  });

  it('freezes the ember pulse at 1', () => {
    expect(emberPulseScale(0, true)).toBe(1);
    expect(emberPulseScale(200, true)).toBe(1);
    expect(emberPulseScale(400, true)).toBe(1);
    expect(emberPulseScale(300, false)).not.toBe(1);
  });
});
