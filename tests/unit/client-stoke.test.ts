import { STOKE } from '@emberfall/content';
import { NIGHT_PHASE } from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import {
  IDLE_STOKE,
  isStokeAvailable,
  stokeChargeAt,
  stepStoke,
  type StokeConditions,
  type StokeState,
} from '../../client/src/game/stoke';

function eligible(overrides: Partial<StokeConditions> = {}): StokeConditions {
  return {
    held: true,
    reviveTargetId: null,
    downed: false,
    ended: false,
    phase: NIGHT_PHASE.night,
    atFire: true,
    fireAlive: true,
    damaged: false,
    ...overrides,
  };
}

function charging(startedAtMs = 0, chargeAtStart = 0): StokeState {
  return { charging: true, startedAtMs, chargeAtStart };
}

describe('isStokeAvailable', () => {
  it('is available at the fire while idle, without holding E', () => {
    expect(isStokeAvailable(eligible({ held: false }))).toBe(true);
  });

  it.each([
    ['downed', { downed: true }],
    ['ended', { ended: true }],
    ['not night', { phase: NIGHT_PHASE.dawn }],
    ['away from the fire', { atFire: false }],
    ['fire out', { fireAlive: false }],
    ['revive target', { reviveTargetId: 'ally' }],
  ] as const)('is unavailable when %s', (_label, override) => {
    expect(isStokeAvailable(eligible({ held: false, ...override }))).toBe(false);
  });
});

describe('stokeChargeAt', () => {
  it('earns 100 at 3 s, 33 at 1 s, and 16 at 500 ms', () => {
    expect(stokeChargeAt(3_000, charging())).toBe(100);
    expect(stokeChargeAt(1_000, charging())).toBe(33);
    expect(stokeChargeAt(500, charging())).toBe(16);
  });

  it('clamps at the cap and never returns a negative or fractional value', () => {
    expect(stokeChargeAt(9_000, charging())).toBe(STOKE.maxCharge);
    expect(stokeChargeAt(-500, charging())).toBe(0);
    expect(stokeChargeAt(1_000, charging(0, 90))).toBe(100);
  });

  it('holds the last earned value when no channel is open', () => {
    expect(stokeChargeAt(9_000, { charging: false, startedAtMs: 0, chargeAtStart: 42 })).toBe(42);
  });
});

describe('stepStoke start', () => {
  it('opens a channel on the first eligible hold and sends start at the current gauge', () => {
    const result = stepStoke(IDLE_STOKE, eligible(), 1_000);

    expect(result.charging).toBe(true);
    expect(result.state).toEqual({ charging: true, startedAtMs: 1_000, chargeAtStart: 0 });
    expect(result.send).toEqual({ phase: 'start', charge: 0 });
  });

  it('restarts a new channel from the gauge already earned', () => {
    const closed: StokeState = { charging: false, startedAtMs: 1_000, chargeAtStart: 33 };
    const result = stepStoke(closed, eligible(), 5_000);

    expect(result.send).toEqual({ phase: 'start', charge: 33 });
    expect(result.state.chargeAtStart).toBe(33);
  });

  it.each([
    ['release', { held: false }],
    ['downed', { downed: true }],
    ['ended', { ended: true }],
    ['not night', { phase: NIGHT_PHASE.dawn }],
    ['away from the fire', { atFire: false }],
    ['fire out', { fireAlive: false }],
  ] as const)('does not start while %s', (_label, override) => {
    const result = stepStoke(IDLE_STOKE, eligible(override), 0);

    expect(result.charging).toBe(false);
    expect(result.send).toBeNull();
    expect(result.state).toBe(IDLE_STOKE);
  });
});

describe('stepStoke revive priority (FR-4)', () => {
  it('never starts when a revive target is present', () => {
    const result = stepStoke(IDLE_STOKE, eligible({ reviveTargetId: 'ally' }), 0);

    expect(result.charging).toBe(false);
    expect(result.send).toBeNull();
  });

  it('closes an open channel the frame a revive target appears', () => {
    const result = stepStoke(charging(0), eligible({ reviveTargetId: 'ally' }), 1_000);

    expect(result.charging).toBe(false);
    expect(result.send).toEqual({ phase: 'stop', charge: 33 });
  });
});

describe('stepStoke close', () => {
  it.each([
    ['release', { held: false }],
    ['damage', { damaged: true }],
    ['downed', { downed: true }],
    ['ended', { ended: true }],
    ['phase change', { phase: NIGHT_PHASE.dawn }],
    ['left the fire', { atFire: false }],
    ['fire went out', { fireAlive: false }],
  ] as const)('sends one stop with the earned charge on %s', (_label, override) => {
    const result = stepStoke(charging(0), eligible(override), 1_000);

    expect(result.charging).toBe(false);
    expect(result.send).toEqual({ phase: 'stop', charge: 33 });
    expect(result.state.charging).toBe(false);
  });

  it('keeps charging without a message while all conditions hold', () => {
    const state = charging(0);
    const result = stepStoke(state, eligible(), 1_000);

    expect(result.send).toBeNull();
    expect(result.charging).toBe(true);
    expect(result.state).toBe(state);
  });

  it('does not emit for a duplicate stop or a stuck released key when idle', () => {
    const state: StokeState = { charging: false, startedAtMs: 0, chargeAtStart: 33 };

    const result = stepStoke(state, eligible({ held: false }), 9_000);
    expect(result.send).toBeNull();
    expect(result.charging).toBe(false);
    expect(result.state).toBe(state);

    // A fresh eligible hold is a real start edge and reuses the earned gauge.
    const restarted = stepStoke(state, eligible(), 9_000);
    expect(restarted.send).toEqual({ phase: 'start', charge: 33 });
  });

  it('stops exactly once: the frame after a close re-start needs a fresh hold', () => {
    const stopped = stepStoke(charging(0), eligible({ held: false }), 1_000);
    expect(stopped.send).toEqual({ phase: 'stop', charge: 33 });

    const duplicate = stepStoke(stopped.state, eligible({ held: false }), 1_100);
    expect(duplicate.send).toBeNull();

    const restarted = stepStoke(stopped.state, eligible(), 2_000);
    expect(restarted.send).toEqual({ phase: 'start', charge: 33 });
    expect(restarted.state.startedAtMs).toBe(2_000);
  });
});
