import type { Arena } from '../schemas.ts';

/**
 * The ruined chapel: 1280×720, the fire near the centre inside a ring of six
 * 48px pillars, with one broken-pews rectangle south of the fire. The ring
 * leaves gaps between pillars and around the pews ends so Shades always have
 * lanes in to the fire.
 */
export const CHAPEL = {
  id: 'chapel',
  width: 1280,
  height: 720,
  fire: { x: 640, y: 380, hp: 100 },
  obstacles: [
    // Six pillars in a ring around the fire (48×48 each).
    { x: 876, y: 356, width: 48, height: 48 },
    { x: 356, y: 356, width: 48, height: 48 },
    { x: 746, y: 131, width: 48, height: 48 },
    { x: 486, y: 131, width: 48, height: 48 },
    { x: 746, y: 581, width: 48, height: 48 },
    { x: 486, y: 581, width: 48, height: 48 },
    // One broken-pews rectangle south of the fire.
    { x: 550, y: 490, width: 180, height: 32 },
  ],
  spawnPoints: [
    { x: 24, y: 60 },
    { x: 24, y: 360 },
    { x: 24, y: 660 },
    { x: 640, y: 24 },
    { x: 640, y: 696 },
    { x: 1256, y: 60 },
    { x: 1256, y: 360 },
    { x: 1256, y: 660 },
  ],
} satisfies Arena;
