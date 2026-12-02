import { describe, expect, it } from 'vitest';

import { CAMPSITE, EMBER, SHADE, SWARMLING } from '@emberfall/content';
import { MAX_HP, createRng } from '@emberfall/shared';

import {
  awardKillEmbers,
  depositEmbers,
  emberWeightForKill,
  pickupEmbers,
  type GroundEmber,
} from '../../server/src/sim/embers.ts';
import { applyReport, createWorld, ensurePlayer } from '../../server/src/sim/world.ts';

function ground(id: number, x: number, y: number): GroundEmber {
  return { id, x, y };
}

describe('emberWeightForKill', () => {
  it('counts a Swarmling as half a kill and everything else as one', () => {
    expect(emberWeightForKill(SWARMLING.kind)).toBe(EMBER.swarmlingKillWeight);
    expect(emberWeightForKill(SHADE.kind)).toBe(1);
    expect(emberWeightForKill(99)).toBe(1);
  });
});

describe('awardKillEmbers', () => {
  it('drops an ember on the fifth full kill and resets the pity', () => {
    let pity = 0;
    let drops = 0;

    for (let kill = 0; kill < 5; kill += 1) {
      const award = awardKillEmbers(pity, 1, 100, 100);
      pity = award.pity;
      drops += award.drops;
    }

    expect(drops).toBe(1);
    expect(pity).toBe(0);
  });

  it('drops every third kill while the fire is below half', () => {
    expect(awardKillEmbers(2, 1, 49, 100)).toEqual({ pity: 0, drops: 1 });
    expect(awardKillEmbers(1, 1, 49, 100)).toEqual({ pity: 2, drops: 0 });
  });

  it('uses the normal threshold at exactly half fire', () => {
    expect(awardKillEmbers(2, 1, 50, 100)).toEqual({ pity: 3, drops: 0 });
  });

  it('adds the fractional Swarmling weight across kills', () => {
    expect(awardKillEmbers(0, 0.5, 100, 100)).toEqual({ pity: 0.5, drops: 0 });
    expect(awardKillEmbers(4.5, 0.5, 100, 100)).toEqual({ pity: 0, drops: 1 });
  });

  it('awards more than one drop when a single kill crosses several thresholds', () => {
    expect(awardKillEmbers(4, 7, 100, 100)).toEqual({ pity: 1, drops: 2 });
  });

  it('never returns a negative pity', () => {
    expect(awardKillEmbers(-4, 1, 100, 100).pity).toBeGreaterThanOrEqual(0);
  });
});

describe('pickupEmbers', () => {
  const groundEmbers: readonly GroundEmber[] = [
    ground(1, 20, 0),
    ground(2, 5, 0),
    ground(3, 10, 0),
    ground(4, 40, 0),
  ];

  it('takes the nearest embers first within the radius', () => {
    const result = pickupEmbers(0, { x: 0, y: 0 }, groundEmbers, 24, 3);

    expect(result.carried).toBe(3);
    expect(result.taken).toEqual([2, 3, 1]);
  });

  it('never carries above the cap', () => {
    const result = pickupEmbers(2, { x: 0, y: 0 }, groundEmbers, 24, 3);

    expect(result.carried).toBe(3);
    expect(result.taken).toEqual([2]);
  });

  it('takes nothing when already full or out of range', () => {
    expect(pickupEmbers(3, { x: 0, y: 0 }, groundEmbers, 24, 3)).toEqual({
      carried: 3,
      taken: [],
    });
    expect(pickupEmbers(0, { x: 500, y: 500 }, groundEmbers, 24, 3)).toEqual({
      carried: 0,
      taken: [],
    });
  });

  it('does not mutate the ground list', () => {
    pickupEmbers(0, { x: 0, y: 0 }, groundEmbers, 24, 3);

    expect(groundEmbers).toHaveLength(4);
  });
});

describe('depositEmbers', () => {
  it('heals five per carried ember at the fire and empties the carry', () => {
    const result = depositEmbers(3, CAMPSITE.fire, CAMPSITE.fire, 40, 5, 80, 100);

    expect(result).toEqual({ carried: 0, fireHp: 95 });
  });

  it('clamps the heal at the fire maximum', () => {
    expect(depositEmbers(3, CAMPSITE.fire, CAMPSITE.fire, 40, 5, 98, 100)).toEqual({
      carried: 0,
      fireHp: 100,
    });
  });

  it('consumes the embers at full fire without overhealing', () => {
    expect(depositEmbers(2, CAMPSITE.fire, CAMPSITE.fire, 40, 5, 100, 100)).toEqual({
      carried: 0,
      fireHp: 100,
    });
  });

  it('does nothing away from the fire or with empty hands', () => {
    const away = { x: CAMPSITE.fire.x + 100, y: CAMPSITE.fire.y + 100 };

    expect(depositEmbers(2, away, CAMPSITE.fire, 40, 5, 80, 100)).toEqual({
      carried: 2,
      fireHp: 80,
    });
    expect(depositEmbers(0, CAMPSITE.fire, CAMPSITE.fire, 40, 5, 80, 100)).toEqual({
      carried: 0,
      fireHp: 80,
    });
  });
});

describe('ember world wiring', () => {
  it('drops every carried ember when a report downs the carrier', () => {
    const world = createWorld(createRng(1));
    const state = ensurePlayer(world, 'p1');
    state.embers = 2;

    const position = applyReport(
      world,
      { x: 640, y: 300 },
      {
        playerId: 'p1',
        x: 640,
        y: 300,
        hp: 0,
        downed: true,
      },
    );

    expect(state.embers).toBe(0);
    expect(world.droppedEmbers).toHaveLength(2);
    for (const ember of world.droppedEmbers) {
      expect(ember.x).toBe(position.x);
      expect(ember.y).toBe(position.y);
    }
  });

  it('does not drop again while the same player stays downed', () => {
    const world = createWorld(createRng(1));
    const state = ensurePlayer(world, 'p1');
    state.embers = 2;

    const downedReport = {
      playerId: 'p1',
      x: 640,
      y: 300,
      hp: 0,
      downed: true,
    };
    applyReport(world, { x: 640, y: 300 }, downedReport);
    const afterFirst = world.droppedEmbers.length;

    applyReport(world, { x: 640, y: 300 }, downedReport);

    expect(world.droppedEmbers).toHaveLength(afterFirst);
  });

  it('picks up and auto-deposits during a legal report', () => {
    const world = createWorld(createRng(1));
    const state = ensurePlayer(world, 'p1');
    world.fireHp = 90;
    world.droppedEmbers = [ground(1, CAMPSITE.fire.x + 10, CAMPSITE.fire.y)];

    applyReport(
      world,
      { x: 640, y: 300 },
      {
        playerId: 'p1',
        x: CAMPSITE.fire.x + 5,
        y: CAMPSITE.fire.y,
        hp: MAX_HP,
        downed: false,
      },
    );

    expect(world.droppedEmbers).toEqual([]);
    expect(state.embers).toBe(0);
    expect(world.fireHp).toBe(95);
  });

  it('does not pick up for a downed player', () => {
    const world = createWorld(createRng(1));
    ensurePlayer(world, 'p1');
    world.droppedEmbers = [ground(1, 640, 300)];

    applyReport(
      world,
      { x: 640, y: 300 },
      {
        playerId: 'p1',
        x: 640,
        y: 300,
        hp: 0,
        downed: true,
      },
    );

    expect(world.droppedEmbers).toHaveLength(1);
  });
});
