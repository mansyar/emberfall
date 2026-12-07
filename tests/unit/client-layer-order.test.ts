import { describe, expect, it } from 'vitest';

import {
  attachFlareBurst,
  createWorldLayers,
  WORLD_LAYER_ORDER,
  worldLayerOrder,
} from '../../client/src/game/world-layers';
import { FlareBurstVisual } from '../../client/src/render/playfield';

describe('world layer order (FR-7 / AC-7)', () => {
  it('places ground effects after the arena and before every actor layer', () => {
    const layers = createWorldLayers();
    const order = worldLayerOrder(layers.world);

    expect(order).toEqual(WORLD_LAYER_ORDER.filter((name) => name !== 'arena'));
    expect(WORLD_LAYER_ORDER.indexOf('groundEffects')).toBe(WORLD_LAYER_ORDER.indexOf('arena') + 1);
    for (const actor of ['ember', 'enemy', 'boss', 'player'] as const) {
      expect(WORLD_LAYER_ORDER.indexOf('groundEffects')).toBeLessThan(
        WORLD_LAYER_ORDER.indexOf(actor),
      );
    }
  });

  it('mounts dawn-flare bursts on the ground-effects layer, not the effect layer', () => {
    const layers = createWorldLayers();
    const burst = new FlareBurstVisual();

    attachFlareBurst(layers.groundEffectLayer, burst);

    expect(layers.groundEffectLayer.children).toContain(burst.container);
    expect(burst.container.label).toBe('flareBurst');
    expect(layers.effectLayer.children).not.toContain(burst.container);
  });
});
