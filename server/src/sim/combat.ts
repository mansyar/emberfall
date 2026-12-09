/**
 * Shot registration, origin clamping, and authoritative hit validation.
 *
 * Hit reports are checked in a fixed order so a refusal is deterministic and
 * never mutates HP. Accepted kills are idempotent.
 */
import { CARDS, SHADE, bossByKind, enemyByKind } from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  MAX_CHAIN_ARC_POINTS,
  NIGHT_PHASE,
  isInsideLight,
  type ChainArcMessage,
  type PlayerStats,
  type Vec2,
} from '@emberfall/shared';

import { statsFor } from './loadout.ts';
import { enterPhaseTwo } from './boss.ts';
import { applyBurnToBoss, applyBurnToEnemy, spreadBurnOnDeath } from './burn.ts';
import { killBoss } from './nights.ts';
import {
  HIT_RATE_LIMIT,
  HIT_RATE_WINDOW_MS,
  SHOT_ORIGIN_HISTORY,
  SHOT_ORIGIN_TOLERANCE_PX,
  arenaOf,
  awardEmberDrop,
  bossAttack,
  findEnemy,
  isTargetable,
  killEnemy,
  recordKill,
  withinArc,
} from './world-helpers.ts';
import type {
  BossEntity,
  ChainResult,
  ConeTickResult,
  EnemyState,
  HitOutcome,
  HitOutcomeWithChain,
  PlayerCombatState,
  PulseTickResult,
  ResolvedHit,
  WorldState,
} from './world-types.ts';

/**
 * Anchors a client-reported shot origin to the server-tracked avatar. A muzzle
 * beside the avatar is kept so the range check stays accurate; a forged or
 * unusable origin falls back to the avatar itself.
 */
export function clampShotOrigin(origin: Vec2, avatar: Vec2): Vec2 {
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
    return avatar;
  }
  if (Math.hypot(origin.x - avatar.x, origin.y - avatar.y) > SHOT_ORIGIN_TOLERANCE_PX) {
    return avatar;
  }
  return origin;
}

/**
 * Accepts a shot only when its sequence advances the player's last one, so a
 * replayed or forged duplicate never fans out twice. There is no time check:
 * the pistol's cadence is the client's business (GDD §16), and the first shot
 * of a room may start at any positive sequence.
 *
 * The optional origin is remembered for {@link SHOT_ORIGIN_HISTORY} shots so a
 * later hit report can be measured from the muzzle that fired it.
 */
export function registerShot(
  world: WorldState,
  playerId: string,
  seq: number,
  origin?: Vec2,
): boolean {
  if (!Number.isInteger(seq) || seq < 1) {
    return false;
  }

  const last = world.shotSeq.get(playerId);
  if (last !== undefined && seq <= last) {
    return false;
  }

  world.shotSeq.set(playerId, seq);
  if (origin !== undefined) {
    rememberShotOrigin(world, playerId, seq, origin);
  }
  return true;
}

/** Stores one origin, dropping the oldest once the bounded history is full. */
function rememberShotOrigin(world: WorldState, playerId: string, seq: number, origin: Vec2): void {
  let origins = world.shotOrigins.get(playerId);
  if (origins === undefined) {
    origins = new Map();
    world.shotOrigins.set(playerId, origins);
  }

  origins.set(seq, { x: origin.x, y: origin.y });
  while (origins.size > SHOT_ORIGIN_HISTORY) {
    const oldest = origins.keys().next();
    if (oldest.done) {
      break;
    }
    origins.delete(oldest.value);
    // Keep the per-sequence body set bounded with the origin it belongs to.
    world.hitBodies.get(playerId)?.delete(oldest.value);
  }
}

/** Counts one more hit on a body for a shot sequence, capped like shot origins. */
function rememberHitBody(world: WorldState, playerId: string, seq: number, enemyId: number): void {
  let sequences = world.hitBodies.get(playerId);
  if (sequences === undefined) {
    sequences = new Map();
    world.hitBodies.set(playerId, sequences);
  }
  let bodies = sequences.get(seq);
  if (bodies === undefined) {
    bodies = new Map();
    sequences.set(seq, bodies);
  }
  bodies.set(enemyId, (bodies.get(enemyId) ?? 0) + 1);

  while (sequences.size > SHOT_ORIGIN_HISTORY) {
    const oldest = sequences.keys().next();
    if (oldest.done) {
      break;
    }
    sequences.delete(oldest.value);
  }
}

/** Collision radius of a body, from the content definition for its kind. */
function bodyRadius(target: EnemyState | BossEntity): number {
  const config = 'weakPointUntilMs' in target ? bossByKind(target.kind) : enemyByKind(target.kind);
  return config?.radius ?? SHADE.radius;
}

/** True while an active boss Shield Wall covers the attack from `origin`. */
function shieldBlocks(world: WorldState, boss: BossEntity, origin: Vec2): boolean {
  if (!boss.shieldUp || boss.attackKind !== BOSS_ATTACK_KIND.wall) {
    return false;
  }
  const config = bossByKind(boss.kind);
  const wall = config === undefined ? undefined : bossAttack(config, 'wall');
  if (wall === undefined) {
    return false;
  }
  if (
    world.simTimeMs < boss.attackStartedAtMs + wall.windupMs ||
    world.simTimeMs >= boss.attackImpactMs
  ) {
    return false;
  }
  const dx = origin.x - boss.x;
  const dy = origin.y - boss.y;
  return Math.hypot(dx, dy) > 0 && withinArc(Math.atan2(dy, dx), boss.facingRad, wall.blockArcDeg);
}

/** Applies validated damage, Burn, and lethal handling to one body. */
function applyResolvedDamage(
  world: WorldState,
  playerId: string,
  shooter: PlayerCombatState,
  stats: ReturnType<typeof statsFor>,
  enemy: EnemyState | undefined,
  boss: BossEntity | null,
  damage: number,
): HitOutcome {
  const target: EnemyState | BossEntity | undefined = boss ?? enemy ?? undefined;
  if (target === undefined) {
    return { accepted: false, reason: 'no_enemy', enemyHp: 0 };
  }

  const weakPoint = boss !== null && boss.weakPointUntilMs > world.simTimeMs ? 2 : 1;
  const applied = Math.max(0, Math.min(damage * weakPoint, target.hp));
  target.hp -= applied;
  shooter.damage = (shooter.damage ?? 0) + applied;
  const killed = target.hp <= 0;
  if (killed) {
    const lastPosition = { x: target.x, y: target.y };
    const burn = target.burn;
    target.hp = 0;
    if (boss !== null) {
      killBoss(world, boss, lastPosition);
    } else {
      killEnemy(world, target.id);
      recordKill(world, playerId);
      awardEmberDrop(world, shooter, target.kind, lastPosition);
      spreadBurnOnDeath(world, lastPosition, target.id, burn);
    }
  } else {
    if (stats.burnDamagePerSecond > 0) {
      if (enemy !== undefined) {
        applyBurnToEnemy(
          world,
          enemy,
          stats.burnDamagePerSecond,
          stats.burnDurationMs,
          playerId,
          stats.burnSpreadCount,
        );
      } else if (boss !== null) {
        applyBurnToBoss(
          world,
          boss,
          stats.burnDamagePerSecond,
          stats.burnDurationMs,
          playerId,
          stats.burnSpreadCount,
        );
      }
    }
    if (boss !== null && boss.phase === BOSS_PHASE.one) {
      const config = bossByKind(boss.kind);
      const threshold = config === undefined ? 0 : boss.maxHp * config.phase2AtPct;
      if (boss.hp <= threshold) {
        enterPhaseTwo(world, boss, world.simTimeMs);
      }
    }
  }
  return { accepted: true, enemyHp: target.hp, killed };
}

/**
 * Validates one hit report and applies it when accepted. Checks run in a fixed
 * order so a refusal is deterministic and never mutates HP:
 *
 * 1. `downed` — the shooter must exist and be targetable.
 * 2. `duplicate` — a shot sequence may hit one body at most once per pellet.
 * 3. `pierce` — a shot sequence may register at most `pellets * (pierce + 1)`
 *    hits in total across all bodies, so a burst cannot fan out past its
 *    budget and a piercing shot is not mistaken for a rate-limit abuse.
 * 4. `rate` — the per-player bucket admits at most {@link HIT_RATE_LIMIT}
 *    accepted hits per {@link HIT_RATE_WINDOW_MS}; only accepted hits count.
 * 5. `no_enemy` — the id must still name a live enemy.
 * 6. `damage` — finite, positive, and no more than the shooter's loadout
 *    ceiling: `stats.damage * stats.critMultiplier * stats.outsideLightDamageMultiplier`,
 *    lifted by
 *    `revive.lastEmberDamagePct` only while two or more roster players are
 *    downed. Night Eyes is trusted outside the light, so the outside-light
 *    multiplier is the cap rather than a penalty the server re-checks; the
 *    client owns its own distance to the fire.
 * 7. `range` — the hit must be within the active weapon's range plus collision
 *    radii of the accepted shot origin for its sequence; a hit without a
 *    matching shot is measured from the reporter's position.
 *
 * A hit without a sequence keeps the global bucket only: older callers stay
 * valid, and omitting `seq` cannot bypass the global cap.
 *
 * An accepted hit clamps at 0 HP and removes the enemy through
 * {@link killEnemy}, which is idempotent, then counts one kill and awards ember
 * pity at the enemy's last position. A Cinder killed before its fuse expires
 * never detonates: the enemy is simply gone.
 */
export function acceptHit(
  world: WorldState,
  playerId: string,
  enemyId: number,
  damage: number,
  from: Vec2,
  nowMs: number,
  seq?: number,
): HitOutcomeWithChain {
  const enemy = findEnemy(world, enemyId);
  const boss = world.boss !== null && world.boss.id === enemyId ? world.boss : null;
  const target: EnemyState | BossEntity | undefined = boss ?? enemy ?? undefined;
  const enemyHp = target?.hp ?? 0;
  const shooter = world.players.get(playerId);
  if (shooter === undefined || !isTargetable(shooter)) {
    return { accepted: false, reason: 'downed', enemyHp };
  }

  const stats = statsFor(shooter.loadout, CARDS, shooter.weaponId);
  // Cone and pulse hits are resolved server-side; a client-reported hit while
  // holding either would add unauthorised direct damage, Burn or healing.
  if (stats.weaponKind === 'cone' || stats.weaponKind === 'pulse') {
    return { accepted: false, reason: 'weapon', enemyHp };
  }
  // One shot may spend `pellets * (pierce + 1)` hits: each pellet may strike a
  // body once, and a piercing projectile may cross that many distinct bodies.
  // Chain jumps account for extra targets, so they never spend pierce slots.
  const pellets = Math.max(1, stats.pellets);
  const pierce = stats.weaponKind === 'chain' ? 0 : Math.max(0, stats.pierce);
  const hitsPerShot = pellets * (pierce + 1);
  // Last Ember is roster state: only the server's down count may lift the
  // ceiling, by the same bonus the client applies to its damage report.
  const downedCount = [...world.players.values()].filter((player) => player.downed).length;
  const lastEmber = downedCount >= 2 ? 1 + world.revive.lastEmberDamagePct : 1;
  // Ember Sight rolls a crit on the client, so the ceiling must include the
  // resolved crit multiplier. Burn DoT never reports a hit, so it stays non-crit.
  const maxDamage =
    stats.damage * stats.critMultiplier * stats.outsideLightDamageMultiplier * lastEmber;

  if (seq !== undefined) {
    const bodies = world.hitBodies.get(playerId)?.get(seq);
    if ((bodies?.get(enemyId) ?? 0) >= pellets) {
      return { accepted: false, reason: 'duplicate', enemyHp };
    }
    let totalHits = 0;
    for (const hits of bodies?.values() ?? []) {
      totalHits += hits;
    }
    if (totalHits >= hitsPerShot) {
      return { accepted: false, reason: 'pierce', enemyHp };
    }
  }

  // The global bucket is sized in pellet slots, so a burst does not exhaust the
  // allowance meant for one trigger pull.
  const cutoffMs = nowMs - HIT_RATE_WINDOW_MS;
  const recent = (world.hitTimes.get(playerId) ?? []).filter((atMs) => atMs > cutoffMs);
  world.hitTimes.set(playerId, recent);

  if (recent.length >= HIT_RATE_LIMIT * hitsPerShot) {
    return { accepted: false, reason: 'rate', enemyHp };
  }

  if (boss !== null && boss.state === BOSS_STATE.warning) {
    // Only the entry warning is untargetable. The phase-two stagger opens the
    // weak point, so a staggered boss must still accept hits.
    return { accepted: false, reason: 'no_enemy', enemyHp: boss.hp };
  }
  if (target === undefined) {
    return { accepted: false, reason: 'no_enemy', enemyHp: 0 };
  }

  if (boss !== null) {
    const shotOrigin = seq === undefined ? undefined : world.shotOrigins.get(playerId)?.get(seq);
    if (shieldBlocks(world, boss, shotOrigin ?? from)) {
      return { accepted: false, reason: 'shield', enemyHp: boss.hp };
    }
  }

  if (!Number.isFinite(damage) || damage <= 0 || damage > maxDamage + 1e-6) {
    return { accepted: false, reason: 'damage', enemyHp: target.hp };
  }

  const shotOrigin = seq === undefined ? undefined : world.shotOrigins.get(playerId)?.get(seq);
  const measuredFrom = shotOrigin ?? from;
  if (
    Math.hypot(target.x - measuredFrom.x, target.y - measuredFrom.y) >
    stats.range + stats.projectileRadius + SHADE.radius
  ) {
    return { accepted: false, reason: 'range', enemyHp: target.hp };
  }

  // Chain jumps start from where the primary body stood, even when that body
  // dies and is removed from the world by the damage application below.
  const primaryPosition = { x: target.x, y: target.y };
  const primary = applyResolvedDamage(world, playerId, shooter, stats, enemy, boss, damage);

  if (seq !== undefined) {
    rememberHitBody(world, playerId, seq, enemyId);
  }
  recent.push(nowMs);

  if (primary.accepted && stats.weaponKind === 'chain' && stats.chainJumps > 0) {
    const chain = resolveChainHops(world, playerId, stats, damage, enemyId, primaryPosition, seq);
    return { ...primary, ...chain };
  }
  return primary;
}

/**
 * Resolves Chain Spark secondary jumps from a primary hit. Neighbours are
 * chosen by distance with a lowest-id tie break, never revisited, and each
 * jump applies the full primary damage plus the shooter's Burn.
 */
function resolveChainHops(
  world: WorldState,
  playerId: string,
  stats: ReturnType<typeof statsFor>,
  damage: number,
  primaryId: number,
  origin: Vec2,
  seq?: number,
): ChainResult {
  const shooter = world.players.get(playerId);
  if (shooter === undefined) {
    return { chainHits: [] };
  }
  const visited = new Set<number>([primaryId]);
  const points: Vec2[] = [origin];
  const chainHits: ResolvedHit[] = [];
  const maxHops = Math.min(stats.chainJumps, MAX_CHAIN_ARC_POINTS - 1);
  let current = origin;

  for (let hop = 0; hop < maxHops; hop += 1) {
    let best:
      | { readonly id: number; readonly target: EnemyState | BossEntity; readonly distance: number }
      | undefined;
    const consider = (id: number, target: EnemyState | BossEntity): void => {
      const distance = (target.x - current.x) ** 2 + (target.y - current.y) ** 2;
      if (distance > stats.chainRangePx ** 2) {
        return;
      }
      if (
        best === undefined ||
        distance < best.distance ||
        (distance === best.distance && id < best.id)
      ) {
        best = { id, target, distance };
      }
    };
    for (const enemy of world.enemies) {
      if (visited.has(enemy.id) || enemy.hp <= 0) {
        continue;
      }
      consider(enemy.id, enemy);
    }
    const boss = world.boss;
    if (
      boss !== null &&
      boss.hp > 0 &&
      boss.state !== BOSS_STATE.warning &&
      !visited.has(boss.id)
    ) {
      consider(boss.id, boss);
    }
    if (best === undefined) {
      break;
    }

    const chosen = best;
    visited.add(chosen.id);
    const next = { x: chosen.target.x, y: chosen.target.y };
    points.push(next);
    const bossTarget = 'weakPointUntilMs' in chosen.target ? chosen.target : null;
    const enemyTarget = 'weakPointUntilMs' in chosen.target ? undefined : chosen.target;
    const outcome: HitOutcome =
      bossTarget !== null && shieldBlocks(world, bossTarget, current)
        ? { accepted: false, reason: 'shield', enemyHp: chosen.target.hp }
        : applyResolvedDamage(world, playerId, shooter, stats, enemyTarget, bossTarget, damage);
    chainHits.push({ enemyId: chosen.id, outcome });
    current = next;
  }

  if (points.length < 2) {
    return { chainHits };
  }
  const arc: ChainArcMessage = {
    type: 'chainArc',
    playerId,
    seq: seq !== undefined && seq > 0 ? seq : 1,
    points,
  };
  return { chainHits, chainArc: arc };
}

/**
 * Ember Sight rolls per resolved hit. Burn DoT never rolls (it is applied by
 * `applyResolvedDamage` from the flat stats), and no RNG is consumed when the
 * card is absent so other resolutions stay deterministic.
 */
function rolledCritMultiplier(world: WorldState, stats: PlayerStats): number {
  return stats.critChance > 0 && world.random() < stats.critChance ? stats.critMultiplier : 1;
}

/**
 * Resolves a Flame Wand cone attack entirely on the server. Every body whose
 * radius intersects the cone, range, and active Shield Wall is hit exactly once
 * with the same damage, Burn, and lethal handling as a direct hit.
 */
export function resolveConeShot(
  world: WorldState,
  playerId: string,
  origin: Vec2,
  aimRad: number,
  nowMs: number,
): ConeTickResult {
  const shooter = world.players.get(playerId);
  if (shooter === undefined || !isTargetable(shooter)) {
    return { accepted: false, reason: 'downed', hits: [] };
  }
  const stats = statsFor(shooter.loadout, CARDS, shooter.weaponId);
  if (stats.weaponKind !== 'cone') {
    return { accepted: false, reason: 'weapon', hits: [] };
  }
  if (world.ended || world.phase !== NIGHT_PHASE.night) {
    return { accepted: false, reason: 'phase', hits: [] };
  }

  // The per-player guard includes the in-light fire-rate bonus and Quick Hands
  // headroom, so a legitimate 6/s wand inside the light never false-rejects.
  const ceiling = stats.fireRatePerSecond * (1 + world.light.fireRateBonusPct) * 1.25;
  const minIntervalMs = Math.floor(1000 / Math.max(ceiling, 0.001));
  const lastTickAtMs = world.coneLastTickAtMs.get(playerId);
  if (lastTickAtMs !== undefined && nowMs - lastTickAtMs < minIntervalMs) {
    return { accepted: false, reason: 'rate', hits: [] };
  }
  world.coneLastTickAtMs.set(playerId, nowMs);

  const from = clampShotOrigin(origin, shooter.lastPosition);
  const downedCount = [...world.players.values()].filter((player) => player.downed).length;
  const lastEmber = downedCount >= 2 ? 1 + world.revive.lastEmberDamagePct : 1;
  const insideLight = isInsideLight(shooter.lastPosition, arenaOf(world).fire, world.lightRadius);
  const damage = stats.damage * (insideLight ? 1 : stats.outsideLightDamageMultiplier) * lastEmber;

  const hits: ResolvedHit[] = [];
  // Lethal hits remove enemies from world.enemies, so iterate a snapshot or the
  // body shifted into the spliced index would be skipped.
  const targets = world.enemies.slice();
  for (const enemy of targets) {
    if (
      enemy.hp <= 0 ||
      !coneContains(from, aimRad, enemy, bodyRadius(enemy), stats.range, stats.coneAngleDeg)
    ) {
      continue;
    }
    hits.push({
      enemyId: enemy.id,
      outcome: applyResolvedDamage(
        world,
        playerId,
        shooter,
        stats,
        enemy,
        null,
        damage * rolledCritMultiplier(world, stats),
      ),
    });
  }

  const boss = world.boss;
  if (
    boss !== null &&
    boss.hp > 0 &&
    boss.state !== BOSS_STATE.warning &&
    coneContains(from, aimRad, boss, bodyRadius(boss), stats.range, stats.coneAngleDeg)
  ) {
    const outcome = shieldBlocks(world, boss, from)
      ? ({ accepted: false, reason: 'shield', enemyHp: boss.hp } satisfies HitOutcome)
      : applyResolvedDamage(
          world,
          playerId,
          shooter,
          stats,
          undefined,
          boss,
          damage * rolledCritMultiplier(world, stats),
        );
    hits.push({ enemyId: boss.id, outcome });
  }
  return { accepted: true, hits };
}

/** True when a body's radius intersects the cone's angle and reach. */
function coneContains(
  from: Vec2,
  aimRad: number,
  target: Vec2,
  radius: number,
  range: number,
  coneAngleDeg: number,
): boolean {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance > range + radius) {
    return false;
  }
  if (distance === 0) {
    return true;
  }
  // A wide target can graze the edge even when its centre is outside the arc.
  const slackRad = distance > radius ? Math.asin(Math.min(1, radius / distance)) : Math.PI;
  const arcDeg = coneAngleDeg + (2 * slackRad * 180) / Math.PI;
  return withinArc(Math.atan2(dy, dx), aimRad, arcDeg);
}

/** Applies (or refreshes) a movement slow; attack timing is never touched. */
function applySlow(target: EnemyState | BossEntity, pct: number, durationMs: number): void {
  if (pct <= 0 || durationMs <= 0) {
    return;
  }
  target.slowPct = pct;
  target.slowRemainingMs = durationMs;
}

/**
 * Resolves a Dawn Bell pulse entirely on the server, mirroring the cone path:
 * one cooldown per wielder, one area damage pass, and one slow apply per body.
 * The pulse ring and its heal amount are returned for the room broadcast; the
 * client owns avatar HP and applies the heal locally (FR-5).
 */
export function resolveBellPulse(
  world: WorldState,
  playerId: string,
  origin: Vec2,
  nowMs: number,
): PulseTickResult {
  const shooter = world.players.get(playerId);
  if (shooter === undefined || !isTargetable(shooter)) {
    return { accepted: false, reason: 'downed', hits: [], radius: 0, healAmount: 0 };
  }
  const stats = statsFor(shooter.loadout, CARDS, shooter.weaponId);
  if (stats.weaponKind !== 'pulse') {
    return { accepted: false, reason: 'weapon', hits: [], radius: 0, healAmount: 0 };
  }
  if (world.ended || world.phase !== NIGHT_PHASE.night) {
    return { accepted: false, reason: 'phase', hits: [], radius: 0, healAmount: 0 };
  }

  // Quick Hands is already folded into stats.fireRatePerSecond; inside-light
  // grants the shared +10% bonus. A 5% headroom absorbs normal WebSocket
  // arrival jitter without letting obvious spam through.
  const ceiling = stats.fireRatePerSecond * (1 + world.light.fireRateBonusPct) * 1.05;
  const minIntervalMs = Math.floor(1000 / Math.max(ceiling, 0.001));
  const lastTickAtMs = world.pulseLastTickAtMs.get(playerId);
  if (lastTickAtMs !== undefined && nowMs - lastTickAtMs < minIntervalMs) {
    return {
      accepted: false,
      reason: 'rate',
      hits: [],
      radius: stats.pulseRadiusPx,
      healAmount: stats.healAmount,
    };
  }
  world.pulseLastTickAtMs.set(playerId, nowMs);

  const from = clampShotOrigin(origin, shooter.lastPosition);
  const downedCount = [...world.players.values()].filter((player) => player.downed).length;
  const lastEmber = downedCount >= 2 ? 1 + world.revive.lastEmberDamagePct : 1;
  const insideLight = isInsideLight(shooter.lastPosition, arenaOf(world).fire, world.lightRadius);
  const damage = stats.damage * (insideLight ? 1 : stats.outsideLightDamageMultiplier) * lastEmber;

  const hits: ResolvedHit[] = [];
  // A lethal hit splices world.enemies, so iterate a snapshot.
  for (const enemy of world.enemies.slice()) {
    if (enemy.hp <= 0 || !circleContains(from, enemy, bodyRadius(enemy), stats.pulseRadiusPx)) {
      continue;
    }
    applySlow(enemy, stats.slowPct, stats.slowDurationMs);
    hits.push({
      enemyId: enemy.id,
      outcome: applyResolvedDamage(
        world,
        playerId,
        shooter,
        stats,
        enemy,
        null,
        damage * rolledCritMultiplier(world, stats),
      ),
    });
  }

  const boss = world.boss;
  if (
    boss !== null &&
    boss.hp > 0 &&
    boss.state !== BOSS_STATE.warning &&
    circleContains(from, boss, bodyRadius(boss), stats.pulseRadiusPx)
  ) {
    applySlow(boss, stats.bossSlowPct, stats.slowDurationMs);
    const outcome = shieldBlocks(world, boss, from)
      ? ({ accepted: false, reason: 'shield', enemyHp: boss.hp } satisfies HitOutcome)
      : applyResolvedDamage(
          world,
          playerId,
          shooter,
          stats,
          undefined,
          boss,
          damage * rolledCritMultiplier(world, stats),
        );
    hits.push({ enemyId: boss.id, outcome });
  }

  return { accepted: true, hits, radius: stats.pulseRadiusPx, healAmount: stats.healAmount };
}

/** True when a body's radius intersects the pulse circle. */
function circleContains(from: Vec2, target: Vec2, radius: number, pulseRadiusPx: number): boolean {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  return Math.hypot(dx, dy) <= pulseRadiusPx + radius;
}
