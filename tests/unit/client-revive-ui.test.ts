import { describe, expect, it } from 'vitest';

import {
  bleedoutRingRatio,
  reviveBurstAlpha,
  wispBodyStyle,
} from '../../client/src/render/playfield';
import {
  formatBleedout,
  formatDownedState,
  formatRevivePrompt,
  formatSummary,
} from '../../client/src/ui/hud';

describe('formatBleedout', () => {
  it('shows one decimal of the remaining clock', () => {
    expect(formatBleedout(12_400)).toBe('Bleedout 12.4s');
    expect(formatBleedout(20_000)).toBe('Bleedout 20.0s');
  });

  it('never shows a negative or invalid clock', () => {
    expect(formatBleedout(0)).toBe('Bleedout 0.0s');
    expect(formatBleedout(-500)).toBe('Bleedout 0.0s');
    expect(formatBleedout(Number.NaN)).toBe('Bleedout 0.0s');
  });
});

describe('formatDownedState', () => {
  it('is hidden while the player is up', () => {
    expect(formatDownedState({ downed: false, bleedoutMs: 0, spectating: false })).toBeNull();
  });

  it('describes the wisp and its bleedout clock', () => {
    expect(formatDownedState({ downed: true, bleedoutMs: 12_400, spectating: false })).toEqual({
      title: 'You are down',
      text: 'An ally can revive you — hold E beside you.',
      timer: 'Bleedout 12.4s',
    });
  });

  it('names the current interact binding when one is given', () => {
    expect(formatDownedState({ downed: true, bleedoutMs: 12_400, spectating: false }, 'F')).toEqual(
      {
        title: 'You are down',
        text: 'An ally can revive you — hold F beside you.',
        timer: 'Bleedout 12.4s',
      },
    );
  });

  it('describes spectating once the bleedout expires', () => {
    expect(formatDownedState({ downed: true, bleedoutMs: 0, spectating: true })).toEqual({
      title: 'Spectating',
      text: 'Dawn is the only way back. Your team fights on.',
      timer: 'Waiting for dawn',
    });
  });
});

describe('formatRevivePrompt', () => {
  it('hides without a downed target', () => {
    expect(formatRevivePrompt({ name: null, channeling: false, ratio: 0 })).toEqual({
      text: '',
      visible: false,
    });
  });

  it('asks the player to hold E', () => {
    expect(formatRevivePrompt({ name: 'Ash', channeling: false, ratio: 0 })).toEqual({
      text: 'Hold E to revive Ash',
      visible: true,
    });
  });

  it('names the target while channeling', () => {
    expect(formatRevivePrompt({ name: 'Ash', channeling: true, ratio: 0.4 })).toEqual({
      text: 'Reviving Ash',
      visible: true,
    });
  });

  it('shows the interrupted state when progress remains after release', () => {
    expect(formatRevivePrompt({ name: 'Ash', channeling: false, ratio: 0.4 })).toEqual({
      text: 'Revive interrupted — hold E',
      visible: true,
    });
  });

  it('names the current interact binding when one is given', () => {
    expect(formatRevivePrompt({ name: 'Ash', channeling: false, ratio: 0 }, 'F')).toEqual({
      text: 'Hold F to revive Ash',
      visible: true,
    });
    expect(formatRevivePrompt({ name: 'Ash', channeling: false, ratio: 0.4 }, 'F')).toEqual({
      text: 'Revive interrupted — hold F',
      visible: true,
    });
    expect(formatRevivePrompt({ name: 'Ash', channeling: true, ratio: 0.4 }, 'F')).toEqual({
      text: 'Reviving Ash',
      visible: true,
    });
  });
});

describe('formatSummary', () => {
  it('lists nights, kills, and revives', () => {
    expect(formatSummary({ night: 3, kills: 12, revives: 2 })).toBe(
      'Nights 3 · Kills 12 · Revives 2',
    );
  });
});

describe('revive render helpers', () => {
  it('turns the remaining bleedout into a clamped ring sweep', () => {
    expect(bleedoutRingRatio(10_000, 20_000)).toBe(0.5);
    expect(bleedoutRingRatio(30_000, 20_000)).toBe(1);
    expect(bleedoutRingRatio(-1, 20_000)).toBe(0);
    expect(bleedoutRingRatio(1_000, 0)).toBe(0);
    expect(bleedoutRingRatio(Number.NaN, 20_000)).toBe(0);
  });

  it('fades the revive burst from 0.6 to 0', () => {
    expect(reviveBurstAlpha(1)).toBeCloseTo(0.6);
    expect(reviveBurstAlpha(0.5)).toBeCloseTo(0.3);
    expect(reviveBurstAlpha(0)).toBe(0);
    expect(reviveBurstAlpha(2)).toBeCloseTo(0.6);
  });

  it('tints the wisp body only when a sprite is in use', () => {
    expect(wispBodyStyle(true)).toEqual({ alpha: 0.55, tint: '#8e86a8' });
    expect(wispBodyStyle(false)).toEqual({ alpha: 0.55, tint: '#ffffff' });
  });
});
