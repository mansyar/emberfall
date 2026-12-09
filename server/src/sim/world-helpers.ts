/**
 * Low-level, acyclic building blocks shared by the simulation domain modules.
 *
 * Nothing here imports another `sim` module at runtime except type-only
 * imports, so domain modules may all import downward without forming a cycle.
 */
import {
  DEFAULT_WEAPON_ID,
  PISTOL,
  SHADE,
  SIM,
  arenaById,
  presetSettings,
  type Arena,
  type Boss,
  type PresetSettings,
  type BossAttack,
} from '@emberfall/content';
import {
  DEFAULT_ARENA_ID,
  MAX_EMBERS,
  NIGHT_PHASE,
  circleIntersectsRect,
  type Vec2,
} from '@emberfall/shared';

import { awardKillEmbers, emberWeightForKill } from './embers.ts';
import { BASE_PLAYER_MAX_HP } from './loadout.ts';
import type {
  BossAttackEvent,
  BurnState,
  ChaseablePlayer,
  EnemyState,
  PlayerCombatState,
  WorldState,
} from './world-types.ts';

/** Contract helpers re-exported for existing importers; declared in `@emberfall/shared`. */
export { clamp, PLAYER_RADIUS_PX } from '@emberfall/shared';

/**
 * Content-owned simulation tuning, aliased here so the sim reads one source of
 * truth while existing imports keep working (NFR-7, ADR-002).
 */
export const FIELD_INTERVAL_MS = SIM.fieldIntervalMs;
export const NIGHT_PULSE_MS = SIM.nightPulseMs;
export const CARRIED_POINTS_CAP = SIM.carriedPointsCap;
export const SPAWN_MIN_PLAYER_DISTANCE_PX = SIM.spawnMinPlayerDistancePx;
export const FIRE_DAMAGE_RANGE_PX = SIM.fireDamageRangePx;
export const CINDER_FUSE_RANGE_PX = SIM.cinderFuseRangePx;
export const CINDER_FUSE_MS = SIM.cinderFuseMs;
export const PROJECTILE_LIFETIME_MS = SIM.projectileLifetimeMs;
export const MAX_CONTACT_EVENTS = SIM.maxContactEvents;
export const ENEMY_HP_PER_NIGHT = SIM.enemyHpPerNight;
export const ENEMY_HP_PER_PLAYER = SIM.enemyHpPerPlayer;
export const PULSE_POINTS_PER_PLAYER = SIM.pulsePointsPerPlayer;
export const NIGHT_ONE_SWARMLINGS = SIM.nightOneSwarmlings;

/**
 * Accepted hit reports a player may make in one rolling window. Max cadence
 * (pistol at 5.02 shots/s with pierce 2) yields about 15.1 hits/s, so twenty
 * leaves headroom without removing the global guard entirely.
 */
export const HIT_RATE_LIMIT = 20;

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

/**
 * How long a revived player's client may keep reporting the down state from a
 * packet that was already in flight when the grant (or dawn) landed. The
 * client sends state on an interval, so its first post-revive report may
 * predate the ack; the next report corrects it.
 *
 * `restartRun` arms the same window for every roster player, so the server
 * shell also uses it to absorb a second Restart press.
 */
export const REVIVE_STALE_REPORT_GRACE_MS = 1000;

/** Maximum distance a burning death or Wildfire apply may jump, in pixels. */
export const BURN_SPREAD_RANGE_PX = 120;

/** The locked preset's tuning row for a world (Blaze when unset, as in older literals). */
export function presetSettingsFor(world: WorldState): PresetSettings {
  return presetSettings(world.preset);
}

/** The locked arena for a world (Campsite when unset, as in older literals). */
export function arenaOf(world: WorldState): Arena {
  return arenaById(world.arenaId ?? DEFAULT_ARENA_ID);
}

/** True only while a burn is active; an expired or missing burn is not burning. */
export function isBurning(burn: BurnState | null | undefined): burn is BurnState {
  return burn !== null && burn !== undefined && burn.remainingMs > 0;
}

export function distanceSquared(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** True when `angleRad` falls inside a symmetric arc around `facingRad`. */
export function withinArc(angleRad: number, facingRad: number, arcDeg: number): boolean {
  if (arcDeg >= 360) {
    return true;
  }
  let difference = Math.abs(angleRad - facingRad) % (Math.PI * 2);
  if (difference > Math.PI) {
    difference = Math.PI * 2 - difference;
  }
  return difference <= (arcDeg / 2) * (Math.PI / 180) + 1e-9;
}

/** Pure shape test shared by server fire damage and client-side attack tests. */
export function bossAttackContains(
  attack: Pick<BossAttackEvent, 'x' | 'y' | 'angle' | 'radius' | 'arcDeg'>,
  point: Vec2,
): boolean {
  const dx = point.x - attack.x;
  const dy = point.y - attack.y;
  const distance = Math.hypot(dx, dy);
  if (attack.radius <= 0 || distance > attack.radius) {
    return false;
  }
  if (distance === 0) {
    return true;
  }
  return withinArc(Math.atan2(dy, dx), attack.angle, attack.arcDeg);
}

/** True while a player can be chased and hit. */
export function isTargetable(state: { readonly hp: number; readonly downed: boolean }): boolean {
  return !state.downed && state.hp > 0;
}

/** Clears every active burn when the night ends, a run restarts, or a wipe ends it. */
export function clearBurn(world: WorldState): void {
  for (const enemy of world.enemies) {
    enemy.burn = null;
  }
  if (world.boss !== null) {
    world.boss.burn = null;
  }
}

/** Clears the run's live entities and records a defeat exactly once. */
export function endRun(world: WorldState): void {
  clearBurn(world);
  world.ended = true;
  world.phase = NIGHT_PHASE.defeat;
  world.enemies = [];
  world.boss = null;
  world.lastBossAttack = null;
  world.spawnQueue = [];
  world.projectiles = [];
  world.nightRemainingMs = 0;
  world.dawnRemainingMs = 0;
}

/** Returns the player's combat state, creating it on first sight. */
export function ensurePlayer(world: WorldState, playerId: string): PlayerCombatState {
  const existing = world.players.get(playerId);
  if (existing !== undefined) {
    return existing;
  }

  const state: PlayerCombatState = {
    hp: BASE_PLAYER_MAX_HP,
    shield: 0,
    shieldUntilMs: 0,
    downed: false,
    bleedoutMs: 0,
    revives: 0,
    lastHelpPingAtMs: 0,
    reviveGraceUntilMs: 0,
    kills: 0,
    damage: 0,
    downs: 0,
    embers: 0,
    emberPity: 0,
    loadout: {},
    weaponId: DEFAULT_WEAPON_ID,
    tag: 0,
    offer: [],
    picksRemaining: 0,
    bankedPicks: 0,
    ready: false,
    lastPosition: { x: arenaOf(world).fire.x, y: arenaOf(world).fire.y },
    stokeStartMs: null,
  };
  world.players.set(playerId, state);
  return state;
}

/** Scatters every carried ember at the player's last legal position. */
export function dropCarriedEmbers(
  world: WorldState,
  state: PlayerCombatState,
  position: Vec2,
): void {
  for (let index = 0; index < state.embers; index += 1) {
    if (world.droppedEmbers.length >= MAX_EMBERS) {
      break;
    }
    world.droppedEmbers.push({ id: world.nextEmberId, x: position.x, y: position.y });
    world.nextEmberId += 1;
  }
  state.embers = 0;
}

/**
 * Awards pity for one kill and spawns a ground ember per threshold crossed. The
 * pity is consumed even when the ground cap refuses the ember.
 */
export function awardEmberDrop(
  world: WorldState,
  state: PlayerCombatState,
  kind: number,
  position: Vec2,
): void {
  const award = awardKillEmbers(
    state.emberPity,
    emberWeightForKill(kind),
    world.fireHp,
    world.fireMaxHp,
  );
  state.emberPity = award.pity;

  for (let drop = 0; drop < award.drops; drop += 1) {
    if (world.droppedEmbers.length >= MAX_EMBERS) {
      break;
    }
    world.droppedEmbers.push({ id: world.nextEmberId, x: position.x, y: position.y });
    world.nextEmberId += 1;
  }
}

/** Counts one kill for a player; Phase 4 calls this on an accepted death. */
export function recordKill(world: WorldState, playerId: string): void {
  ensurePlayer(world, playerId).kills += 1;
}

export function findEnemy(world: WorldState, enemyId: number): EnemyState | undefined {
  return world.enemies.find((enemy) => enemy.id === enemyId);
}

/** Living players as chase targets, taken from the authoritative roster. */
export function rosterChaseTargets(world: WorldState): ChaseablePlayer[] {
  return [...world.players.entries()]
    .filter(([, state]) => isTargetable(state))
    .map(([id, state]) => ({ id, x: state.lastPosition.x, y: state.lastPosition.y }));
}

export function livingPlayers(
  world: WorldState,
  players: readonly ChaseablePlayer[],
): ChaseablePlayer[] {
  const living: ChaseablePlayer[] = [];
  for (const player of players) {
    const state = world.players.get(player.id);
    if (state !== undefined && isTargetable(state)) {
      living.push(player);
    }
  }
  return living;
}

export function nearestPlayer(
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

export function farFromPlayers(point: Vec2, living: readonly ChaseablePlayer[]): boolean {
  for (const player of living) {
    if (Math.hypot(point.x - player.x, point.y - player.y) <= SPAWN_MIN_PLAYER_DISTANCE_PX) {
      return false;
    }
  }
  return true;
}

export function clearOfObstacles(
  point: Vec2,
  radius: number,
  arena: Arena = arenaById(DEFAULT_ARENA_ID),
): boolean {
  for (const obstacle of arena.obstacles) {
    if (circleIntersectsRect(point, radius, obstacle)) {
      return false;
    }
  }
  return true;
}

/**
 * Picks one of the arena's spawn points, preferring points more than 220 px
 * from every living player and clear for this kind's body. Falls back to any
 * clear point, then to null. The random draw keeps a seed reproducible.
 */
export function chooseSpawnPoint(
  world: WorldState,
  radius: number,
  living: readonly ChaseablePlayer[],
): Vec2 | null {
  const arena = arenaOf(world);
  const far = arena.spawnPoints.filter((point) => farFromPlayers(point, living));
  const farClear = far.filter((point) => clearOfObstacles(point, radius, arena));
  const anyClear = arena.spawnPoints.filter((point) => clearOfObstacles(point, radius, arena));
  const open = farClear.length > 0 ? farClear : anyClear;
  if (open.length === 0) {
    return null;
  }

  const index = Math.min(open.length - 1, Math.floor(world.random() * open.length));
  return open[index] ?? null;
}

/** Finds a boss attack by its content id; the attack array order is not contractual. */
export function bossAttack<Id extends BossAttack['id']>(
  config: Boss,
  id: Id,
): Extract<BossAttack, { id: Id }> | undefined {
  return config.attacks.find(
    (attack): attack is Extract<BossAttack, { id: Id }> => attack.id === id,
  );
}

/** Removes an enemy; deaths are final for the night and an unknown id is a no-op. */
export function killEnemy(world: WorldState, enemyId: number): boolean {
  const index = world.enemies.findIndex((enemy) => enemy.id === enemyId);
  if (index === -1) {
    return false;
  }
  world.enemies.splice(index, 1);
  return true;
}

/** Dev helper: removes every enemy, queued spawn, and enemy projectile. */
export function clearEnemies(world: WorldState): void {
  world.enemies = [];
  world.spawnQueue = [];
  world.projectiles = [];
}
