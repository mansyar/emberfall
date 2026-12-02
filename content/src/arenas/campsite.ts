import type { Arena } from '../schemas.ts';

/**
 * The first night's clearing: 1280×720, the fire near the centre, broken walls
 * for cover, and eight approach points on the edge. Every obstacle stays well
 * clear of the fire so Shades always have a lane in.
 */
export const CAMPSITE = {
  id: 'campsite',
  width: 1280,
  height: 720,
  fire: { x: 640, y: 380, hp: 100 },
  obstacles: [
    { x: 180, y: 100, width: 180, height: 60 },
    { x: 920, y: 100, width: 180, height: 60 },
    { x: 180, y: 560, width: 180, height: 60 },
    { x: 920, y: 560, width: 180, height: 60 },
    { x: 560, y: 100, width: 160, height: 50 },
    { x: 560, y: 610, width: 160, height: 40 },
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
