/**
 * Server-owned combat state for one room.
 *
 * The fire, the night clock, and every player's health live here. Like
 * `shared/src/geometry.ts` this module is pure: no sockets, no clock, and no Bun
 * APIs, so it can be tested directly and reused by later phases.
 *
 * Position remains client-owned (GDD §16). A state report is normalized and run
 * through the shared collision math before the caller stores it.
 *
 * Tick order while the night phase runs: advance the clock, tick Burn, spend
 * pulses and drain the spawn queue, move enemies, apply fire damage, move projectiles,
 * collect contacts, drain each downed player's bleedout, then check for defeat.
 * A tick that ends the night returns no contacts, matching the M1a rule that a
 * dead fire kills the hitbox list.
 *
 * Domain rules live in sibling modules; this file keeps room lifecycle and a
 * backward-compatible barrel so no caller outside `sim/` needs to change.
 */
import {
  DEFAULT_PRESET,
  EMBER,
  LIGHT,
  NIGHTS,
  RUN,
  REVIVE,
  bossByKind,
  presetSettings,
} from '@emberfall/content';
import {
  DEFAULT_ARENA_ID,
  MAX_HP,
  NIGHT_PHASE,
  clampCircleToArena,
  isArenaId,
  lightRadiusForNight,
  resolveCircleObstacles,
  type Vec2,
} from '@emberfall/shared';

import { depositEmbers, pickupEmbers } from './embers.ts';
import { advanceBoss } from './boss.ts';
import { stepBurn } from './burn.ts';
import {
  FIELD_INTERVAL_MS,
  MAX_CONTACT_EVENTS,
  PLAYER_RADIUS_PX,
  NIGHT_PULSE_MS,
  REVIVE_STALE_REPORT_GRACE_MS,
  arenaOf,
  clamp,
  clearBurn,
  dropCarriedEmbers,
  endRun,
  ensurePlayer,
  livingPlayers,
} from './world-helpers.ts';
import { initHazards, stepHazards } from './hazards.ts';
import { closeStokeChannel, settleIneligibleStoke, settleStoke } from './stoke.ts';
import { checkDefeat, tickBleedout } from './revive.ts';
import {
  advanceEnemies,
  collectContacts,
  gnawFire,
  pushContact,
  rebuildFields,
  startCombat,
  stepProjectiles,
} from './enemies.ts';
import {
  autoPickPending,
  drainSpawnQueue,
  endNight,
  spendPulse,
  startNextNight,
} from './nights.ts';
import type {
  ChaseablePlayer,
  EnemyContactEvent,
  StateReport,
  WorldOptions,
  WorldState,
} from './world-types.ts';

export { BASE_PLAYER_MAX_HP } from './loadout.ts';
export {
  CINDER_FUSE_MS,
  CINDER_FUSE_RANGE_PX,
  ENEMY_HP_PER_NIGHT,
  ENEMY_HP_PER_PLAYER,
  BURN_SPREAD_RANGE_PX,
  FIELD_INTERVAL_MS,
  FIRE_DAMAGE_RANGE_PX,
  HIT_RANGE_TOLERANCE_PX,
  HIT_RATE_LIMIT,
  HIT_RATE_WINDOW_MS,
  MAX_CONTACT_EVENTS,
  NIGHT_ONE_SWARMLINGS,
  NIGHT_PULSE_MS,
  CARRIED_POINTS_CAP,
  PLAYER_RADIUS_PX,
  PROJECTILE_LIFETIME_MS,
  PULSE_POINTS_PER_PLAYER,
  REVIVE_STALE_REPORT_GRACE_MS,
  SHOT_ORIGIN_HISTORY,
  SHOT_ORIGIN_TOLERANCE_PX,
  SPAWN_MIN_PLAYER_DISTANCE_PX,
  bossAttackContains,
  clearBurn,
  clearEnemies,
  endRun,
  ensurePlayer,
  isBurning,
  isTargetable,
  killEnemy,
  recordKill,
} from './world-helpers.ts';
export {
  damageFire,
  flareTier,
  kindsClearedByTier,
  settleIneligibleStoke,
  settleStoke,
  startStoke,
  stopStoke,
} from './stoke.ts';
export { evaluateEnd, revivePlayer, reviveSpeedMultiplier, tickBleedout } from './revive.ts';
export {
  applyBurnToBoss,
  applyBurnToEnemy,
  spreadBurnFrom,
  spreadBurnOnDeath,
  stepBurn,
} from './burn.ts';
export {
  acceptHit,
  clampShotOrigin,
  registerShot,
  resolveBellPulse,
  resolveConeShot,
} from './combat.ts';
export { spawnBoss, startBossAttack } from './boss.ts';
export { spawnEnemy, spawnEnemyAt, startCombat } from './enemies.ts';
export {
  applyPickedCard,
  beginDawnOffer,
  capCarriedPoints,
  endNight,
  allPlayersReady,
  autoPickPending,
  grantCatchUp,
  jumpToNight,
  pickCard,
  setPlayerReady,
  spendPulse,
  startNextNight,
} from './nights.ts';
export type {
  BossAttackEvent,
  BossEntity,
  BurnState,
  ChainResult,
  ChaseablePlayer,
  ConeRejection,
  ConeTickResult,
  EnemyContactEvent,
  EnemyState,
  FlareResolution,
  HitOutcome,
  HitRejection,
  PlayerCombatState,
  ProjectileState,
  PulseTickResult,
  ResolvedHit,
  ReviveOutcome,
  ReviveRejection,
  StateReport,
  StokeRejection,
  WorldOptions,
  WorldState,
} from './world-types.ts';

/**
 * A fresh room: a full fire, no players, and night one ready to start.
 *
 * The random source is required so a room is reproducible from its seed; there
 * is deliberately no unseeded default (TypeScript style guide §4).
 */
export function createWorld(random: () => number, options: WorldOptions = {}): WorldState {
  const nights = options.nights ?? NIGHTS;
  const run = options.run ?? RUN;
  const preset = options.preset ?? DEFAULT_PRESET;
  const presetTuning = presetSettings(preset);
  // The preset owns fire HP and shrink; Blaze reproduces the campsite values
  // (100 HP, `LIGHT`'s 5 px) exactly. Other light fields keep the caller's.
  const light = {
    ...(options.light ?? LIGHT),
    shrinkPerNightPx: presetTuning.lightShrinkPerNightPx,
  };
  const revive = options.revive ?? REVIVE;
  const fireHp = presetTuning.fireHp;
  const arenaId = isArenaId(options.arenaId) ? options.arenaId : DEFAULT_ARENA_ID;

  const world: WorldState = {
    fireHp,
    fireMaxHp: fireHp,
    ended: false,
    paused: false,
    timeScale: 1,
    simTimeMs: 0,
    collisionEnabled: true,
    players: new Map(),
    enemies: [],
    boss: null,
    nextBossAttackId: 1,
    lastBossAttack: null,
    nextEnemyId: 1,
    started: false,
    nextFieldAtMs: 0,
    fields: new Map(),
    shotSeq: new Map(),
    shotOrigins: new Map(),
    hitBodies: new Map(),
    hitTimes: new Map(),
    coneLastTickAtMs: new Map(),
    pulseLastTickAtMs: new Map(),
    random,
    seed: options.seed ?? '',
    runId: options.runId ?? '',
    night: 1,
    phase: NIGHT_PHASE.night,
    nightRemainingMs: nights[0]?.durationMs ?? 0,
    dawnRemainingMs: 0,
    pulseRemainingMs: NIGHT_PULSE_MS,
    carriedPoints: 0,
    spawnQueue: [],
    projectiles: [],
    nextProjectileId: 1,
    lightRadius: lightRadiusForNight(light.baseRadiusPx, light.shrinkPerNightPx, 1),
    droppedEmbers: [],
    nextEmberId: 1,
    offersIssued: false,
    flareCharge: 0,
    flareLastStokerId: null,
    stokeChannelStartMs: null,
    stokeChannelReceiptMs: null,
    stokeChannelGranted: 0,
    wallClockMs: 0,
    lastFlare: null,
    nights,
    run,
    light,
    revive,
    preset,
    arenaId,
    hazards: null,
  };
  initHazards(world);
  return world;
}

/** Drops a player's combat state and every map keyed by that player. */
export function removePlayer(world: WorldState, playerId: string): void {
  const state = world.players.get(playerId);
  if (state !== undefined) {
    settleStoke(world, state);
  }
  world.players.delete(playerId);
  world.shotSeq.delete(playerId);
  world.shotOrigins.delete(playerId);
  world.hitBodies.delete(playerId);
  world.hitTimes.delete(playerId);
  world.coneLastTickAtMs.delete(playerId);
  world.pulseLastTickAtMs.delete(playerId);
}

/**
 * Normalizes a reported HP/downed pair, resolves the reported position against
 * the campsite, and applies ember pickup/deposit rules. A report that downs the
 * player drops the carry; a report that stays downed does not drop again. The
 * caller writes the returned position to the room.
 *
 * A dev-invulnerable player keeps their previous HP/downed pair; only the
 * position updates. With collision disabled the position is still clamped to the
 * arena but skips obstacle resolution, so a reported point may cross a wall.
 */
export function applyReport(world: WorldState, previous: Vec2, report: StateReport): Vec2 {
  const state = ensurePlayer(world, report.playerId);
  const wasDowned = state.downed;

  if (state.invulnerable !== true) {
    // A report sent before the client learned of a revive still carries the
    // down state; absorb it rather than re-downing the player and arming a
    // fresh bleedout. A report that is alive clears the grace and is applied.
    const graceActive = state.reviveGraceUntilMs > world.simTimeMs;
    const staleDown = graceActive && (report.downed || report.hp <= 0);
    if (!staleDown) {
      state.reviveGraceUntilMs = 0;

      // A downed player may not report themselves alive: only a server grant
      // clears `downed`, so the next report is then accepted normally.
      if (wasDowned && !report.downed && report.hp > 0) {
        state.hp = 0;
        state.downed = true;
      } else {
        const hp = Number.isFinite(report.hp) ? clamp(report.hp, 0, MAX_HP) : 0;
        const downed = report.downed || hp <= 0;
        state.hp = downed ? 0 : hp;
        state.downed = downed;
      }
    }
  }

  // Only the alive-to-down transition arms the bleedout clock; a report that
  // stays downed must not reset it.
  if (!wasDowned && state.downed) {
    settleStoke(world, state);
    state.bleedoutMs = world.revive.bleedoutMs;
    state.downs = (state.downs ?? 0) + 1;
  }

  const arena = arenaOf(world);
  let position = world.collisionEnabled
    ? resolveCircleObstacles(
        { x: report.x, y: report.y },
        previous,
        PLAYER_RADIUS_PX,
        arena.obstacles,
        arena.width,
        arena.height,
      )
    : clampCircleToArena({ x: report.x, y: report.y }, PLAYER_RADIUS_PX, arena.width, arena.height);

  // The boss body is a soft obstacle: a reported avatar inside it is nudged to
  // its edge instead of being teleported or damaged by contact.
  const boss = world.boss;
  if (boss !== null) {
    const minDistance = (bossByKind(boss.kind)?.radius ?? 0) + PLAYER_RADIUS_PX;
    const dx = position.x - boss.x;
    const dy = position.y - boss.y;
    const distance = Math.hypot(dx, dy);
    if (distance < minDistance) {
      const scale = distance > 0 ? minDistance / distance : 1;
      const x = distance > 0 ? boss.x + dx * scale : boss.x + minDistance;
      const y = distance > 0 ? boss.y + dy * scale : boss.y;
      position = clampCircleToArena({ x, y }, PLAYER_RADIUS_PX, arena.width, arena.height);
    }
  }

  state.lastPosition = position;

  // The client owns the shield number; the server keeps a bounded mirror so
  // snapshots agree without letting a stale report resurrect an expired grant.
  if ((state.shieldUntilMs ?? 0) > world.simTimeMs && typeof report.shield === 'number') {
    state.shield = Number.isFinite(report.shield) ? clamp(report.shield, 0, MAX_HP) : 0;
  }

  if (state.downed) {
    if (!wasDowned) {
      state.shield = 0;
      state.shieldUntilMs = 0;
      dropCarriedEmbers(world, state, position);
    }
    return position;
  }

  const pickup = pickupEmbers(
    state.embers,
    position,
    world.droppedEmbers,
    EMBER.pickupRadiusPx,
    EMBER.carryCap,
  );
  if (pickup.taken.length > 0) {
    const taken = new Set(pickup.taken);
    world.droppedEmbers = world.droppedEmbers.filter((ember) => !taken.has(ember.id));
  }
  state.embers = pickup.carried;

  const deposit = depositEmbers(
    state.embers,
    position,
    arena.fire,
    EMBER.depositRadiusPx,
    EMBER.healPerEmber,
    world.fireHp,
    world.fireMaxHp,
  );
  state.embers = deposit.carried;
  world.fireHp = deposit.fireHp;

  return position;
}

/**
 * Dev helper: resets the run in place for the current roster. Sockets and room
 * membership are the caller's business; this clears live entities, ground
 * embers, offers, pauses, time scale, the collision override, and every player's
 * combat state, restores the fire, and starts the ordinary night one.
 *
 * The caller reseeds `world.random` first when it wants a different seed, so a
 * restart is deterministic for a given seed and roster.
 */
export function restartRun(
  world: WorldState,
  players: Iterable<ChaseablePlayer>,
  runId?: string,
): void {
  const roster = [...players];
  world.runId = runId ?? '';

  clearBurn(world);
  world.enemies = [];
  world.boss = null;
  world.spawnQueue = [];
  world.projectiles = [];
  world.droppedEmbers = [];
  world.fields.clear();
  world.shotSeq.clear();
  world.shotOrigins.clear();
  world.hitBodies.clear();
  world.hitTimes.clear();
  world.coneLastTickAtMs.clear();
  world.pulseLastTickAtMs.clear();
  for (const state of world.players.values()) {
    state.stokeStartMs = null;
  }
  world.players.clear();
  world.flareCharge = 0;
  world.flareLastStokerId = null;
  closeStokeChannel(world);
  world.lastFlare = null;
  world.lastBossAttack = null;

  world.nextEnemyId = 1;
  world.nextBossAttackId = 1;
  world.nextProjectileId = 1;
  world.nextEmberId = 1;
  world.nextFieldAtMs = 0;

  world.ended = false;
  world.paused = false;
  world.timeScale = 1;
  world.simTimeMs = 0;
  world.collisionEnabled = true;
  world.started = false;
  world.offersIssued = false;
  world.carriedPoints = 0;
  world.night = 1;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = world.nights[0]?.durationMs ?? 0;
  world.dawnRemainingMs = 0;
  world.pulseRemainingMs = NIGHT_PULSE_MS;
  world.fireHp = world.fireMaxHp;
  world.lightRadius = lightRadiusForNight(
    world.light.baseRadiusPx,
    world.light.shrinkPerNightPx,
    1,
  );
  // Hazard schedules restart with the run; the arena itself is kept.
  initHazards(world);

  for (const player of roster) {
    ensurePlayer(world, player.id);
  }
  startCombat(world, roster);

  // Clients report state every 50 ms, so a `downed: true, hp: 0` report from
  // before the restart can still arrive afterwards. Arm the same grace a revive
  // uses on every roster player so those stale reports are absorbed; a fresh
  // down after the grace still arms bleedout normally.
  for (const state of world.players.values()) {
    state.reviveGraceUntilMs = world.simTimeMs + REVIVE_STALE_REPORT_GRACE_MS;
  }
}

/**
 * One simulation tick. An ended room clears its field once and stays quiet; an
 * empty roster or an unstarted room freezes every clock.
 *
 * `nowMs` is supplied by the tick loop and stored on the world before any work:
 * no simulation code reads the wall clock directly. Gameplay deadlines still run on
 * {@link WorldState.simTimeMs}, so a paused or scaled room cannot let a wall-clock
 * jump rush an enemy attack, a fuse, or a projectile. The wall clock is only a
 * receipt-time fallback for stoke billing when the tick loop is starved.
 */
export function stepWorld(
  world: WorldState,
  players: Iterable<ChaseablePlayer>,
  nowMs: number,
  dtMs: number,
): EnemyContactEvent[] {
  world.wallClockMs = nowMs;
  // A channel opened before this room's first tick has no receipt yet; start its
  // wall clock here so a starved loop still bills from the real elapsed time.
  if (world.stokeChannelStartMs !== null && world.stokeChannelReceiptMs === null) {
    world.stokeChannelReceiptMs = nowMs;
  }
  if (world.ended) {
    world.enemies = [];
    world.boss = null;
    world.spawnQueue = [];
    world.projectiles = [];
    return [];
  }

  // A dev pause freezes every clock and entity without stopping snapshots.
  if (world.paused) {
    settleIneligibleStoke(world);
    return [];
  }

  const roster = [...players];
  if (roster.length === 0 || !world.started) {
    return [];
  }

  settleIneligibleStoke(world);

  const simNowMs = world.simTimeMs;
  world.simTimeMs += dtMs;

  for (const state of world.players.values()) {
    if ((state.shield ?? 0) > 0 && (state.shieldUntilMs ?? 0) <= world.simTimeMs) {
      state.shield = 0;
      state.shieldUntilMs = 0;
    }
  }

  if (world.phase === NIGHT_PHASE.dawn) {
    world.dawnRemainingMs -= dtMs;
    if (world.dawnRemainingMs <= 0) {
      autoPickPending(world, roster);
      startNextNight(world);
    }
    return [];
  }

  if (world.phase !== NIGHT_PHASE.night) {
    return [];
  }

  world.nightRemainingMs = Math.max(0, world.nightRemainingMs - dtMs);
  // A boss night runs until its boss dies; the table clock is only a display floor.
  if (world.nightRemainingMs <= 0 && world.boss === null) {
    endNight(world);
    return [];
  }

  stepBurn(world, dtMs);
  if (world.ended) {
    return [];
  }

  const living = livingPlayers(world, roster);

  world.pulseRemainingMs -= dtMs;
  while (world.pulseRemainingMs <= 0) {
    spendPulse(world, roster);
    world.pulseRemainingMs += NIGHT_PULSE_MS;
  }
  drainSpawnQueue(world, roster);

  if (simNowMs >= world.nextFieldAtMs) {
    rebuildFields(world, living);
    world.nextFieldAtMs = simNowMs + FIELD_INTERVAL_MS;
  }

  const boss = world.boss;
  if (boss !== null) {
    const config = bossByKind(boss.kind);
    if (config !== undefined) {
      advanceBoss(world, boss, config, simNowMs, dtMs);
    }
  }

  const contacts: EnemyContactEvent[] = [];
  advanceEnemies(world, living, simNowMs, dtMs, contacts);
  if (world.ended) {
    return [];
  }

  gnawFire(world, dtMs);
  if (world.fireHp <= 0) {
    endRun(world);
    return [];
  }

  stepProjectiles(world, living, simNowMs, dtMs, contacts);
  for (const contact of collectContacts(world, living, simNowMs)) {
    pushContact(contacts, contact);
  }
  for (const contact of stepHazards(world, dtMs)) {
    pushContact(contacts, contact);
  }

  // Drain the bleedout clock before the defeat check, so a player whose timer
  // runs out this tick still counts as down for the wipe.
  tickBleedout(world, roster, dtMs);

  if (checkDefeat(world, roster)) {
    return [];
  }

  return contacts.slice(0, MAX_CONTACT_EVENTS);
}
