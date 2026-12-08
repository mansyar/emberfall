/**
 * Client-owned HP (GDD §16). The server only tells us about contacts and its
 * view of our HP; damage applies locally, and snapshots may only ever confirm
 * damage we already have. Snapshots never resurrect: only the server's revive
 * event (an ally's channel) or dawn restores a downed avatar.
 */
import { BASE_MAX_HP, type PlayerStats } from '@emberfall/shared';

/** Kind Hands overshield lifetime; refreshed on every qualifying revive. */
export const SHIELD_DURATION_MS = 5000;

/** Shared Warmth's ally aura reach. */
export const AURA_RADIUS_PX = 80;
/** HP/s granted to a living ally inside another player's aura. */
export const AURA_HEAL_PER_SECOND = 1;

export interface HealthState {
  readonly hp: number;
  readonly downed: boolean;
  /** Absorption remaining before HP takes damage; absent on base health. */
  readonly shield?: number;
  /** Milliseconds until any remaining shield expires. */
  readonly shieldRemainingMs?: number;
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

  const incoming = Math.max(0, damage);
  const shield = state.shield ?? 0;
  if (shield > 0) {
    const absorbed = Math.min(shield, incoming);
    const shieldLeft = shield - absorbed;
    const through = incoming - absorbed;
    if (through <= 0) {
      return shieldLeft === shield
        ? state
        : { ...state, shield: shieldLeft, shieldRemainingMs: state.shieldRemainingMs ?? 0 };
    }
    const hp = Math.max(0, state.hp - through);
    return { hp, downed: hp === 0, shield: 0, shieldRemainingMs: 0 };
  }

  const hp = Math.max(0, state.hp - incoming);
  if (hp === state.hp) {
    return state;
  }

  return { hp, downed: hp === 0 };
}

/** Grants or refreshes a Kind Hands overshield, capped at 25% of max HP. */
export function grantShield(
  state: HealthState,
  amount: number,
  maxHp: number,
  durationMs: number = SHIELD_DURATION_MS,
): HealthState {
  if (state.downed || !Number.isFinite(amount) || amount <= 0) {
    return state;
  }
  const cap = Math.floor(wellFormedMax(maxHp) * 0.25);
  const shield = cap > 0 ? Math.min(amount, cap) : amount;
  if (shield <= 0) {
    return state;
  }
  return {
    ...state,
    shield,
    shieldRemainingMs: Number.isFinite(durationMs) ? Math.max(0, durationMs) : SHIELD_DURATION_MS,
  };
}

/** Flat heal from a confirmed Dawn Bell pulse, capped at current max HP. */
export function healBy(state: HealthState, amount: number, maxHp: number): HealthState {
  if (state.downed || !Number.isFinite(amount) || amount <= 0) {
    return state;
  }
  const hp = Math.min(wellFormedMax(maxHp), state.hp + amount);
  if (hp === state.hp) {
    return state;
  }
  return { ...state, hp, downed: false };
}

/** Counts down the shield; an expired or empty shield is cleared completely. */
export function stepShield(state: HealthState, deltaMs: number): HealthState {
  const shield = state.shield ?? 0;
  if (shield <= 0 || state.downed) {
    return shield === 0 && state.shieldRemainingMs === undefined ? state : clearShield(state);
  }
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
    return state;
  }
  const remainingMs = Math.max(0, (state.shieldRemainingMs ?? 0) - deltaMs);
  if (remainingMs <= 0) {
    return clearShield(state);
  }
  return { ...state, shieldRemainingMs: remainingMs };
}

/** Drops all absorption without touching HP. */
export function clearShield(state: HealthState): HealthState {
  if ((state.shield ?? 0) === 0 && state.shieldRemainingMs === undefined) {
    return state;
  }
  return { ...state, shield: 0, shieldRemainingMs: 0 };
}

/** Keeps an overshield within the cap after Ember Pact lowers max HP. */
export function clampShield(state: HealthState, maxHp: number): HealthState {
  const shield = state.shield ?? 0;
  if (shield <= 0) {
    return state;
  }
  const cap = Math.floor(wellFormedMax(maxHp) * 0.25);
  if (shield <= cap) {
    return state;
  }
  return { ...state, shield: cap };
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
    return { ...state, hp: serverHp, downed: !revived };
  }

  const nextHp = Math.min(state.hp, serverHp);
  const nextDowned = state.downed || downed || nextHp === 0;

  if (nextHp === state.hp && nextDowned === state.downed) {
    return state;
  }

  return { ...state, hp: nextHp, downed: nextDowned };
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
  return { ...state, hp, downed: false };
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

/**
 * Continuous regeneration that ignores the light and the combat delay:
 * the holder's own Shared Warmth plus one HP/s per distinct living ally
 * carrying an aura inside the reach. Snapshot lag cannot stack one ally twice.
 */
export function auraRegenPerSecond(
  stats: Pick<PlayerStats, 'selfRegenAnywherePerSecond' | 'auraRadiusPx'>,
  players: readonly {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly downed: boolean;
    readonly aura?: boolean;
  }[],
  selfId: string,
  position: { readonly x: number; readonly y: number },
): number {
  let ratePerSecond = Number.isFinite(stats.selfRegenAnywherePerSecond)
    ? Math.max(0, stats.selfRegenAnywherePerSecond)
    : 0;
  const radius =
    Number.isFinite(stats.auraRadiusPx) && stats.auraRadiusPx > 0
      ? stats.auraRadiusPx
      : AURA_RADIUS_PX;
  const counted = new Set<string>();
  for (const player of players) {
    if (player.id === selfId || player.downed || player.aura !== true || counted.has(player.id)) {
      continue;
    }
    counted.add(player.id);
    if (Math.hypot(player.x - position.x, player.y - position.y) <= radius) {
      ratePerSecond += AURA_HEAL_PER_SECOND;
    }
  }
  return ratePerSecond;
}

function wellFormedMax(maxHp: number): number {
  return Number.isFinite(maxHp) && maxHp > 0 ? maxHp : BASE_MAX_HP;
}
