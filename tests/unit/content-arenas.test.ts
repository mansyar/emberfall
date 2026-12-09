import { describe, expect, it } from 'vitest';
import {
  ARENAS,
  ARENA_IDS,
  CAMPSITE,
  CHAPEL,
  CONTENT,
  POND,
  arenaById,
  validateContent,
} from '@emberfall/content';

describe('arena registry', () => {
  it('registers exactly the campsite, chapel, and pond arenas', () => {
    expect([...ARENA_IDS]).toEqual(['campsite', 'chapel', 'pond']);
    expect(Object.keys(ARENAS).sort()).toEqual(['campsite', 'chapel', 'pond']);
    expect(ARENAS.campsite).toBe(CAMPSITE);
    expect(ARENAS.chapel).toBe(CHAPEL);
    expect(ARENAS.pond).toBe(POND);
  });

  it('resolves each registered id to its definition', () => {
    expect(arenaById('campsite')).toBe(CAMPSITE);
    expect(arenaById('chapel')).toBe(CHAPEL);
    expect(arenaById('pond')).toBe(POND);
  });

  it('falls back to the campsite for an absent or unknown id', () => {
    expect(arenaById(undefined)).toBe(CAMPSITE);
    expect(arenaById('')).toBe(CAMPSITE);
    expect(arenaById('lava')).toBe(CAMPSITE);
    expect(arenaById('CHAPEL')).toBe(CAMPSITE);
  });

  it('keeps the validated campsite as the shipped bundle arena', () => {
    expect(CONTENT.arena).toBe(CAMPSITE);
    expect(CONTENT.arena).toEqual(CAMPSITE);
  });
});

describe('chapel and pond definitions', () => {
  it('validates every registered arena through the content schema', () => {
    for (const arena of Object.values(ARENAS)) {
      expect(validateContent({ ...CONTENT, arena }).arena).toEqual(arena);
    }
  });

  it('defines the chapel on the 1280x720 field with seven obstacles and eight spawns', () => {
    expect(CHAPEL.id).toBe('chapel');
    expect(CHAPEL.width).toBe(1280);
    expect(CHAPEL.height).toBe(720);
    expect(CHAPEL.fire.hp).toBe(100);
    expect(CHAPEL.obstacles).toHaveLength(7);
    expect(CHAPEL.spawnPoints).toHaveLength(8);
  });

  it('defines the frozen pond on the 1280x720 field with six obstacles and eight spawns', () => {
    expect(POND.id).toBe('pond');
    expect(POND.width).toBe(1280);
    expect(POND.height).toBe(720);
    expect(POND.fire.hp).toBe(100);
    // Four boulders and two frozen pines; the ice sheet is ground dressing,
    // not a blocking obstacle.
    expect(POND.obstacles).toHaveLength(6);
    expect(POND.spawnPoints).toHaveLength(8);
  });
});

describe('campsite regression pin', () => {
  it('keeps the campsite definition byte-identical in values to the pre-track data', () => {
    expect(CAMPSITE).toEqual({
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
    });
    expect(ARENAS.campsite).toEqual(CAMPSITE);
  });
});
