import { describe, expect, it } from 'vitest';

import { CARDS } from '@emberfall/content';
import { createRng, seedFromString, type CardDefinition, type Loadout } from '@emberfall/shared';

import { buildOffer, pickFromOffer } from '../../server/src/sim/loadout.ts';
import {
  createWorld,
  ensurePlayer,
  spawnEnemy,
  spendPulse,
  startCombat,
  stepWorld,
} from '../../server/src/sim/world.ts';

const ROOM_SEED = seedFromString('ROOM');

/** A mid-run loadout: one card from each of two tags, below every cap. */
const STARTING_LOADOUT: Loadout = { sharpened_embers: 1, night_eyes: 1 };

function cardFor(cardId: string): CardDefinition {
  const card = CARDS.find((entry) => entry.id === cardId);
  if (card === undefined) {
    throw new Error(`Unknown card ${cardId}`);
  }
  return card;
}

/** Offer entries with the tag and the stacks the player already owns. */
function describeOffer(loadout: Loadout, offer: readonly string[]) {
  return offer.map((cardId) => ({
    cardId,
    tag: cardFor(cardId).tag,
    stacks: loadout[cardId] ?? 0,
  }));
}

describe('same-seed card offers (AC-13)', () => {
  it('reproduces the offer and the follow-up offer for the same room seed', () => {
    const firstRandom = createRng(ROOM_SEED);
    const secondRandom = createRng(ROOM_SEED);

    const firstOffer = buildOffer(CARDS, STARTING_LOADOUT, firstRandom);
    const secondOffer = buildOffer(CARDS, STARTING_LOADOUT, secondRandom);

    expect(firstOffer).toHaveLength(3);
    expect(describeOffer(STARTING_LOADOUT, firstOffer)).toEqual(
      describeOffer(STARTING_LOADOUT, secondOffer),
    );

    const firstPick = pickFromOffer(CARDS, STARTING_LOADOUT, firstOffer, firstOffer[0] ?? '');
    const secondPick = pickFromOffer(CARDS, STARTING_LOADOUT, secondOffer, secondOffer[0] ?? '');
    expect(firstPick.ok).toBe(true);
    expect(secondPick.ok).toBe(true);
    if (!firstPick.ok || !secondPick.ok) {
      throw new Error('The first offer entry must be pickable');
    }
    expect(firstPick.loadout).toEqual(secondPick.loadout);

    // The RNG streams stay in step after a pick, so the next dawn matches too.
    const firstFollowUp = buildOffer(CARDS, firstPick.loadout, firstRandom);
    const secondFollowUp = buildOffer(CARDS, secondPick.loadout, secondRandom);
    expect(describeOffer(firstPick.loadout, firstFollowUp)).toEqual(
      describeOffer(secondPick.loadout, secondFollowUp),
    );
  });

  it('is deterministic per seed while different seeds can diverge', () => {
    const distinct = new Set<string>();

    for (let seed = 1; seed <= 8; seed += 1) {
      const first = buildOffer(CARDS, {}, createRng(seed));
      const second = buildOffer(CARDS, {}, createRng(seed));
      expect(first).toEqual(second);
      distinct.add(first.join(','));
    }

    // Not a claim about any particular pair, only that the seed reaches the offer.
    expect(distinct.size).toBeGreaterThan(1);
  });
});

type World = ReturnType<typeof createWorld>;

/** Two players at fixed positions, identical for both seeded worlds. */
const ROSTER = [
  { id: 'p1', x: 640, y: 440 },
  { id: 'p2', x: 900, y: 300 },
] as const;

function seededWorld(seed: number): World {
  const world = createWorld(createRng(seed));
  for (const player of ROSTER) {
    ensurePlayer(world, player.id);
  }
  startCombat(world, ROSTER);
  return world;
}

function enemySnapshot(world: World) {
  return world.enemies.map(({ id, kind, x, y, hp }) => ({ id, kind, x, y, hp }));
}

function drainQueue(world: World) {
  const spawned: ({ id: number; kind: number; x: number; y: number } | null)[] = [];
  for (const kind of world.spawnQueue.splice(0)) {
    const enemy = spawnEnemy(world, kind, ROSTER);
    spawned.push(
      enemy === null ? null : { id: enemy.id, kind: enemy.kind, x: enemy.x, y: enemy.y },
    );
  }
  return spawned;
}

describe('same-seed spawn picks (AC-13)', () => {
  it('produces the same opening pack, pulse queue, and coordinates', () => {
    const first = seededWorld(ROOM_SEED);
    const second = seededWorld(ROOM_SEED);

    expect(enemySnapshot(first)).toEqual(enemySnapshot(second));
    expect(first.enemies).toHaveLength(6);

    // Night three has a non-empty pulse budget, so the kind draw is exercised.
    first.night = 3;
    second.night = 3;
    spendPulse(first, ROSTER);
    spendPulse(second, ROSTER);

    expect(first.spawnQueue).toEqual(second.spawnQueue);
    expect(first.carriedPoints).toBe(second.carriedPoints);
    expect(first.spawnQueue.length).toBeGreaterThan(0);

    expect(drainQueue(first)).toEqual(drainQueue(second));
    expect(first.nextEnemyId).toBe(second.nextEnemyId);

    // Same tick, same roster: movement and positions stay in lockstep.
    for (let tick = 0; tick < 4; tick += 1) {
      const nowMs = 1_000 + tick * 50;
      stepWorld(first, ROSTER, nowMs, 50);
      stepWorld(second, ROSTER, nowMs, 50);
      expect(enemySnapshot(first)).toEqual(enemySnapshot(second));
    }
  });
});
