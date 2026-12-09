import type { Arena } from '../schemas.ts';

/**
 * The frozen pond: 1280×720, the fire near the centre, four boulders in the
 * corners, and two frozen pines on the east and west edges. The ice sheet is
 * ground dressing, not a blocking obstacle. Every obstacle stays clear of
 * the fire so Shades always have a lane in.
 */
export const POND = {
  id: 'pond',
  width: 1280,
  height: 720,
  fire: { x: 640, y: 380, hp: 100 },
  obstacles: [
    // Four boulders in the corners.
    { x: 180, y: 120, width: 120, height: 70 },
    { x: 980, y: 120, width: 120, height: 70 },
    { x: 180, y: 530, width: 120, height: 70 },
    { x: 980, y: 530, width: 120, height: 70 },
    // Two frozen pines on the west and east edges.
    { x: 120, y: 300, width: 60, height: 90 },
    { x: 1100, y: 300, width: 60, height: 90 },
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
