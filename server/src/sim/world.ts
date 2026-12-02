/**
 * Server-owned combat state for one room.
 *
 * The fire and every player's health live here. Like `shared/src/geometry.ts`
 * this module is pure: no sockets, no clock, and no Bun APIs, so it can be
 * tested directly and reused by later phases.
 *
 * Position remains client-owned (GDD §16). A state report is normalized and run
 * through the shared collision math before the caller stores it.
 */
import { CAMPSITE, PISTOL, SHADE } from '@emberfall/content';
import { MAX_HP, circleIntersectsRect, resolveCircleObstacles, type Vec2 } from '@emberfall/shared';

import { buildFlowField, sampleDirection } from './flow-field.ts';

/** Matches the client avatar, so both sides resolve the arena identically. */
export const PLAYER_RADIUS_PX = 6;

/** How often every target's flow field is rebuilt. */
export const FIELD_INTERVAL_MS = 200;

/** Shades the arena holds at once. The wire cap leaves headroom beyond this. */
export const MAX_SHADES = 6;

/** Shades present when combat starts. */
export const INITIAL_SHADES = 3;

/** One ramp spawn every five seconds until the cap. */
export const SPAWN_INTERVAL_MS = 5000;

/** A fresh spawn never appears closer than this to a living player. */
export const SPAWN_MIN_PLAYER_DISTANCE_PX = 220;

/** A Shade this close to the fire gnaws it. */
export const FIRE_DAMAGE_RANGE_PX = 24;

/** Fire damage per second for each Shade in range. */
export const FIRE_DAMAGE_PER_SECOND = 4;

/** Accepted hit reports a player may make in one rolling window. */
export const HIT_RATE_LIMIT = 5;

/** Delay before a due respawn that found no clear point tries again. */
export const SPAWN_RETRY_MS = 1000;

/** The rolling window for {@link HIT_RATE_LIMIT}. */
export const HIT_RATE_WINDOW_MS = 1000;

/** Shot origins kept per player, so a late hit can still name its own shot. */
export const SHOT_ORIGIN_HISTORY = 16;

/**
 * How far a reported shot origin may sit from the server-tracked avatar: the
 * 8 px muzzle plus about 50 ms of dash movement.
 */
export const SHOT_ORIGIN_TOLERANCE_PX = 64;

/**
 * Projectile and enemy radii a hit may span beyond pistol range. The client
 * fires from its muzzle and expires at `PISTOL.range` there; a range check from
 * the shot origin needs this tolerance to accept the same shots.
 */
export const HIT_RANGE_TOLERANCE_PX = PISTOL.projectileRadius + SHADE.radius;

/** Enemy body plus player body: the contact trigger distance. */
export const CONTACT_RADIUS_PX = SHADE.radius + PLAYER_RADIUS_PX;

/** Per-player combat state that the server owns. */
export interface PlayerCombatState {
  hp: number;
  downed: boolean;
  kills: number;
}

/** One server-owned enemy. Max HP is content-owned and never leaves the server. */
export interface EnemyState {
  id: number;
  kind: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  nextContactAtMs: number;
}

/** A contact hitbox for the client to resolve against its own avatar. */
export interface EnemyContactEvent {
  readonly enemyId: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
}

/** Why a hit report was refused; the client only learns accepted or not. */
export type HitRejection = 'rate' | 'no_enemy' | 'damage' | 'range' | 'downed';

/** The verdict on one hit report. A rejection never changes enemy HP. */
export type HitOutcome =
  | { readonly accepted: false; readonly reason: HitRejection; readonly enemyHp: number }
  | { readonly accepted: true; readonly enemyHp: number; readonly killed: boolean };

/** A player position the simulation may chase, as the room stores it. */
export interface ChaseablePlayer {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

/** Everything the server owns for one room's combat. */
export interface WorldState {
  fireHp: number;
  fireMaxHp: number;
  ended: boolean;
  players: Map<string, PlayerCombatState>;
  enemies: EnemyState[];
  nextEnemyId: number;
  started: boolean;
  nextSpawnAtMs: number;
  pendingRespawns: number[];
  nextFieldAtMs: number;
  fields: Map<string, Uint16Array>;
  /** Last accepted shot sequence per player, so a replayed shot is ignored. */
  shotSeq: Map<string, number>;
  /** Recent accepted shot origins per player, keyed by sequence, oldest first. */
  shotOrigins: Map<string, Map<number, Vec2>>;
  /** Accepted hit timestamps per player for the rolling rate bucket. */
  hitTimes: Map<string, number[]>;
  random: () => number;
}

/** The parts of a client `state` report this module needs. */
export interface StateReport {
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly downed: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/**
 * A fresh room: a full fire, no players, no enemies, and the room still running.
 *
 * The random source is required so a room is reproducible from its seed; there
 * is deliberately no unseeded default (TypeScript style guide §4).
 */
export function createWorld(random: () => number): WorldState {
  const fireHp = CAMPSITE.fire.hp;
  return {
    fireHp,
    fireMaxHp: fireHp,
    ended: false,
    players: new Map(),
    enemies: [],
    nextEnemyId: 1,
    started: false,
    nextSpawnAtMs: 0,
    pendingRespawns: [],
    nextFieldAtMs: 0,
    fields: new Map(),
    shotSeq: new Map(),
    shotOrigins: new Map(),
    hitTimes: new Map(),
    random,
  };
}

/** Returns the player's combat state, creating it on first sight. */
export function ensurePlayer(world: WorldState, playerId: string): PlayerCombatState {
  const existing = world.players.get(playerId);
  if (existing !== undefined) {
    return existing;
  }

  const state: PlayerCombatState = { hp: MAX_HP, downed: false, kills: 0 };
  world.players.set(playerId, state);
  return state;
}

/** Drops a player's combat state and every map keyed by that player. */
export function removePlayer(world: WorldState, playerId: string): void {
  world.players.delete(playerId);
  world.shotSeq.delete(playerId);
  world.shotOrigins.delete(playerId);
  world.hitTimes.delete(playerId);
}

/**
 * Normalizes a reported HP/downed pair and resolves the reported position
 * against the campsite. The caller writes the returned position to the room.
 */
export function applyReport(world: WorldState, previous: Vec2, report: StateReport): Vec2 {
  const state = ensurePlayer(world, report.playerId);

  const hp = Number.isFinite(report.hp) ? clamp(report.hp, 0, MAX_HP) : 0;
  const downed = report.downed || hp <= 0;
  state.hp = downed ? 0 : hp;
  state.downed = downed;

  return resolveCircleObstacles(
    { x: report.x, y: report.y },
    previous,
    PLAYER_RADIUS_PX,
    CAMPSITE.obstacles,
    CAMPSITE.width,
    CAMPSITE.height,
  );
}

/**
 * Applies damage to the fire, clamped at zero, and ends the room when the fire
 * goes out. Returns the damage actually applied.
 */
export function damageFire(world: WorldState, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 0;
  }

  const applied = Math.min(amount, Math.max(world.fireHp, 0));
  world.fireHp -= applied;
  if (world.fireHp <= 0) {
    world.fireHp = 0;
    world.ended = true;
  }
  return applied;
}

/** Phase 3 retarget hook: Shades ignore a downed or empty player. */
export function isTargetable(state: PlayerCombatState): boolean {
  return !state.downed && state.hp > 0;
}

/**
 * Ends the room once when the fire is out or every player is not targetable.
 * An empty room stays open so a dropped player can rejoin until the sweep.
 */
export function evaluateEnd(world: WorldState, players: Iterable<{ id: string }>): void {
  if (world.ended) {
    return;
  }
  if (world.fireHp <= 0) {
    world.ended = true;
    return;
  }

  let sawPlayer = false;
  for (const { id } of players) {
    sawPlayer = true;
    const state = world.players.get(id);
    if (state !== undefined && isTargetable(state)) {
      return;
    }
  }

  if (sawPlayer) {
    world.ended = true;
  }
}

/** Counts one kill for a player; Phase 4 calls this on an accepted death. */
export function recordKill(world: WorldState, playerId: string): void {
  ensurePlayer(world, playerId).kills += 1;
}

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
  }
}

function findEnemy(world: WorldState, enemyId: number): EnemyState | undefined {
  return world.enemies.find((enemy) => enemy.id === enemyId);
}

/**
 * Validates one hit report and applies it when accepted. Checks run in a fixed
 * order so a refusal is deterministic and never mutates HP:
 *
 * 1. `rate` — the per-player bucket admits at most {@link HIT_RATE_LIMIT}
 *    accepted hits per {@link HIT_RATE_WINDOW_MS}; only accepted hits count.
 * 2. `downed` — the shooter must exist and be targetable.
 * 3. `no_enemy` — the id must still name a live enemy.
 * 4. `damage` — finite, positive, and no more than one pistol round.
 * 5. `range` — the hit must be within pistol range plus the collision radii of
 *    the accepted shot origin for its sequence; a hit without a matching shot
 *    is measured from the reporter's position.
 *
 * An accepted hit clamps at 0 HP and removes the enemy through
 * {@link killEnemy}, which is idempotent, then counts one kill.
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
  const cutoffMs = nowMs - HIT_RATE_WINDOW_MS;
  const recent = (world.hitTimes.get(playerId) ?? []).filter((atMs) => atMs > cutoffMs);
  world.hitTimes.set(playerId, recent);

  if (recent.length >= HIT_RATE_LIMIT) {
    return { accepted: false, reason: 'rate', enemyHp: findEnemy(world, enemyId)?.hp ?? 0 };
  }

  const shooter = world.players.get(playerId);
  if (shooter === undefined || !isTargetable(shooter)) {
    return { accepted: false, reason: 'downed', enemyHp: findEnemy(world, enemyId)?.hp ?? 0 };
  }

  const enemy = findEnemy(world, enemyId);
  if (enemy === undefined) {
    return { accepted: false, reason: 'no_enemy', enemyHp: 0 };
  }

  if (!Number.isFinite(damage) || damage <= 0 || damage > PISTOL.damage) {
    return { accepted: false, reason: 'damage', enemyHp: enemy.hp };
  }

  const shotOrigin = seq === undefined ? undefined : world.shotOrigins.get(playerId)?.get(seq);
  const measuredFrom = shotOrigin ?? from;
  if (
    Math.hypot(enemy.x - measuredFrom.x, enemy.y - measuredFrom.y) >
    PISTOL.range + HIT_RANGE_TOLERANCE_PX
  ) {
    return { accepted: false, reason: 'range', enemyHp: enemy.hp };
  }

  enemy.hp -= Math.min(damage, enemy.hp);
  const killed = enemy.hp <= 0;
  if (killed) {
    enemy.hp = 0;
    killEnemy(world, enemyId, nowMs);
    recordKill(world, playerId);
  }

  recent.push(nowMs);
  return { accepted: true, enemyHp: enemy.hp, killed };
}

function distanceSquared(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function livingPlayers(world: WorldState, players: Iterable<ChaseablePlayer>): ChaseablePlayer[] {
  const living: ChaseablePlayer[] = [];
  for (const player of players) {
    const state = world.players.get(player.id);
    if (state !== undefined && isTargetable(state)) {
      living.push(player);
    }
  }
  return living;
}

function nearestPlayer(
  enemy: EnemyState,
  living: readonly ChaseablePlayer[],
): ChaseablePlayer | null {
  let nearest: ChaseablePlayer | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const player of living) {
    const distance = distanceSquared(enemy, player);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = player;
    }
  }
  return nearest;
}

function farFromPlayers(point: Vec2, living: readonly ChaseablePlayer[]): boolean {
  for (const player of living) {
    if (Math.hypot(point.x - player.x, point.y - player.y) <= SPAWN_MIN_PLAYER_DISTANCE_PX) {
      return false;
    }
  }
  return true;
}

function clearOfObstacles(point: Vec2): boolean {
  for (const obstacle of CAMPSITE.obstacles) {
    if (circleIntersectsRect(point, SHADE.radius, obstacle)) {
      return false;
    }
  }
  return true;
}

/**
 * Spawns one Shade at an edge point more than 220 px from every living player,
 * then pushes it. Returns null at the cap or when no point is clear.
 */
export function spawnShade(
  world: WorldState,
  players: Iterable<ChaseablePlayer>,
  nowMs: number,
): EnemyState | null {
  void nowMs;
  if (world.enemies.length >= MAX_SHADES) {
    return null;
  }

  const living = livingPlayers(world, players);
  const points = CAMPSITE.spawnPoints;
  const far = points.filter((point) => farFromPlayers(point, living));
  const candidates = far.length > 0 ? far : points;
  const open = candidates.filter(clearOfObstacles);
  if (open.length === 0) {
    return null;
  }

  const index = Math.min(open.length - 1, Math.floor(world.random() * open.length));
  const point = open[index] ?? open[0];
  if (point === undefined) {
    return null;
  }

  const enemy: EnemyState = {
    id: world.nextEnemyId,
    kind: SHADE.kind,
    x: point.x,
    y: point.y,
    hp: SHADE.hp,
    maxHp: SHADE.hp,
    nextContactAtMs: 0,
  };
  world.nextEnemyId += 1;
  world.enemies.push(enemy);
  return enemy;
}

/** Starts the night once: the opening pack, then a ramp every five seconds. */
export function startCombat(
  world: WorldState,
  players: Iterable<ChaseablePlayer>,
  nowMs: number,
): void {
  if (world.started) {
    return;
  }
  world.started = true;
  for (let spawned = 0; spawned < INITIAL_SHADES; spawned += 1) {
    spawnShade(world, players, nowMs);
  }
  world.nextSpawnAtMs = nowMs + SPAWN_INTERVAL_MS;
}

/** Removes an enemy and queues its respawn; an unknown id is a no-op. */
export function killEnemy(world: WorldState, enemyId: number, nowMs: number): boolean {
  const index = world.enemies.findIndex((enemy) => enemy.id === enemyId);
  if (index === -1) {
    return false;
  }
  world.enemies.splice(index, 1);
  world.pendingRespawns.push(nowMs + SHADE.respawnMs);
  return true;
}

function rebuildFields(world: WorldState, living: readonly ChaseablePlayer[]): void {
  const keys = new Set<string>();
  for (const player of living) {
    world.fields.set(
      player.id,
      buildFlowField(CAMPSITE.obstacles, CAMPSITE.width, CAMPSITE.height, player),
    );
    keys.add(player.id);
  }
  world.fields.set(
    'fire',
    buildFlowField(CAMPSITE.obstacles, CAMPSITE.width, CAMPSITE.height, CAMPSITE.fire),
  );
  keys.add('fire');

  for (const key of world.fields.keys()) {
    if (!keys.has(key)) {
      world.fields.delete(key);
    }
  }
}

/** Moves every Shade one tick along its target's field, resolving obstacles. */
function advanceEnemies(world: WorldState, living: readonly ChaseablePlayer[], dtMs: number): void {
  const stepPx = (SHADE.speed * dtMs) / 1000;
  for (const enemy of world.enemies) {
    const target = nearestPlayer(enemy, living);
    const field = world.fields.get(target?.id ?? 'fire');
    if (field === undefined) {
      continue;
    }

    const fireDistance = Math.hypot(enemy.x - CAMPSITE.fire.x, enemy.y - CAMPSITE.fire.y);
    if (fireDistance <= FIRE_DAMAGE_RANGE_PX) {
      continue;
    }

    const direction = sampleDirection(field, CAMPSITE.width, CAMPSITE.height, enemy);
    if (direction.x === 0 && direction.y === 0) {
      continue;
    }

    const resolved = resolveCircleObstacles(
      { x: enemy.x + direction.x * stepPx, y: enemy.y + direction.y * stepPx },
      enemy,
      SHADE.radius,
      CAMPSITE.obstacles,
      CAMPSITE.width,
      CAMPSITE.height,
    );
    enemy.x = resolved.x;
    enemy.y = resolved.y;
  }
}

/** Applies the per-second gnaw of every Shade standing at the fire. */
function gnawFire(world: WorldState, dtMs: number): void {
  const damage = (FIRE_DAMAGE_PER_SECOND * dtMs) / 1000;
  for (const enemy of world.enemies) {
    const distance = Math.hypot(enemy.x - CAMPSITE.fire.x, enemy.y - CAMPSITE.fire.y);
    if (distance <= FIRE_DAMAGE_RANGE_PX) {
      damageFire(world, damage);
    }
  }
}

/** Emits one contact hitbox per enemy whose 500 ms cooldown has elapsed. */
function collectContacts(
  world: WorldState,
  living: readonly ChaseablePlayer[],
  nowMs: number,
): EnemyContactEvent[] {
  const contacts: EnemyContactEvent[] = [];
  for (const enemy of world.enemies) {
    if (nowMs < enemy.nextContactAtMs) {
      continue;
    }
    const touching = living.some(
      (player) => distanceSquared(enemy, player) <= CONTACT_RADIUS_PX * CONTACT_RADIUS_PX,
    );
    if (!touching) {
      continue;
    }
    contacts.push({
      enemyId: enemy.id,
      x: enemy.x,
      y: enemy.y,
      radius: SHADE.radius,
      damage: SHADE.contactDamage,
    });
    enemy.nextContactAtMs = nowMs + SHADE.contactCooldownMs;
  }
  return contacts;
}

/**
 * One simulation tick: retarget fields, spawn, chase, gnaw, and contact.
 *
 * An ended room clears its Shades once and stays quiet. An empty room freezes
 * so the fire cannot die while nobody is present.
 */
export function stepWorld(
  world: WorldState,
  players: Iterable<ChaseablePlayer>,
  nowMs: number,
  dtMs: number,
): EnemyContactEvent[] {
  if (world.ended) {
    world.enemies = [];
    world.pendingRespawns = [];
    return [];
  }

  const roster = [...players];
  if (roster.length === 0) {
    return [];
  }
  const living = livingPlayers(world, roster);

  if (nowMs >= world.nextFieldAtMs) {
    rebuildFields(world, living);
    world.nextFieldAtMs = nowMs + FIELD_INTERVAL_MS;
  }

  const remainingRespawns: number[] = [];
  for (const dueAt of world.pendingRespawns) {
    if (dueAt > nowMs) {
      remainingRespawns.push(dueAt);
      continue;
    }
    if (spawnShade(world, roster, nowMs) === null) {
      remainingRespawns.push(nowMs + SPAWN_RETRY_MS);
    }
  }
  world.pendingRespawns = remainingRespawns;

  if (world.started && nowMs >= world.nextSpawnAtMs) {
    if (world.enemies.length < MAX_SHADES) {
      spawnShade(world, roster, nowMs);
    }
    world.nextSpawnAtMs += SPAWN_INTERVAL_MS;
  }

  advanceEnemies(world, living, dtMs);
  gnawFire(world, dtMs);

  if (world.fireHp <= 0) {
    world.ended = true;
    world.enemies = [];
    world.pendingRespawns = [];
    return [];
  }

  return collectContacts(world, living, nowMs);
}
