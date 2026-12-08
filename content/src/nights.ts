import type { Night } from './schemas.ts';

/**
 * The ten-night table. Night 1 is the scripted tutorial (its pulse points are
 * unused); later nights spend their points every five seconds on the roster
 * unlocked so far.
 */
export const NIGHTS_DATA = [
  { night: 1, durationMs: 45000, pulsePoints: 0 },
  { night: 2, durationMs: 50000, pulsePoints: 4 },
  { night: 3, durationMs: 55000, pulsePoints: 5 },
  { night: 4, durationMs: 60000, pulsePoints: 6 },
  { night: 5, durationMs: 70000, pulsePoints: 8, bossId: 'warden' },
  { night: 6, durationMs: 60000, pulsePoints: 9 },
  { night: 7, durationMs: 80000, pulsePoints: 11, bossId: 'gaunt' },
  { night: 8, durationMs: 60000, pulsePoints: 12 },
  { night: 9, durationMs: 65000, pulsePoints: 14 },
  { night: 10, durationMs: 70000, pulsePoints: 16 },
] as const satisfies readonly Night[];
