/**
 * Client-owned HP (GDD §16). The server only tells us about contacts and its
 * view of our HP; damage applies locally, and snapshots may only ever confirm
 * damage we already have — never heal or resurrect.
 */
import { BASE_MAX_HP } from '@emberfall/shared';

export interface HealthState {
  readonly hp: number;
  readonly downed: boolean;
}

export interface ContactPoint {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
}

export const FULL_HEALTH: HealthState = Object.freeze({
  hp: BASE_MAX_HP,
  downed: false,
});

/** A contact lands when the bodies touch: distance ≤ contact radius + own radius. */
export function isContactHit(
  position: { x: number; y: number },
  contact: ContactPoint,
  playerRadiusPx: number,
): boolean {
  const reach = contact.radius + playerRadiusPx;
  const dx = position.x - contact.x;
  const dy = position.y - contact.y;
  return dx * dx + dy * dy <= reach * reach;
}

/** Applies damage once; a downed player stays at zero. */
export function applyDamage(state: HealthState, damage: number): HealthState {
  if (state.downed) {
    return state;
  }

  const hp = Math.max(0, state.hp - Math.max(0, damage));
  if (hp === state.hp) {
    return state;
  }

  return { hp, downed: hp === 0 };
}

/** Applies a server contact only when it is actually within reach. */
export function applyContact(
  state: HealthState,
  position: { x: number; y: number },
  contact: ContactPoint,
  playerRadiusPx: number,
): HealthState {
  if (!isContactHit(position, contact, playerRadiusPx)) {
    return state;
  }
  return applyDamage(state, contact.damage);
}

/**
 * Adopts the server's view: HP only ratchets down, and a downed state is
 * permanent for the rest of the run.
 */
export function adoptServerHealth(state: HealthState, hp: number, downed: boolean): HealthState {
  const serverHp = Math.max(0, hp);
  const nextHp = Math.min(state.hp, serverHp);
  const nextDowned = state.downed || downed || nextHp === 0;

  if (nextHp === state.hp && nextDowned === state.downed) {
    return state;
  }

  return { hp: nextHp, downed: nextDowned };
}
