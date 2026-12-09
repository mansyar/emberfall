/**
 * Bleedout, revive grants, and defeat evaluation.
 *
 * Sim clocks only: no wall clock and no sockets, so the rules are directly
 * testable and deterministic for a given tick sequence.
 */
import { CARDS, REVIVE } from '@emberfall/content';
import { NIGHT_PHASE } from '@emberfall/shared';

import { statsFor } from './loadout.ts';
import {
  REVIVE_STALE_REPORT_GRACE_MS,
  arenaOf,
  distanceSquared,
  endRun,
  isTargetable,
  presetSettingsFor,
} from './world-helpers.ts';
import type { ChaseablePlayer, ReviveOutcome, WorldState } from './world-types.ts';

/**
 * Drains every downed player's bleedout for one night tick. A wisp beside the
 * fire drains at `revive.lightDrainFactor`, one out in the dark at full speed.
 * Clamping at zero leaves `downed` untouched: an expired player still counts as
 * down for the wipe and spectates until dawn.
 */
export function tickBleedout(
  world: WorldState,
  players: Iterable<ChaseablePlayer>,
  dtMs: number,
): void {
  const fire = arenaOf(world).fire;
  const lightRadiusSquared = world.lightRadius * world.lightRadius;

  for (const player of players) {
    const state = world.players.get(player.id);
    if (state === undefined || !state.downed || state.bleedoutMs <= 0) {
      continue;
    }

    const insideLight = distanceSquared(player, fire) <= lightRadiusSquared;
    const factor = insideLight ? world.revive.lightDrainFactor : 1;
    state.bleedoutMs = Math.max(0, Math.round(state.bleedoutMs - dtMs * factor));
  }
}

/**
 * Validates one revive intent against the live room and grants it when every
 * server rule holds. Checks run in a fixed order so a refusal is deterministic:
 * the requester must be alive, not the target, and be a real target; the target
 * must be downed and unexpired; the run must be in a live night; and the two
 * positions must be within `rangePx + rangeTolerancePx`. A grant sets the
 * target to the run's revive percentage and counts the revive once.
 */
export function revivePlayer(
  world: WorldState,
  requesterId: string,
  targetId: string,
  positions: ReadonlyMap<string, { readonly x: number; readonly y: number }>,
): ReviveOutcome {
  const requester = world.players.get(requesterId);
  if (requester === undefined || !isTargetable(requester)) {
    return { ok: false, reason: 'alive' };
  }
  if (targetId === requesterId) {
    return { ok: false, reason: 'self' };
  }
  const target = world.players.get(targetId);
  if (target === undefined) {
    return { ok: false, reason: 'no_target' };
  }
  if (!target.downed) {
    return { ok: false, reason: 'target_alive' };
  }
  if (target.bleedoutMs <= 0) {
    return { ok: false, reason: 'expired' };
  }
  if (world.ended || world.phase !== NIGHT_PHASE.night) {
    return { ok: false, reason: 'phase' };
  }

  const from = positions.get(requesterId);
  const to = positions.get(targetId);
  if (from === undefined || to === undefined) {
    return { ok: false, reason: 'range' };
  }
  if (
    Math.hypot(from.x - to.x, from.y - to.y) >
    world.revive.rangePx + world.revive.rangeTolerancePx
  ) {
    return { ok: false, reason: 'range' };
  }

  const targetStats = statsFor(target.loadout, CARDS, target.weaponId);
  const requesterStats = statsFor(requester.loadout, CARDS, requester.weaponId);
  const hp = Math.floor(targetStats.maxHp * world.run.reviveHpPercent);
  target.downed = false;
  target.hp = hp;
  target.bleedoutMs = 0;
  target.reviveGraceUntilMs = world.simTimeMs + REVIVE_STALE_REPORT_GRACE_MS;
  requester.revives = Math.min(255, requester.revives + 1);

  // Kind Hands grants both participants a 25% max-HP overshield. Each value is
  // derived from its own max HP, and a later revive refreshes both amount and
  // duration rather than stacking.
  const shieldPct = requesterStats.reviveShieldPct;
  const shield = shieldPct > 0 ? Math.floor(targetStats.maxHp * shieldPct) : 0;
  const reviverShield = shieldPct > 0 ? Math.floor(requesterStats.maxHp * shieldPct) : 0;
  const shieldMs = shield > 0 || reviverShield > 0 ? requesterStats.reviveShieldMs : 0;
  if (shield > 0) {
    target.shield = shield;
    target.shieldUntilMs = world.simTimeMs + shieldMs;
  }
  if (reviverShield > 0) {
    requester.shield = reviverShield;
    requester.shieldUntilMs = world.simTimeMs + shieldMs;
  }

  return { ok: true, hp, shield, reviverShield, shieldMs };
}

/**
 * Additive revive channel multiplier: Kind Hands and Last Ember sum rather than
 * multiply (design decision D38), then the preset rate multiplies the total.
 * The client drives the channel, so this is the authoritative value for
 * validation and tests on the server side.
 */
export function reviveSpeedMultiplier(world: WorldState, playerId: string): number {
  const state = world.players.get(playerId);
  if (state === undefined) {
    return 1;
  }
  const downedCount = [...world.players.values()].filter((player) => player.downed).length;
  const lastEmber = downedCount >= 2 ? REVIVE.lastEmberSpeedPct : 0;
  // Kind Hands and Last Ember add (D38); the preset then multiplies the whole
  // channel rate — Ember ×1.2, Blaze/Inferno ×1.0 (GDD §14.3).
  const cardRate = 1 + statsFor(state.loadout, CARDS, state.weaponId).reviveSpeedPct + lastEmber;
  return cardRate * presetSettingsFor(world).reviveRateMultiplier;
}

/**
 * Ends the run with defeat when the fire is out or every roster player is
 * downed. Never reopens an ended or dawn room; an empty roster leaves the room
 * open so a dropped player can rejoin until the sweep.
 */
export function evaluateEnd(world: WorldState, players: Iterable<{ id: string }>): void {
  if (world.ended || world.phase !== NIGHT_PHASE.night) {
    return;
  }
  checkDefeat(world, players);
}

export function checkDefeat(world: WorldState, players: Iterable<{ id: string }>): boolean {
  if (world.fireHp <= 0) {
    endRun(world);
    return true;
  }

  let sawPlayer = false;
  for (const { id } of players) {
    sawPlayer = true;
    const state = world.players.get(id);
    if (state !== undefined && isTargetable(state)) {
      return false;
    }
  }

  if (sawPlayer) {
    endRun(world);
    return true;
  }
  return false;
}
