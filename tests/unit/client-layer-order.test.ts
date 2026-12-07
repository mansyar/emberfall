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
    const arena = new FlareBurstVisual().container;
    const layers = createWorldLayers(arena);
    const order = worldLayerOrder(layers.world);

    expect(order).toEqual([...WORLD_LAYER_ORDER]);
    expect(order.indexOf('groundEffects')).toBe(order.indexOf('arena') + 1);
    for (const actor of ['ember', 'enemy', 'boss', 'player'] as const) {
      expect(order.indexOf('groundEffects')).toBeLessThan(order.indexOf(actor));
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
