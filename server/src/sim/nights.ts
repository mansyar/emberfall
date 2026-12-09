/**
 * Night and dawn transitions, pressure pulses, and card offer helpers.
 *
 * Night endings pay flare rewards once; a boss death ends the night just like
 * the clock, so death wins a race against the night timer.
 */
import { CARDS, ENEMIES, STOKE, bossById, bossByKind, cardById } from '@emberfall/content';
import {
  MAX_EMBERS,
  MAX_ENEMIES,
  NIGHT_PHASE,
  lightRadiusForNight,
  type Vec2,
} from '@emberfall/shared';

import { awardKillEmbers, emberWeightForKill } from './embers.ts';
import { spawnEnemy } from './enemies.ts';
import { spawnBoss } from './boss.ts';
import { autoPickCard, buildOffer, statsFor, CATCH_UP_PICKS_CAP, OFFER_SIZE } from './loadout.ts';
import {
  CARRIED_POINTS_CAP,
  NIGHT_PULSE_MS,
  clearBurn,
  PULSE_POINTS_PER_PLAYER,
  REVIVE_STALE_REPORT_GRACE_MS,
  ensurePlayer,
  presetSettingsFor,
} from './world-helpers.ts';
import { closeStokeChannel, flareTier, kindsClearedByTier, settleStoke } from './stoke.ts';
import type { BossEntity, ChaseablePlayer, PlayerCombatState, WorldState } from './world-types.ts';

/**
 * Pays the death rewards exactly once: embers at the corpse, a fire heal, and
 * one banked pick for every connected player (downed players included). Ending
 * the night here means death wins a race against the night clock.
 */
export function killBoss(world: WorldState, boss: BossEntity, position: Vec2): void {
  if (boss.rewardsPaid) {
    return;
  }
  boss.rewardsPaid = true;
  boss.hp = 0;
  const config = bossByKind(boss.kind);
  if (config !== undefined) {
    for (let index = 0; index < config.rewards.embers; index += 1) {
      if (world.droppedEmbers.length >= MAX_EMBERS) {
        break;
      }
      world.droppedEmbers.push({
        id: world.nextEmberId,
        x: position.x,
        y: position.y,
      });
      world.nextEmberId += 1;
    }
    world.fireHp = Math.min(world.fireMaxHp, world.fireHp + config.rewards.fireHeal);
    for (const state of world.players.values()) {
      state.bankedPicks += config.rewards.bankedPicks;
    }
  }
  world.boss = null;
  endNight(world);
  // The Gaunt is the finale boss: its death ends the whole run. `endNight`
  // grants the dawn pick first, so a banked pick is never lost on victory.
  if (config?.id === 'gaunt') {
    world.phase = NIGHT_PHASE.victory;
    world.ended = true;
    world.dawnRemainingMs = 0;
  }
}

/**
 * Spends one night's pulse budget: the night's points plus any carried points,
 * scaled by roster size. Every pick is a uniformly random affordable kind whose
 * `firstNight` has arrived; the rest carries to the next pulse.
 *
 * Exported so the allocator can be tested without waiting for a tick.
 */
export function spendPulse(world: WorldState, players: Iterable<ChaseablePlayer>): void {
  const playerCount = Math.max(1, [...players].length);
  const table = world.nights[world.night - 1];
  const pulsePoints = table?.pulsePoints ?? 0;
  // While the Warden lives, its night spends only a fraction of its threat budget.
  const boss = world.boss;
  const pressurePct = boss === null ? 1 : (bossByKind(boss.kind)?.bossNightPressurePct ?? 1);
  // Preset scaling applies to this pulse's fresh points only; carried points
  // were already scaled when earned. Blaze (×1.0) spends exactly as before.
  let budget =
    world.carriedPoints +
    Math.floor(
      pulsePoints *
        pressurePct *
        (1 + PULSE_POINTS_PER_PLAYER * (playerCount - 1)) *
        presetSettingsFor(world).scalingMultiplier,
    );

  const eligible = ENEMIES.filter((enemy) => enemy.firstNight <= world.night);
  while (budget > 0) {
    const affordable = eligible.filter((enemy) => enemy.cost <= budget);
    if (affordable.length === 0) {
      break;
    }

    const index = Math.min(affordable.length - 1, Math.floor(world.random() * affordable.length));
    const choice = affordable[index];
    if (choice === undefined) {
      break;
    }
    budget -= choice.cost;
    world.spawnQueue.push(choice.kind);
  }

  world.carriedPoints = capCarriedPoints(budget);
}

/** Caps the points one night may carry; the cap keeps the next pulse sane. */
export function capCarriedPoints(points: number): number {
  return Math.min(CARRIED_POINTS_CAP, Math.max(0, points));
}

/** Spawns queued kinds while capacity and clear points remain. */
export function drainSpawnQueue(world: WorldState, roster: readonly ChaseablePlayer[]): void {
  while (world.spawnQueue.length > 0 && world.enemies.length < MAX_ENEMIES) {
    const kind = world.spawnQueue[0];
    if (kind === undefined) {
      return;
    }
    if (spawnEnemy(world, kind, roster) === null) {
      return;
    }
    world.spawnQueue.shift();
  }
}

/**
 * Ends the night: clears the field, heals the fire, revives every downed player
 * at the run's revive percentage, tightens the light, and enters dawn. Every
 * player is then owed this dawn's pick plus any banked catch-up picks.
 */
export function endNight(world: WorldState): void {
  for (const state of world.players.values()) {
    settleStoke(world, state);
  }

  const charge = world.flareCharge;
  const tier = flareTier(charge);
  const kinds = kindsClearedByTier(tier);
  const clearedEnemies =
    charge <= 0 ? [] : world.enemies.filter((enemy) => kinds.includes(enemy.kind));
  const lastStoker =
    world.flareLastStokerId === null ? undefined : world.players.get(world.flareLastStokerId);
  const receiver = lastStoker ?? world.players.values().next().value;

  let emberHeal = 0;
  for (const enemy of clearedEnemies) {
    if (receiver === undefined) {
      continue;
    }
    const award = awardKillEmbers(
      receiver.emberPity,
      emberWeightForKill(enemy.kind),
      world.fireHp,
      world.fireMaxHp,
    );
    // The flare pays one ember per clear; the pity counter still advances so a
    // later ordinary kill can drop. Ignore award.drops here to avoid double-paying.
    receiver.emberPity = award.pity;
    const heal = Math.max(0, Math.min(world.fireMaxHp - world.fireHp, STOKE.emberHealPerCleared));
    world.fireHp += heal;
    emberHeal += heal;
  }

  clearBurn(world);
  world.lastFlare = { charge, tier, cleared: clearedEnemies.length, emberHeal };
  world.flareCharge = 0;
  world.flareLastStokerId = null;
  closeStokeChannel(world);

  world.enemies = [];
  world.boss = null;
  world.lastBossAttack = null;
  world.spawnQueue = [];
  world.projectiles = [];
  world.pulseRemainingMs = 0;
  world.nightRemainingMs = 0;

  world.fireHp = Math.min(world.fireMaxHp, world.fireHp + world.run.dawnFireHeal);

  for (const state of world.players.values()) {
    if (state.downed) {
      state.downed = false;
      state.hp = Math.floor(
        statsFor(state.loadout, CARDS, state.weaponId).maxHp * world.run.reviveHpPercent,
      );
      state.bleedoutMs = 0;
      state.reviveGraceUntilMs = world.simTimeMs + REVIVE_STALE_REPORT_GRACE_MS;
    }

    state.picksRemaining = 1 + state.bankedPicks;
    state.bankedPicks = 0;
    state.ready = false;
    state.offer = [];
  }

  world.lightRadius = Math.max(40, world.lightRadius - world.light.shrinkPerNightPx);
  world.phase = NIGHT_PHASE.dawn;
  world.dawnRemainingMs = world.run.dawnDurationMs;
  world.offersIssued = false;
}

/**
 * Issues one player's private dawn offer. No offer is issued outside dawn, when
 * no picks remain, or when every card is already maxed (which zeroes the picks
 * so the player is not stuck waiting).
 */
export function beginDawnOffer(world: WorldState, playerId: string): void {
  const state = world.players.get(playerId);
  if (state === undefined) {
    return;
  }

  if (world.phase !== NIGHT_PHASE.dawn || state.picksRemaining <= 0) {
    state.offer = [];
    return;
  }

  // Second Dawn widens the private offer by one card per stack; the pool and
  // tag-synergy rules stay identical to the normal three-card offer.
  const size = OFFER_SIZE + statsFor(state.loadout, CARDS, state.weaponId).extraDawnChoices;
  state.offer = [...buildOffer(CARDS, state.loadout, world.random, size)];
  if (state.offer.length === 0) {
    state.picksRemaining = 0;
  }
}

/**
 * Applies one owned card to a player: records its stack, swaps the active weapon
 * when the card replaces one, and only publishes a nonzero badge tag. Neutral
 * cards must never wipe an earned badge.
 */
export function applyPickedCard(state: PlayerCombatState, cardId: string): boolean {
  const card = cardById(cardId);
  if (card === undefined) {
    return false;
  }

  const stacks = state.loadout[cardId] ?? 0;
  if (stacks >= card.maxStacks) {
    return false;
  }

  state.loadout = { ...state.loadout, [cardId]: stacks + 1 };
  // Ember Pact can lower max HP; clamp the current value in the same mutation so
  // a dev grant and a dawn pick follow the identical rule. The floor of 10 keeps
  // the player alive even when the pick lands at one HP.
  state.hp = Math.min(state.hp, statsFor(state.loadout, CARDS, state.weaponId).maxHp);
  if (card.replacesWeaponId !== undefined) {
    state.weaponId = card.replacesWeaponId;
  }
  if (card.tag !== 0) {
    state.tag = card.tag;
  }
  return true;
}

/** Applies one offered card, decrementing picks and clearing the offer. */
function takeOfferedCard(state: PlayerCombatState, cardId: string): boolean {
  if (!state.offer.includes(cardId) || !applyPickedCard(state, cardId)) {
    return false;
  }

  state.picksRemaining -= 1;
  state.offer = [];
  return true;
}

/**
 * Validates and applies an explicit dawn pick. Only the current offer is legal,
 * and only during dawn.
 */
export function pickCard(world: WorldState, playerId: string, cardId: string): boolean {
  if (world.phase !== NIGHT_PHASE.dawn) {
    return false;
  }

  const state = world.players.get(playerId);
  if (state === undefined || state.picksRemaining <= 0) {
    return false;
  }

  return takeOfferedCard(state, cardId);
}

/**
 * Marks a player ready for the next night. Readying auto-picks every remaining
 * offer first; un-readying only clears the flag.
 */
export function setPlayerReady(world: WorldState, playerId: string, ready: boolean): void {
  if (world.phase !== NIGHT_PHASE.dawn) {
    return;
  }

  const state = world.players.get(playerId);
  if (state === undefined) {
    return;
  }

  if (!ready) {
    state.ready = false;
    return;
  }

  while (state.picksRemaining > 0) {
    if (state.offer.length === 0) {
      beginDawnOffer(world, playerId);
    }
    const cardId = autoPickCard(CARDS, state.loadout, state.offer);
    if (cardId === null || !takeOfferedCard(state, cardId)) {
      break;
    }
  }
  state.ready = true;
}

/** True only when every roster player has readied. */
export function allPlayersReady(world: WorldState, roster: Iterable<{ id: string }>): boolean {
  let sawPlayer = false;
  for (const player of roster) {
    sawPlayer = true;
    if (world.players.get(player.id)?.ready !== true) {
      return false;
    }
  }
  return sawPlayer;
}

/**
 * Auto-picks every outstanding offer for the whole roster. The dawn timeout
 * calls this before the next night so a pick is never lost to the clock.
 */
export function autoPickPending(world: WorldState, roster: Iterable<{ id: string }>): void {
  for (const player of roster) {
    const state = world.players.get(player.id);
    if (state === undefined) {
      continue;
    }

    while (state.picksRemaining > 0) {
      if (state.offer.length === 0) {
        beginDawnOffer(world, player.id);
      }
      const cardId = autoPickCard(CARDS, state.loadout, state.offer);
      if (cardId === null || !takeOfferedCard(state, cardId)) {
        break;
      }
    }
  }
}

/**
 * Grants a late joiner catch-up picks: one per two nights survived, capped at
 * three. Joining during a night banks them for the next dawn; joining during
 * dawn also adds the normal pick and issues the offer immediately.
 */
export function grantCatchUp(world: WorldState, playerId: string): number {
  const state = ensurePlayer(world, playerId);
  if (!world.started) {
    return 0;
  }

  const awarded = Math.min(CATCH_UP_PICKS_CAP, Math.floor(world.night / 2));

  if (world.phase === NIGHT_PHASE.dawn) {
    state.picksRemaining += 1 + awarded;
    state.ready = false;
    beginDawnOffer(world, playerId);
    return awarded;
  }

  if (world.phase === NIGHT_PHASE.night) {
    state.bankedPicks = Math.min(CATCH_UP_PICKS_CAP, state.bankedPicks + awarded);
    return awarded;
  }

  return 0;
}

/**
 * Leaves dawn for the next night, or ends the run in victory after the last one.
 */
export function startNextNight(world: WorldState): void {
  if (world.night >= world.nights.length) {
    world.phase = NIGHT_PHASE.victory;
    world.ended = true;
    world.enemies = [];
    world.boss = null;
    world.spawnQueue = [];
    world.projectiles = [];
    world.nightRemainingMs = 0;
    world.dawnRemainingMs = 0;
    return;
  }

  world.night += 1;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = world.nights[world.night - 1]?.durationMs ?? 0;
  world.dawnRemainingMs = 0;
  world.pulseRemainingMs = NIGHT_PULSE_MS;
  world.carriedPoints = 0;
  world.boss = null;
  world.lastBossAttack = null;
  const table = world.nights[world.night - 1];
  if (table !== undefined && table.bossId !== undefined && table.bossId !== null) {
    const config = bossById(table.bossId);
    if (config !== undefined) {
      spawnBoss(world, config, world.simTimeMs);
    }
  }
}

/**
 * Dev helper: establishes a complete, valid night state for `night` without
 * replaying the run. It is not a display flag: the ordinary simulation then
 * advances the fresh night, so clients see the same state a real run reaches.
 *
 * Live entities, dropped embers, carried points, and pending offers are cleared.
 * Loadouts, HP, kills, embers, tags, and banked picks are kept, and neither the
 * fire nor downed players are healed. Out-of-range nights and an ended room are
 * refused so the caller can report an error without mutating anything.
 */
export function jumpToNight(world: WorldState, night: number): boolean {
  if (world.ended) {
    return false;
  }
  if (!Number.isInteger(night) || night < 1 || night > world.nights.length) {
    return false;
  }

  const table = world.nights[night - 1];
  if (table === undefined) {
    return false;
  }

  clearBurn(world);
  world.enemies = [];
  world.boss = null;
  world.lastBossAttack = null;
  world.spawnQueue = [];
  world.projectiles = [];
  world.droppedEmbers = [];
  world.carriedPoints = 0;
  world.pulseRemainingMs = NIGHT_PULSE_MS;
  world.dawnRemainingMs = 0;
  world.offersIssued = false;
  world.phase = NIGHT_PHASE.night;
  world.night = night;
  world.nightRemainingMs = table.durationMs;
  world.started = true;
  world.ended = false;
  world.lightRadius = lightRadiusForNight(
    world.light.baseRadiusPx,
    world.light.shrinkPerNightPx,
    night,
  );

  for (const state of world.players.values()) {
    state.offer = [];
    state.picksRemaining = 0;
    state.ready = false;
    state.stokeStartMs = null;
  }
  closeStokeChannel(world);

  if (table.bossId !== undefined && table.bossId !== null) {
    const config = bossById(table.bossId);
    if (config !== undefined) {
      spawnBoss(world, config, world.simTimeMs);
    }
  }

  return true;
}
