import { describe, expect, it } from 'vitest';

import { POND } from '@emberfall/content';
import { createRng } from '@emberfall/shared';

import { initHazards } from '../../server/src/sim/hazards.ts';
import { createWorld } from '../../server/src/sim/world.ts';

describe('pond thin-ice anchor sampling', () => {
  it('falls back to the deterministic grid when rejection sampling always rejects', () => {
    const world = createWorld(createRng(7), { arenaId: 'pond', preset: 'blaze' });
    // A constant 0.5 always samples the arena centre (640, 360), only 20 px
    // from the pond fire, so every rejection attempt is too close to the fire.
    world.random = () => 0.5;

    initHazards(world);

    expect(world.hazards?.kind).toBe('thinIce');
    if (world.hazards?.kind !== 'thinIce') {
      throw new Error('pond world has no thin-ice hazards');
    }
    expect(world.hazards.patches).toHaveLength(3);
    for (const patch of world.hazards.patches) {
      expect(Math.hypot(patch.xPx - POND.fire.x, patch.yPx - POND.fire.y)).toBeGreaterThanOrEqual(
        160,
      );
      const insideObstacle = POND.obstacles.some(
        (obstacle) =>
          patch.xPx >= obstacle.x &&
          patch.xPx <= obstacle.x + obstacle.width &&
          patch.yPx >= obstacle.y &&
          patch.yPx <= obstacle.y + obstacle.height,
      );
      expect(insideObstacle).toBe(false);
    }
  });
});
