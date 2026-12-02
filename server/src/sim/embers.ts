/**
 * Ember drops, pickup, and deposit rules.
 *
 * Pure functions only: the world owns the ground list and the per-player carry
 * count, and passes them in so every rule can be tested without a tick.
 */
import { EMBER, SWARMLING } from '@emberfall/content';
import type { Vec2 } from '@emberfall/shared';

/** One ember lying on the ground, waiting for a carrier. */
export interface GroundEmber {
  id: number;
  x: number;
  y: number;
}

/** The weighted pity a kill contributes; only Swarmlings count as half. */
export function emberWeightForKill(kind: number): number {
  return kind === SWARMLING.kind ? EMBER.swarmlingKillWeight : 1;
}

/**
 * Adds one kill's weight to the pity counter and returns how many embers the
 * kill earns. The threshold tightens to three kills while the fire is below
 * `lowFirePercent`; every threshold crossed drops one ember.
 */
export function awardKillEmbers(
  pity: number,
  weight: number,
  fireHp: number,
  fireMaxHp: number,
): { pity: number; drops: number } {
  const threshold =
    fireHp < fireMaxHp * EMBER.lowFirePercent ? EMBER.pityKillsLowFire : EMBER.pityKills;

  let next = pity + weight;
  let drops = 0;
  while (next >= threshold) {
    next -= threshold;
    drops += 1;
  }

  return { pity: Math.max(0, next), drops };
}

/**
 * Takes the nearest embers within `radius`, up to the carry cap. Returns the
 * new carry count and the ids to remove; the caller mutates the ground list.
 */
export function pickupEmbers(
  carried: number,
  position: Vec2,
  ground: readonly GroundEmber[],
  radius: number,
  cap: number,
): { carried: number; taken: readonly number[] } {
  const room = cap - carried;
  if (room <= 0) {
    return { carried, taken: [] };
  }

  const nearby = ground
    .filter((ember) => Math.hypot(ember.x - position.x, ember.y - position.y) <= radius)
    .sort((a, b) => {
      const distance =
        Math.hypot(a.x - position.x, a.y - position.y) -
        Math.hypot(b.x - position.x, b.y - position.y);
      return distance === 0 ? a.id - b.id : distance;
    });

  const taken = nearby.slice(0, room).map((ember) => ember.id);
  return { carried: carried + taken.length, taken };
}

/**
 * Consumes every carried ember when standing at the fire and heals each one,
 * clamped at the fire maximum. Full fire still consumes the carry.
 */
export function depositEmbers(
  carried: number,
  position: Vec2,
  fire: Vec2,
  radius: number,
  healPerEmber: number,
  fireHp: number,
  fireMaxHp: number,
): { carried: number; fireHp: number } {
  if (carried <= 0 || Math.hypot(position.x - fire.x, position.y - fire.y) > radius) {
    return { carried, fireHp };
  }

  return {
    carried: 0,
    fireHp: Math.min(fireMaxHp, fireHp + carried * healPerEmber),
  };
}
