import { describe, expect, it } from 'vitest';

import {
  ART_ASSET_KINDS,
  applyScaleMode,
  scaleModeForKind,
} from '../../client/src/render/assets.ts';

describe('art sampling (F4)', () => {
  it('keeps tiles, props, actors and enemies crisp', () => {
    expect(scaleModeForKind('tile')).toBe('nearest');
    expect(scaleModeForKind('prop')).toBe('nearest');
    expect(scaleModeForKind('actor')).toBe('nearest');
    expect(scaleModeForKind('enemy')).toBe('nearest');
  });

  it('leaves effects, UI and fonts smooth', () => {
    expect(scaleModeForKind('fx')).toBe('linear');
    expect(scaleModeForKind('ui')).toBe('linear');
    expect(scaleModeForKind('font')).toBe('linear');
  });

  it('covers every manifest kind', () => {
    for (const kind of ART_ASSET_KINDS) {
      expect(['nearest', 'linear']).toContain(scaleModeForKind(kind));
    }
  });

  it('sets the mode on a Pixi-like texture source, including keyed copies', () => {
    const texture = { source: { scaleMode: 'linear' } };
    applyScaleMode(texture, 'actor');
    expect(texture.source.scaleMode).toBe('nearest');

    applyScaleMode(texture, 'fx');
    expect(texture.source.scaleMode).toBe('linear');

    expect(() => applyScaleMode(null, 'enemy')).not.toThrow();
    expect(() => applyScaleMode({}, 'enemy')).not.toThrow();
  });
});
