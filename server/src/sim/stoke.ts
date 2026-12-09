/**
 * Fire stoke sessions and dawn-flare charge settlement.
 *
 * The fire's channel is shared by every stoker in the room; the tick-owned wall
 * clock is only a receipt fallback for starved 20 Hz loops.
 */
import { BRUTE, CINDER, SHADE, SPITTER, STOKE, SWARMLING } from '@emberfall/content';
import { NIGHT_PHASE } from '@emberfall/shared';

import { arenaOf, clamp, distanceSquared, endRun, isTargetable } from './world-helpers.ts';
import type { PlayerCombatState, StokeRejection, WorldState } from './world-types.ts';

/** Closes the fire's one channel so the next session bills from zero. */
export function closeStokeChannel(world: WorldState): void {
  world.stokeChannelStartMs = null;
  world.stokeChannelReceiptMs = null;
  world.stokeChannelGranted = 0;
}

/**
 * Credits an earned session against the fire's one shared channel. A second
 * stoker can only claim what the first has not already earned in this window;
 * repeated calls on a closed session do nothing.
 */
function creditStoke(
  world: WorldState,
  playerId: string,
  state: PlayerCombatState,
  requested: number,
): void {
  if (state.stokeStartMs === null) {
    return;
  }
  const channelStartMs = world.stokeChannelStartMs;
  const channelReceiptMs = world.stokeChannelReceiptMs;
  // The tick-owned wall clock covers starved 20 Hz loops; the sim clock keeps
  // fixed-step fixtures (which advance simTimeMs, never the wall clock) useful.
  const simElapsedMs = channelStartMs === null ? 0 : Math.max(0, world.simTimeMs - channelStartMs);
  const receiptElapsedMs =
    channelReceiptMs === null ? 0 : Math.max(0, world.wallClockMs - channelReceiptMs);
  const elapsed = Math.max(simElapsedMs, receiptElapsedMs);
  const ceiling = clamp(
    Math.floor((elapsed / STOKE.chargeMs) * STOKE.maxCharge),
    0,
    STOKE.maxCharge,
  );
  const remaining = STOKE.maxCharge - world.flareCharge;
  const allowance = clamp(ceiling - world.stokeChannelGranted, 0, remaining);
  const granted = clamp(Math.min(requested, allowance), 0, remaining);

  world.stokeChannelGranted += granted;
  world.flareCharge += granted;
  if (granted > 0) {
    world.flareLastStokerId = playerId;
  }
  state.stokeStartMs = null;

  const anyOpen = [...world.players.values()].some((player) => player.stokeStartMs !== null);
  if (!anyOpen) {
    closeStokeChannel(world);
  }
}

/** Opens a stoke session, or silently keeps the original one if already open. */
export function startStoke(world: WorldState, playerId: string): StokeRejection | null {
  if (world.ended) {
    return 'ended';
  }
  if (world.paused) {
    return 'paused';
  }
  if (!world.started || world.phase !== NIGHT_PHASE.night) {
    return 'phase';
  }
  const state = world.players.get(playerId);
  if (state === undefined || !isTargetable(state)) {
    return 'downed';
  }
  if (world.fireHp <= 0) {
    return 'fire';
  }
  const range = STOKE.rangePx + STOKE.rangeTolerancePx;
  if (distanceSquared(state.lastPosition, arenaOf(world).fire) > range * range) {
    return 'range';
  }
  if (state.stokeStartMs === null) {
    state.stokeStartMs = world.simTimeMs;
    if (world.stokeChannelStartMs === null) {
      world.stokeChannelStartMs = world.simTimeMs;
      // A room is created between ticks, so `wallClockMs` is still 0 here. Store
      // null instead: subtracting 0 would read as 1970 and saturate the ceiling.
      // The first tick backfills the receipt from the real clock.
      world.stokeChannelReceiptMs = world.wallClockMs > 0 ? world.wallClockMs : null;
      world.stokeChannelGranted = 0;
    }
  }
  return null;
}

/** Closes a session with the client's requested charge, limited by elapsed time. */
export function stopStoke(
  world: WorldState,
  playerId: string,
  charge: number,
): StokeRejection | null {
  const state = world.players.get(playerId);
  if (state === undefined || state.stokeStartMs === null) {
    return 'not_stoking';
  }
  creditStoke(world, playerId, state, charge);
  return null;
}

/** Closes a session using the server clock alone, e.g. on down or disconnect. */
export function settleStoke(world: WorldState, state: PlayerCombatState): void {
  for (const [playerId, candidate] of world.players) {
    if (candidate === state) {
      creditStoke(world, playerId, state, STOKE.maxCharge);
      return;
    }
  }
}

/**
 * Closes every open session whose channel can no longer legally continue,
 * crediting only the part already earned. Eligibility mirrors {@link startStoke}.
 */
export function settleIneligibleStoke(world: WorldState): void {
  const fire = arenaOf(world).fire;
  const range = STOKE.rangePx + STOKE.rangeTolerancePx;
  const rangeSquared = range * range;
  const ineligible =
    world.ended ||
    world.paused ||
    !world.started ||
    world.phase !== NIGHT_PHASE.night ||
    world.fireHp <= 0;

  for (const state of world.players.values()) {
    if (state.stokeStartMs === null) {
      continue;
    }
    if (
      ineligible ||
      !isTargetable(state) ||
      distanceSquared(state.lastPosition, fire) > rangeSquared
    ) {
      settleStoke(world, state);
    }
  }
}

/** Charge band that decides which enemy kinds the dawn flare removes. */
export function flareTier(charge: number): number {
  if (charge < STOKE.clearsShadeCharge) {
    return 0;
  }
  if (charge < STOKE.clearsBruteCharge) {
    return 1;
  }
  return 2;
}

/** Enemy kinds a flare of this tier clears, in ascending kind order. */
export function kindsClearedByTier(tier: number): readonly number[] {
  if (tier === 0) {
    return [SWARMLING.kind, SPITTER.kind];
  }
  if (tier === 1) {
    return [SHADE.kind, SWARMLING.kind, CINDER.kind, SPITTER.kind];
  }
  return [SHADE.kind, SWARMLING.kind, CINDER.kind, SPITTER.kind, BRUTE.kind];
}

/**
 * Applies damage to the fire, clamped at zero. A dead fire ends the run with
 * defeat immediately. Returns the damage actually applied.
 */
export function damageFire(world: WorldState, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 0;
  }

  const applied = Math.min(amount, Math.max(world.fireHp, 0));
  world.fireHp -= applied;
  if (world.fireHp <= 0) {
    world.fireHp = 0;
    for (const state of world.players.values()) {
      settleStoke(world, state);
    }
    endRun(world);
  }
  return applied;
}
