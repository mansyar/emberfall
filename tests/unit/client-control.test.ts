import { describe, expect, it } from 'vitest';

import { canPlayerAct } from '../../client/src/game/control';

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
