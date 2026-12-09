/**
 * Enemy spawning, flow-field movement, fire gnaw, and glob stepping.
 *
 * Bosses live outside this list and never consume the enemy cap.
 */
import { SHADE, SWARMLING, enemyByKind, type Enemy } from '@emberfall/content';
import {
  MAX_ENEMIES,
  MAX_PROJECTILES,
  NIGHT_PHASE,
  circleIntersectsRect,
  lightRadiusForNight,
  resolveCircleObstacles,
  type Vec2,
} from '@emberfall/shared';

import { buildFlowField, sampleDirection } from './flow-field.ts';
import { closeStokeChannel, damageFire } from './stoke.ts';
import {
  CINDER_FUSE_MS,
  CINDER_FUSE_RANGE_PX,
  ENEMY_HP_PER_NIGHT,
  ENEMY_HP_PER_PLAYER,
  FIRE_DAMAGE_RANGE_PX,
  MAX_CONTACT_EVENTS,
  NIGHT_ONE_SWARMLINGS,
  NIGHT_PULSE_MS,
  PLAYER_RADIUS_PX,
  PROJECTILE_LIFETIME_MS,
  arenaOf,
  chooseSpawnPoint,
  distanceSquared,
  killEnemy,
  livingPlayers,
  nearestPlayer,
  presetSettingsFor,
} from './world-helpers.ts';
import type {
  ChaseablePlayer,
  EnemyContactEvent,
  EnemyState,
  ProjectileState,
  WorldState,
} from './world-types.ts';

/**
 * Builds one enemy at an already-chosen point with the night and roster scaling.
 * Kept separate so the dev `spawnAt` cannot duplicate the HP formula.
 */
function createEnemy(
  world: WorldState,
  config: Enemy,
  point: Vec2,
  rosterSize: number,
): EnemyState {
  const playerScale = 1 + ENEMY_HP_PER_PLAYER * Math.max(0, rosterSize - 1);
  const nightScale = 1 + ENEMY_HP_PER_NIGHT * (world.night - 1);
  // Preset scaling covers every non-boss enemy (boss adds included); the boss
  // entity itself is spawned from boss content and never scaled here.
  const hp = config.hp * nightScale * playerScale * presetSettingsFor(world).scalingMultiplier;

  const enemy: EnemyState = {
    id: world.nextEnemyId,
    kind: config.kind,
    x: point.x,
    y: point.y,
    hp,
    maxHp: hp,
    behavior: config.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
  };
  world.nextEnemyId += 1;
  world.enemies.push(enemy);
  return enemy;
}

/**
 * Spawns one enemy of `kind` at a legal point, scaled for the current night and
 * roster size. Returns null at the cap or when no clear point exists.
 *
 * Callers that loop must pass an array: a Map iterator would be consumed by the
 * first spawn.
 */
export function spawnEnemy(
  world: WorldState,
  kind: number,
  players: Iterable<ChaseablePlayer>,
): EnemyState | null {
  const config = enemyByKind(kind);
  if (config === undefined || world.enemies.length >= MAX_ENEMIES) {
    return null;
  }

  const roster = [...players];
  const living = livingPlayers(world, roster);
  const point = chooseSpawnPoint(world, config.radius, living);
  if (point === null) {
    return null;
  }

  return createEnemy(world, config, point, roster.length);
}

/**
 * Dev helper: spawns one enemy of `kind` at exactly `point`, with the same HP
 * scaling as {@link spawnEnemy}. The caller validates the point; an unknown kind
 * or a full field returns null so no caller can exceed {@link MAX_ENEMIES}.
 */
export function spawnEnemyAt(
  world: WorldState,
  kind: number,
  point: Vec2,
  players: Iterable<ChaseablePlayer>,
): EnemyState | null {
  const config = enemyByKind(kind);
  if (config === undefined || world.enemies.length >= MAX_ENEMIES) {
    return null;
  }

  const roster = [...players];
  return createEnemy(world, config, point, roster.length);
}

/**
 * Starts night one once a room has at least one player: the scripted opening
 * pack (one Shade and five Swarmlings) and the first pressure pulse scheduled.
 * A room with no players stays unstarted so its clock cannot run.
 */
export function startCombat(world: WorldState, players: Iterable<ChaseablePlayer>): void {
  if (world.started || world.ended) {
    return;
  }
  const roster = [...players];
  if (roster.length === 0) {
    return;
  }

  world.started = true;
  world.boss = null;
  world.lastBossAttack = null;
  world.night = 1;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = world.nights[0]?.durationMs ?? 0;
  world.dawnRemainingMs = 0;
  world.pulseRemainingMs = NIGHT_PULSE_MS;
  world.carriedPoints = 0;
  for (const state of world.players.values()) {
    state.stokeStartMs = null;
  }
  closeStokeChannel(world);
  world.lightRadius = lightRadiusForNight(
    world.light.baseRadiusPx,
    world.light.shrinkPerNightPx,
    1,
  );

  // The familiar Shade leads so the first enemy every client draws is a shade;
  // night one then spends no pulse points on its tutorial swarm.
  spawnEnemy(world, SHADE.kind, roster);
  for (let spawned = 0; spawned < NIGHT_ONE_SWARMLINGS; spawned += 1) {
    spawnEnemy(world, SWARMLING.kind, roster);
  }
}

export function rebuildFields(world: WorldState, living: readonly ChaseablePlayer[]): void {
  const arena = arenaOf(world);
  const keys = new Set<string>();
  for (const player of living) {
    world.fields.set(player.id, buildFlowField(arena.obstacles, arena.width, arena.height, player));
    keys.add(player.id);
  }
  world.fields.set('fire', buildFlowField(arena.obstacles, arena.width, arena.height, arena.fire));
  keys.add('fire');

  for (const key of world.fields.keys()) {
    if (!keys.has(key)) {
      world.fields.delete(key);
    }
  }
}

/** Moves an enemy one tick along a flow field toward the named target. */
function moveAlongField(
  world: WorldState,
  enemy: EnemyState,
  radius: number,
  speed: number,
  fieldKey: string,
  dtMs: number,
): void {
  const field = world.fields.get(fieldKey);
  if (field === undefined) {
    return;
  }

  const arena = arenaOf(world);
  const direction = sampleDirection(field, arena.width, arena.height, enemy);
  if (direction.x === 0 && direction.y === 0) {
    return;
  }

  const slowFactor = Math.max(0, 1 - (enemy.slowPct ?? 0));
  const stepPx = (speed * slowFactor * dtMs) / 1000;
  const resolved = resolveCircleObstacles(
    { x: enemy.x + direction.x * stepPx, y: enemy.y + direction.y * stepPx },
    enemy,
    radius,
    arena.obstacles,
    arena.width,
    arena.height,
  );
  enemy.x = resolved.x;
  enemy.y = resolved.y;
}

/** Moves an enemy directly away from `target`, resolving obstacles. */
function moveAwayFrom(
  world: WorldState,
  enemy: EnemyState,
  target: Vec2,
  radius: number,
  speed: number,
  dtMs: number,
): void {
  const dx = enemy.x - target.x;
  const dy = enemy.y - target.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return;
  }

  const arena = arenaOf(world);
  const slowFactor = Math.max(0, 1 - (enemy.slowPct ?? 0));
  const stepPx = (speed * slowFactor * dtMs) / 1000;
  const resolved = resolveCircleObstacles(
    { x: enemy.x + (dx / length) * stepPx, y: enemy.y + (dy / length) * stepPx },
    enemy,
    radius,
    arena.obstacles,
    arena.width,
    arena.height,
  );
  enemy.x = resolved.x;
  enemy.y = resolved.y;
}

export function pushContact(contacts: EnemyContactEvent[], event: EnemyContactEvent): void {
  if (contacts.length < MAX_CONTACT_EVENTS) {
    contacts.push(event);
  }
}

/** Chase behaviour: nearest player, or the fire for kinds that gnaw it. */
function advanceChaser(
  world: WorldState,
  enemy: EnemyState,
  config: Enemy,
  living: readonly ChaseablePlayer[],
  dtMs: number,
): void {
  const target = nearestPlayer(enemy, living);
  const fieldKey = target?.id ?? (config.fireDamage > 0 ? 'fire' : undefined);
  if (fieldKey === undefined) {
    return;
  }

  // An enemy already at the fire holds its ground and gnaws instead of walking
  // through the flames.
  const fire = arenaOf(world).fire;
  if (Math.hypot(enemy.x - fire.x, enemy.y - fire.y) <= FIRE_DAMAGE_RANGE_PX) {
    return;
  }

  moveAlongField(world, enemy, config.radius, config.speed, fieldKey, dtMs);
}

/** Charger behaviour: run at the fire, light a fuse, and detonate. */
function advanceCharger(
  world: WorldState,
  enemy: EnemyState,
  config: Enemy,
  simNowMs: number,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  if (enemy.fuseAtMs > 0) {
    if (simNowMs < enemy.fuseAtMs) {
      return;
    }

    damageFire(world, config.fireDamage);
    pushContact(contacts, {
      enemyId: enemy.id,
      x: enemy.x,
      y: enemy.y,
      radius: config.detonateRadiusPx ?? config.radius,
      damage: config.fireDamage,
    });
    killEnemy(world, enemy.id);
    return;
  }

  const fire = arenaOf(world).fire;
  if (Math.hypot(enemy.x - fire.x, enemy.y - fire.y) <= CINDER_FUSE_RANGE_PX) {
    enemy.fuseAtMs = simNowMs + CINDER_FUSE_MS;
    return;
  }

  moveAlongField(world, enemy, config.radius, config.speed, 'fire', dtMs);
}

/** Ranged behaviour: hold the band around `attackRangePx` and lob globs. */
function advanceRanged(
  world: WorldState,
  enemy: EnemyState,
  config: Enemy,
  living: readonly ChaseablePlayer[],
  simNowMs: number,
  dtMs: number,
): void {
  const target = nearestPlayer(enemy, living);
  if (target === null) {
    return;
  }

  const range = config.attackRangePx ?? 0;
  const distance = Math.hypot(target.x - enemy.x, target.y - enemy.y);

  if (distance > range * 1.15) {
    moveAlongField(world, enemy, config.radius, config.speed, target.id, dtMs);
  } else if (distance < range * 0.85) {
    moveAwayFrom(world, enemy, target, config.radius, config.speed, dtMs);
  }

  if (distance <= range && simNowMs >= enemy.nextAttackAtMs) {
    fireProjectile(world, enemy, config, target, simNowMs);
    enemy.nextAttackAtMs = simNowMs + (config.attackCooldownMs ?? 0);
  }
}

/** Adds one glob aimed at `target`; the wire caps projectiles at 24. */
function fireProjectile(
  world: WorldState,
  enemy: EnemyState,
  config: Enemy,
  target: Vec2,
  simNowMs: number,
): void {
  if (world.projectiles.length >= MAX_PROJECTILES) {
    return;
  }

  const dx = target.x - enemy.x;
  const dy = target.y - enemy.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return;
  }

  const speed = config.projectileSpeed ?? 0;
  world.projectiles.push({
    id: world.nextProjectileId,
    kind: enemy.kind,
    x: enemy.x,
    y: enemy.y,
    vx: (dx / length) * speed,
    vy: (dy / length) * speed,
    radius: config.projectileRadius ?? 0,
    damage: config.projectileDamage ?? 0,
    expiresAtMs: simNowMs + PROJECTILE_LIFETIME_MS,
    sourceEnemyId: enemy.id,
  });
  world.nextProjectileId += 1;
}

/** Moves every enemy one tick according to its content behaviour. */
export function advanceEnemies(
  world: WorldState,
  living: readonly ChaseablePlayer[],
  simNowMs: number,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  // A snapshot avoids skipping a neighbour when a detonation removes an entry.
  const snapshot = world.enemies.slice();
  for (const enemy of snapshot) {
    if (world.ended) {
      return;
    }
    const remaining = (enemy.slowRemainingMs ?? 0) - dtMs;
    if (remaining <= 0) {
      enemy.slowRemainingMs = 0;
      enemy.slowPct = 0;
    } else {
      enemy.slowRemainingMs = remaining;
    }

    const config = enemyByKind(enemy.kind);
    if (config === undefined) {
      continue;
    }

    switch (config.behavior) {
      case 'charger':
        advanceCharger(world, enemy, config, simNowMs, dtMs, contacts);
        break;
      case 'ranged':
        advanceRanged(world, enemy, config, living, simNowMs, dtMs);
        break;
      case 'chase':
        advanceChaser(world, enemy, config, living, dtMs);
        break;
    }
  }
}

/**
 * Applies the per-second gnaw of every non-charger with fire damage standing at
 * the fire. Swarmlings and Spitters ignore the fire; a Cinder's damage comes
 * only from its detonation.
 */
export function gnawFire(world: WorldState, dtMs: number): void {
  const fire = arenaOf(world).fire;
  for (const enemy of world.enemies) {
    const config = enemyByKind(enemy.kind);
    if (config === undefined || config.behavior === 'charger' || config.fireDamage <= 0) {
      continue;
    }
    const distance = Math.hypot(enemy.x - fire.x, enemy.y - fire.y);
    if (distance <= FIRE_DAMAGE_RANGE_PX) {
      damageFire(world, (config.fireDamage * dtMs) / 1000);
    }
  }
}

/**
 * Moves every glob, dropping it on a wall, an obstacle, expiry, or a living
 * player. A player hit emits a contact with the glob's radius and damage; the
 * server never touches client-owned HP.
 */
export function stepProjectiles(
  world: WorldState,
  living: readonly ChaseablePlayer[],
  simNowMs: number,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  const arena = arenaOf(world);
  const survivors: ProjectileState[] = [];

  for (const projectile of world.projectiles) {
    if (simNowMs >= projectile.expiresAtMs) {
      continue;
    }

    const x = projectile.x + (projectile.vx * dtMs) / 1000;
    const y = projectile.y + (projectile.vy * dtMs) / 1000;

    if (x < 0 || y < 0 || x > arena.width || y > arena.height) {
      continue;
    }

    let blocked = false;
    for (const obstacle of arena.obstacles) {
      if (circleIntersectsRect({ x, y }, projectile.radius, obstacle)) {
        blocked = true;
        break;
      }
    }
    if (blocked) {
      continue;
    }

    projectile.x = x;
    projectile.y = y;

    const hit = living.some(
      (player) => Math.hypot(player.x - x, player.y - y) <= projectile.radius + PLAYER_RADIUS_PX,
    );
    if (hit) {
      pushContact(contacts, {
        enemyId: projectile.sourceEnemyId,
        x,
        y,
        radius: projectile.radius,
        damage: projectile.damage,
      });
      continue;
    }

    survivors.push(projectile);
  }

  world.projectiles = survivors;
}

/** Emits one contact hitbox per enemy whose per-kind cooldown has elapsed. */
export function collectContacts(
  world: WorldState,
  living: readonly ChaseablePlayer[],
  simNowMs: number,
): EnemyContactEvent[] {
  const contacts: EnemyContactEvent[] = [];

  for (const enemy of world.enemies) {
    if (simNowMs < enemy.nextContactAtMs) {
      continue;
    }
    const config = enemyByKind(enemy.kind);
    if (config === undefined) {
      continue;
    }

    const trigger = config.radius + PLAYER_RADIUS_PX;
    const touching = living.some((player) => distanceSquared(enemy, player) <= trigger * trigger);
    if (!touching) {
      continue;
    }

    pushContact(contacts, {
      enemyId: enemy.id,
      x: enemy.x,
      y: enemy.y,
      radius: config.radius,
      damage: config.contactDamage,
    });
    enemy.nextContactAtMs = simNowMs + config.contactCooldownMs;
  }

  return contacts;
}
