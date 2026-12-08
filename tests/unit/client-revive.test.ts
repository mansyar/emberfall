import { describe, expect, it } from 'vitest';

import { CAMPSITE, REVIVE, STOKE } from '@emberfall/content';
import { NIGHT_PHASE } from '@emberfall/shared';

import { IDLE_STOKE, stepStoke } from '../../client/src/game/stoke';
import {
  bleedoutOnDown,
  channelDurationMs,
  countDowned,
  findReviveTarget,
  helpPingRemainingMs,
  IDLE_REVIVE,
  lastEmberDamageMultiplier,
  lastEmberSpeedMultiplier,
  stepRevive,
  type ReviveState,
  type ReviveTick,
} from '../../client/src/game/revive';

function tick(overrides: Partial<ReviveTick>): ReviveTick {
  return {
    held: true,
    damaged: false,
    target: null,
    partySize: 2,
    lastEmber: false,
    ...overrides,
  };
}

const TARGET_A = { id: 'a', x: 0, y: 0 };
const TARGET_B = { id: 'b', x: 0, y: 0 };

function channeling(progressMs: number, overrides: Partial<ReviveState> = {}): ReviveState {
  return { targetId: 'a', progressMs, durationMs: 1_500, locked: false, ...overrides };
}

describe('channelDurationMs', () => {
  it('uses 1,500 / 1,250 / 1,000 ms for 2 / 3 / 4+ players', () => {
    expect(channelDurationMs(2)).toBe(1_500);
    expect(channelDurationMs(3)).toBe(1_250);
    expect(channelDurationMs(4)).toBe(1_000);
    expect(channelDurationMs(5)).toBe(1_000);
  });

  it('falls back to the two-player duration outside 2-4', () => {
    expect(channelDurationMs(1)).toBe(1_500);
    expect(channelDurationMs(0)).toBe(1_500);
  });
});

describe('findReviveTarget', () => {
  const self = { x: 0, y: 0 };

  it('picks the nearest downed ally inside 24 px', () => {
    const players = [
      { id: 'self', x: 0, y: 0, downed: true, bleedoutMs: 5_000 },
      { id: 'near', x: 20, y: 0, downed: true, bleedoutMs: 5_000 },
      { id: 'nearest', x: 12, y: 0, downed: true, bleedoutMs: 5_000 },
      { id: 'far', x: 60, y: 0, downed: true, bleedoutMs: 5_000 },
    ];

    expect(findReviveTarget(self, players, 'self')).toEqual({ id: 'nearest', x: 12, y: 0 });
  });

  it('excludes self, standing allies, and expired allies', () => {
    const players = [
      { id: 'self', x: 0, y: 0, downed: true, bleedoutMs: 5_000 },
      { id: 'standing', x: 4, y: 0, downed: false, bleedoutMs: 0 },
      { id: 'expired', x: 6, y: 0, downed: true, bleedoutMs: 0 },
    ];

    expect(findReviveTarget(self, players, 'self')).toBeNull();
  });

  it('accepts exactly 24 px and rejects just beyond it', () => {
    const inRange = [{ id: 'a', x: 24, y: 0, downed: true, bleedoutMs: 1_000 }];
    const outOfRange = [{ id: 'a', x: 24.01, y: 0, downed: true, bleedoutMs: 1_000 }];

    expect(findReviveTarget(self, inRange, 'self')).toEqual({ id: 'a', x: 24, y: 0 });
    expect(findReviveTarget(self, outOfRange, 'self')).toBeNull();
  });
});

describe('stepRevive', () => {
  it('starts a channel at zero for a newly selected target', () => {
    const result = stepRevive(IDLE_REVIVE, tick({ target: TARGET_A }), 750);

    expect(result.targetId).toBeNull();
    expect(result.state).toEqual({
      targetId: 'a',
      progressMs: 750,
      durationMs: 1_500,
      locked: false,
    });
  });

  it('emits exactly one intent at the duration and locks until release', () => {
    const completed = stepRevive(IDLE_REVIVE, tick({ target: TARGET_A }), 1_500);

    expect(completed.targetId).toBe('a');
    expect(completed.state).toEqual({
      targetId: null,
      progressMs: 0,
      durationMs: 1_500,
      locked: true,
    });

    const stillHeld = stepRevive(completed.state, tick({ target: TARGET_A, partySize: 3 }), 100);
    expect(stillHeld.targetId).toBeNull();
    expect(stillHeld.state.locked).toBe(true);
    expect(stillHeld.state.progressMs).toBe(0);
  });

  it('decays the bar at 75% per second after release', () => {
    const result = stepRevive(channeling(1_000), tick({ held: false, target: TARGET_A }), 400);

    expect(result.targetId).toBeNull();
    expect(result.state.progressMs).toBeCloseTo(550);
  });

  it('scales the decay rate with a 1,250 ms channel', () => {
    const result = stepRevive(
      channeling(1_000, { durationMs: 1_250 }),
      tick({ held: false, target: TARGET_A }),
      400,
    );

    expect(result.state.progressMs).toBeCloseTo(625);
  });

  it('locks and decays when damage lands mid-channel', () => {
    const result = stepRevive(channeling(1_000), tick({ damaged: true, target: TARGET_A }), 200);

    expect(result.targetId).toBeNull();
    expect(result.state.locked).toBe(true);
    expect(result.state.progressMs).toBeCloseTo(775);
  });

  it('clears the damage lock when E is released', () => {
    const locked = channeling(0, { locked: true });
    const result = stepRevive(locked, tick({ held: false, target: TARGET_A }), 100);

    expect(result.state.locked).toBe(false);
  });

  it('resets progress and re-reads the duration when the target changes', () => {
    const result = stepRevive(channeling(1_200), tick({ target: TARGET_B, partySize: 3 }), 100);

    expect(result.state).toEqual({
      targetId: 'b',
      progressMs: 100,
      durationMs: 1_250,
      locked: false,
    });
  });

  it('decays without switching when the target leaves range', () => {
    const result = stepRevive(channeling(1_000), tick({ target: null }), 200);

    expect(result.targetId).toBeNull();
    expect(result.state.targetId).toBe('a');
    expect(result.state.progressMs).toBeCloseTo(775);
  });

  it('clamps decay at zero', () => {
    const result = stepRevive(channeling(50), tick({ held: false, target: TARGET_A }), 1_000);

    expect(result.state.progressMs).toBe(0);
  });

  it('shortens the channel 1.5x during Last Ember', () => {
    const result = stepRevive(IDLE_REVIVE, tick({ target: TARGET_A, lastEmber: true }), 400);

    expect(result.state.durationMs).toBeCloseTo(1_000);
    // Progress accrues in real milliseconds; the speed bonus shortens the bar.
    expect(result.state.progressMs).toBeCloseTo(400);
  });

  it('adds Kind Hands to Last Ember when shortening the bar', () => {
    const result = stepRevive(
      IDLE_REVIVE,
      tick({ target: TARGET_A, lastEmber: true, reviveSpeedPct: 0.4 }),
      400,
    );

    expect(result.state.durationMs).toBeCloseTo(1_500 / 1.9);
    expect(result.state.progressMs).toBeCloseTo(400);
  });
});

describe('countDowned', () => {
  it('counts the local player through selfDowned, not snapshot lag', () => {
    const players = [
      { id: 'self', downed: false },
      { id: 'b', downed: true },
      { id: 'c', downed: false },
    ];

    expect(countDowned(players, 'self', true)).toBe(2);
    expect(countDowned(players, 'self', false)).toBe(1);
  });
});

describe('Last Ember multipliers', () => {
  it('grants +25% damage and 1.5x revive speed while 2+ are down', () => {
    expect(lastEmberDamageMultiplier(true)).toBeCloseTo(1.25);
    expect(lastEmberSpeedMultiplier(true)).toBeCloseTo(1.5);
  });

  it('grants nothing while fewer than two are down', () => {
    expect(lastEmberDamageMultiplier(false)).toBe(1);
    expect(lastEmberSpeedMultiplier(false)).toBe(1);
  });
});

describe('helpPingRemainingMs', () => {
  it('reports the remaining TTL, exactly zero, and clamps past expiry', () => {
    expect(helpPingRemainingMs(8_000, 5_000)).toBe(3_000);
    expect(helpPingRemainingMs(5_000, 5_000)).toBe(0);
    expect(helpPingRemainingMs(5_000, 6_000)).toBe(0);
  });
});

describe('bleedoutOnDown', () => {
  it('arms the optimistic clock only on the alive-to-down edge', () => {
    expect(bleedoutOnDown(false, true, REVIVE.bleedoutMs)).toBe(REVIVE.bleedoutMs);
    expect(bleedoutOnDown(true, true, REVIVE.bleedoutMs)).toBeNull();
    expect(bleedoutOnDown(false, false, REVIVE.bleedoutMs)).toBeNull();
  });
});

describe('revive priority over stoking (FR-4)', () => {
  it('blocks a stoke start at the revive boundary inside the fire range', () => {
    const self = { x: CAMPSITE.fire.x, y: CAMPSITE.fire.y };
    const players = [
      {
        id: 'ally',
        x: self.x + REVIVE.rangePx,
        y: self.y,
        downed: true,
        bleedoutMs: 5_000,
      },
    ];
    expect(REVIVE.rangePx).toBeLessThanOrEqual(STOKE.rangePx);

    const target = findReviveTarget(self, players, 'self');
    expect(target).not.toBeNull();
    const result = stepStoke(
      IDLE_STOKE,
      {
        held: true,
        reviveTargetId: target?.id ?? null,
        downed: false,
        ended: false,
        phase: NIGHT_PHASE.night,
        atFire: true,
        fireAlive: true,
        damaged: false,
      },
      0,
    );

    expect(result.charging).toBe(false);
    expect(result.send).toBeNull();
  });
});
