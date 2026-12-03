import { describe, expect, it } from 'vitest';

import { PLAYER_COLORS } from '../../client/src/game/constants';
import { playerColor, playerColorForSlot } from '../../client/src/game/player-color';

describe('roster-seat colors', () => {
  it('gives a full four-player room four distinct colors', () => {
    const colors = [0, 1, 2, 3].map((slot) => playerColor('ignored', slot));
    expect(new Set(colors).size).toBe(4);
    expect(colors).toEqual([...PLAYER_COLORS]);
  });

  it('wraps slots beyond the palette size', () => {
    expect(playerColorForSlot(4)).toBe(PLAYER_COLORS[0]);
    expect(playerColorForSlot(7)).toBe(PLAYER_COLORS[3]);
  });

  it('falls back to the first color for an invalid slot', () => {
    expect(playerColorForSlot(-1)).toBe(PLAYER_COLORS[0]);
    expect(playerColorForSlot(1.5)).toBe(PLAYER_COLORS[0]);
  });

  it('keeps the id hash when no slot is known', () => {
    expect(playerColor('alpha')).toBe(playerColor('alpha'));
    expect(playerColor('alpha', 2)).toBe(PLAYER_COLORS[2]);
  });
});
