/**
 * Client-owned HP (GDD §16). The server only tells us about contacts and its
 * view of our HP; damage applies locally, and snapshots may only ever confirm
 * damage we already have. Snapshots never resurrect: only the server's revive
 * event (an ally's channel) or dawn restores a downed avatar.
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
 * Adopts the server's view. During the night HP only ratchets down, and a
 * downed state is permanent until dawn; at dawn the server may revive us, which
 * is the one time its HP is authoritative upward. Both paths clamp to the
 * current loadout's max HP.
 */
export function adoptServerHealth(
  state: HealthState,
  hp: number,
  downed: boolean,
  maxHp: number,
  allowRevive: boolean,
): HealthState {
  const serverHp = Math.max(0, Math.min(hp, wellFormedMax(maxHp)));

  if (allowRevive && !downed) {
    const revived = serverHp > 0;
    if (revived === !state.downed && serverHp === state.hp) {
      return state;
    }
    return { hp: serverHp, downed: !revived };
  }

  const nextHp = Math.min(state.hp, serverHp);
  const nextDowned = state.downed || downed || nextHp === 0;

  if (nextHp === state.hp && nextDowned === state.downed) {
    return state;
  }

  return { hp: nextHp, downed: nextDowned };
}

/**
 * Adds one frame of light regeneration, capped at `maxHp`. It never revives:
 * a downed avatar stays down until an ally's revive or dawn.
 */
export function stepRegen(
  state: HealthState,
  ratePerSecond: number,
  deltaMs: number,
  maxHp: number,
): HealthState {
  if (state.downed || ratePerSecond <= 0 || deltaMs <= 0) {
    return state;
  }
  const cap = wellFormedMax(maxHp);
  const hp = Math.min(cap, state.hp + (ratePerSecond * deltaMs) / 1000);
  if (hp === state.hp) {
    return state;
  }
  return { hp, downed: false };
}

/**
 * The one force-up: the server's `revived` event (or dawn) restores at least
 * one HP and clears downed, clamped to the current loadout's max HP.
 */
export function reviveAt(state: HealthState, hp: number, maxHp: number): HealthState {
  const cap = wellFormedMax(maxHp);
  const requested = Number.isFinite(hp) ? hp : cap;
  const next = Math.max(1, Math.min(requested, cap));
  if (!state.downed && state.hp === next) {
    return state;
  }
  return { hp: next, downed: false };
}

function wellFormedMax(maxHp: number): number {
  return Number.isFinite(maxHp) && maxHp > 0 ? maxHp : BASE_MAX_HP;
}
