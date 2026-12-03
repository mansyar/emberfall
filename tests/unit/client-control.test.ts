import { describe, expect, it } from 'vitest';

import {
  canPlayerAct,
  canPlayerMove,
  isSpectating,
  moveSpeedFor,
} from '../../client/src/game/control';

describe('canPlayerAct', () => {
  it('allows a standing player in a running room', () => {
    expect(canPlayerAct({ downed: false, ended: false })).toBe(true);
  });

  it('blocks a downed player', () => {
    expect(canPlayerAct({ downed: true, ended: false })).toBe(false);
  });

  it('blocks a standing player once the room has ended', () => {
    expect(canPlayerAct({ downed: false, ended: true })).toBe(false);
  });

  it('blocks a downed player in an ended room', () => {
    expect(canPlayerAct({ downed: true, ended: true })).toBe(false);
  });
});

describe('wisp and spectate control', () => {
  it('lets a wisp move while actions stay blocked', () => {
    const wisp = { downed: true, bleedoutMs: 5_000 };
    expect(canPlayerAct({ ...wisp, ended: false })).toBe(false);
    expect(canPlayerMove({ ...wisp, ended: false })).toBe(true);
  });

  it('derives spectating only from a downed player at zero bleedout', () => {
    expect(isSpectating({ downed: true, bleedoutMs: 0 })).toBe(true);
    expect(isSpectating({ downed: true, bleedoutMs: 1 })).toBe(false);
    expect(isSpectating({ downed: false, bleedoutMs: 0 })).toBe(false);
  });

  it('freezes a spectator at zero bleedout', () => {
    expect(canPlayerMove({ downed: true, bleedoutMs: 0, ended: false })).toBe(false);
  });

  it('freezes everyone once the room has ended', () => {
    expect(canPlayerMove({ downed: false, bleedoutMs: 20_000, ended: true })).toBe(false);
    expect(canPlayerMove({ downed: false, bleedoutMs: 20_000, ended: false })).toBe(true);
  });

  it('slows a wisp to 40% of the base speed', () => {
    expect(moveSpeedFor(150, true)).toBeCloseTo(60);
    expect(moveSpeedFor(150, false)).toBe(150);
  });
});
