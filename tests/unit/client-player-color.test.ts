import { describe, expect, it } from 'vitest';

import { PLAYER_COLORS } from '../../client/src/game/constants';
import {
  createPlayerColors,
  playerColor,
  playerColorForSlot,
} from '../../client/src/game/player-color';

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

describe('stable seat colors (AC-8)', () => {
  it('assigns once per id and reuses a freed seat color', () => {
    const colors = createPlayerColors();
    const a = colors.colorFor('A', 0);
    const b = colors.colorFor('B', 1);
    const c = colors.colorFor('C', 2);

    expect(new Set([a, b, c]).size).toBe(3);

    colors.remove('A');
    const d = colors.colorFor('D', 0);

    expect(colors.get('B')).toBe(b);
    expect(colors.get('C')).toBe(c);
    expect(colors.get('D')).toBe(d);
    expect(b).not.toBe(d);
    expect(c).not.toBe(d);
    expect(new Set([b, c, d]).size).toBe(3);
  });

  it('keeps an id color when its seat shifts', () => {
    const colors = createPlayerColors();
    const original = colors.colorFor('B', 1);
    expect(colors.colorFor('B', 0)).toBe(original);
    expect(colors.colorFor('B', 3)).toBe(original);
  });

  it('falls back to the next free palette entry when a seat color is taken', () => {
    const colors = createPlayerColors();
    expect(colors.colorFor('A', 0)).toBe(PLAYER_COLORS[0]);
    const second = colors.colorFor('B', 0);
    expect(second).not.toBe(PLAYER_COLORS[0]);
    expect(PLAYER_COLORS).toContain(second);
  });
});
