/**
 * Shot registration, origin clamping, and authoritative hit validation.
 *
 * Hit reports are checked in a fixed order so a refusal is deterministic and
 * never mutates HP. Accepted kills are idempotent.
 */
import { CARDS, SHADE, bossByKind } from '@emberfall/content';
import { BOSS_ATTACK_KIND, BOSS_PHASE, BOSS_STATE, type Vec2 } from '@emberfall/shared';

import { statsFor } from './loadout.ts';
import { enterPhaseTwo } from './boss.ts';
import { applyBurnToBoss, applyBurnToEnemy, spreadBurnOnDeath } from './burn.ts';
import { killBoss } from './nights.ts';
import {
  HIT_RATE_LIMIT,
  HIT_RATE_WINDOW_MS,
  SHOT_ORIGIN_HISTORY,
  SHOT_ORIGIN_TOLERANCE_PX,
  awardEmberDrop,
  bossAttack,
  findEnemy,
  isTargetable,
  killEnemy,
  recordKill,
  withinArc,
} from './world-helpers.ts';
import type { BossEntity, EnemyState, HitOutcome, WorldState } from './world-types.ts';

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
 *    ceiling: `stats.damage * stats.outsideLightDamageMultiplier`, lifted by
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
): HitOutcome {
  const enemy = findEnemy(world, enemyId);
  const boss = world.boss !== null && world.boss.id === enemyId ? world.boss : null;
  const target: EnemyState | BossEntity | undefined = boss ?? enemy ?? undefined;
  const enemyHp = target?.hp ?? 0;
  const shooter = world.players.get(playerId);
  if (shooter === undefined || !isTargetable(shooter)) {
    return { accepted: false, reason: 'downed', enemyHp };
  }

  const stats = statsFor(shooter.loadout, CARDS, shooter.weaponId);
  // One shot may spend `pellets * (pierce + 1)` hits: each pellet may strike a
  // body once, and a piercing projectile may cross that many distinct bodies.
  const pellets = Math.max(1, stats.pellets);
  const pierce = Math.max(0, stats.pierce);
  const hitsPerShot = pellets * (pierce + 1);
  // Last Ember is roster state: only the server's down count may lift the
  // ceiling, by the same bonus the client applies to its damage report.
  const downedCount = [...world.players.values()].filter((player) => player.downed).length;
  const lastEmber = downedCount >= 2 ? 1 + world.revive.lastEmberDamagePct : 1;
  const maxDamage = stats.damage * stats.outsideLightDamageMultiplier * lastEmber;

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

  if (boss !== null && boss.shieldUp && boss.attackKind === BOSS_ATTACK_KIND.wall) {
    const config = bossByKind(boss.kind);
    const wall = config === undefined ? undefined : bossAttack(config, 'wall');
    if (
      wall !== undefined &&
      world.simTimeMs >= boss.attackStartedAtMs + wall.windupMs &&
      world.simTimeMs < boss.attackImpactMs
    ) {
      const shotOrigin = seq === undefined ? undefined : world.shotOrigins.get(playerId)?.get(seq);
      const origin = shotOrigin ?? from;
      const dx = origin.x - boss.x;
      const dy = origin.y - boss.y;
      if (
        Math.hypot(dx, dy) > 0 &&
        withinArc(Math.atan2(dy, dx), boss.facingRad, wall.blockArcDeg)
      ) {
        return { accepted: false, reason: 'shield', enemyHp: boss.hp };
      }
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

  const weakPoint = boss !== null && boss.weakPointUntilMs > world.simTimeMs ? 2 : 1;
  target.hp -= Math.min(damage * weakPoint, target.hp);
  const killed = target.hp <= 0;
  if (killed) {
    const lastPosition = { x: target.x, y: target.y };
    const burn = target.burn;
    target.hp = 0;
    if (boss !== null) {
      killBoss(world, boss, lastPosition);
    } else {
      killEnemy(world, enemyId);
      recordKill(world, playerId);
      awardEmberDrop(world, shooter, target.kind, lastPosition);
      spreadBurnOnDeath(world, lastPosition, enemyId, burn);
    }
  } else {
    // A direct hit can ignite a target. A lethal hit does not apply a fresh
    // burn; it spreads whatever burn was already on the corpse instead.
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

  if (seq !== undefined) {
    rememberHitBody(world, playerId, seq, enemyId);
  }
  recent.push(nowMs);
  return { accepted: true, enemyHp: target.hp, killed };
}
