/**
 * The local magazine: a pure state machine the game steps every frame.
 *
 * The magazine is client-owned like the rest of the avatar (GDD §16); the server
 * only checks shot cadence, so a reload can never be cancelled by the network.
 * `magazineSize`, `reloadMs`, and `weaponId` ride along in the state so callers
 * can refill, report progress, and swap weapons without a second source of truth.
 */

export interface AmmoState {
  readonly rounds: number;
  readonly reloading: boolean;
  readonly reloadEndsAtMs: number;
  /** Needed to turn `reloadEndsAtMs` into a 0..1 progress ratio. */
  readonly reloadStartedAtMs: number;
  readonly magazineSize: number;
  /** The weapon this magazine belongs to; a change means a clean refill. */
  readonly weaponId: string;
}

/** Reloads inside the light finish 20% faster (FR-8). */
export const IN_LIGHT_RELOAD_MULTIPLIER = 0.8;

export function createAmmo(magazineSize: number, weaponId = 'ember_pistol'): AmmoState {
  // A pulse weapon has no magazine: zero stays zero so the HUD can hide the
  // ammo count instead of inventing one round that can never be spent.
  const size = Math.max(0, Math.floor(magazineSize));
  return {
    rounds: size,
    reloading: false,
    reloadEndsAtMs: 0,
    reloadStartedAtMs: 0,
    magazineSize: size,
    weaponId,
  };
}

/** Cooldown weapons (Dawn Bell) carry no magazine and never reload. */
export function isCooldownWeapon(ammo: Pick<AmmoState, 'magazineSize'>): boolean {
  return ammo.magazineSize <= 0;
}

/** Rounds remain and no unelapsed reload blocks the trigger. */
export function canFire(ammo: AmmoState, nowMs: number): boolean {
  if (isCooldownWeapon(ammo)) {
    return true;
  }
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
  if (isCooldownWeapon(ammo) || !canFire(ammo, nowMs)) {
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
  return createAmmo(ammo.magazineSize, ammo.weaponId);
}

/**
 * Equips a weapon's magazine. A real swap refills instantly and drops any
 * reload in progress; re-applying the same weapon is a no-op so a redundant
 * snapshot cannot erase a half-spent magazine.
 */
export function equipWeapon(
  ammo: AmmoState,
  weapon: { readonly id: string; readonly magazineSize: number },
): AmmoState {
  if (ammo.weaponId === weapon.id && ammo.magazineSize === weapon.magazineSize) {
    return ammo;
  }
  return createAmmo(weapon.magazineSize, weapon.id);
}

/** The equipped weapon's reload time, discounted inside the light. */
export function reloadDurationMs(inLight: boolean, reloadMs: number): number {
  const baseMs = Math.max(0, reloadMs);
  return inLight ? baseMs * IN_LIGHT_RELOAD_MULTIPLIER : baseMs;
}

/** Cooldown between shots, in ms, after card and inside-light bonuses. */
export function fireCooldownMs(fireRatePerSecond: number): number {
  return fireRatePerSecond > 0 ? 1000 / fireRatePerSecond : Number.POSITIVE_INFINITY;
}

/** Remaining cooldown and its 0..1 progress, for the Dawn Bell HUD bar. */
export function cooldownStatus(
  nowMs: number,
  nextFireAtMs: number,
  fireRatePerSecond: number,
): { readonly remainingMs: number; readonly totalMs: number; readonly progress: number } {
  const totalMs = fireCooldownMs(fireRatePerSecond);
  const remainingMs = Math.max(0, nextFireAtMs - nowMs);
  const progress =
    Number.isFinite(totalMs) && totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  return { remainingMs, totalMs, progress };
}
