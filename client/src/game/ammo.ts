/**
 * The local pistol magazine: a pure state machine the game steps every frame.
 *
 * The magazine is client-owned like the rest of the avatar (GDD §16); the server
 * only checks shot cadence, so a reload can never be cancelled by the network.
 * `magazineSize` and `reloadStartedAtMs` ride along in the state so callers can
 * refill and report progress without a second source of truth.
 */
import { PISTOL } from '@emberfall/content';

export interface AmmoState {
  readonly rounds: number;
  readonly reloading: boolean;
  readonly reloadEndsAtMs: number;
  /** Needed to turn `reloadEndsAtMs` into a 0..1 progress ratio. */
  readonly reloadStartedAtMs: number;
  readonly magazineSize: number;
}

/** Reloads inside the light finish 20% faster (FR-8). */
export const IN_LIGHT_RELOAD_MULTIPLIER = 0.8;

export function createAmmo(magazineSize: number): AmmoState {
  const size = Math.max(1, Math.floor(magazineSize));
  return {
    rounds: size,
    reloading: false,
    reloadEndsAtMs: 0,
    reloadStartedAtMs: 0,
    magazineSize: size,
  };
}

/** Rounds remain and no unelapsed reload blocks the trigger. */
export function canFire(ammo: AmmoState, nowMs: number): boolean {
  if (ammo.rounds <= 0) {
    return false;
  }
  return !ammo.reloading || nowMs >= ammo.reloadEndsAtMs;
}

/**
 * Spends one round. The last round starts the auto-reload immediately so the
 * player never has to press anything; `reloadMs` is already discounted for
 * being inside the light.
 */
export function consumeRound(ammo: AmmoState, nowMs: number, reloadMs: number): AmmoState {
  if (!canFire(ammo, nowMs)) {
    return ammo;
  }
  const rounds = ammo.rounds - 1;
  if (rounds > 0) {
    return { ...ammo, rounds };
  }
  const durationMs = Math.max(0, reloadMs);
  return {
    ...ammo,
    rounds: 0,
    reloading: true,
    reloadStartedAtMs: nowMs,
    reloadEndsAtMs: nowMs + durationMs,
  };
}

/** Completes a finished reload; an unfinished one is left untouched. */
export function stepAmmo(ammo: AmmoState, nowMs: number): AmmoState {
  if (!ammo.reloading || nowMs < ammo.reloadEndsAtMs) {
    return ammo;
  }
  return {
    ...ammo,
    rounds: ammo.magazineSize,
    reloading: false,
    reloadEndsAtMs: 0,
    reloadStartedAtMs: 0,
  };
}

/** 0..1 through the current reload, 0 when the magazine is ready. */
export function reloadProgress(ammo: AmmoState, nowMs: number): number {
  if (!ammo.reloading) {
    return 0;
  }
  const durationMs = ammo.reloadEndsAtMs - ammo.reloadStartedAtMs;
  if (durationMs <= 0) {
    return 1;
  }
  const elapsedMs = nowMs - ammo.reloadStartedAtMs;
  return Math.max(0, Math.min(1, elapsedMs / durationMs));
}

/** Stops a reload without refilling; downing or dawn invalidates it (FR-8). */
export function cancelReload(ammo: AmmoState): AmmoState {
  if (!ammo.reloading) {
    return ammo;
  }
  return { ...ammo, reloading: false, reloadEndsAtMs: 0, reloadStartedAtMs: 0 };
}

/** Back to a full magazine without a wait; used on revive and room start. */
export function resetAmmo(ammo: AmmoState): AmmoState {
  return createAmmo(ammo.magazineSize);
}

export function reloadDurationMs(inLight: boolean): number {
  return inLight ? PISTOL.reloadMs * IN_LIGHT_RELOAD_MULTIPLIER : PISTOL.reloadMs;
}
