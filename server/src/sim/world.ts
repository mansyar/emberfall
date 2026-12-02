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
import { CAMPSITE } from '@emberfall/content';
import { MAX_HP, resolveCircleObstacles, type Vec2 } from '@emberfall/shared';

/** Matches the client avatar, so both sides resolve the arena identically. */
export const PLAYER_RADIUS_PX = 6;

/** Per-player combat state that the server owns. */
export interface PlayerCombatState {
  hp: number;
  downed: boolean;
  kills: number;
}

/** Everything the server owns for one room's combat. */
export interface WorldState {
  fireHp: number;
  fireMaxHp: number;
  ended: boolean;
  players: Map<string, PlayerCombatState>;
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

/** A fresh room: a full fire, no players, and the room still running. */
export function createWorld(): WorldState {
  const fireHp = CAMPSITE.fire.hp;
  return {
    fireHp,
    fireMaxHp: fireHp,
    ended: false,
    players: new Map(),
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

/** Drops a player's combat state; an unknown id is a no-op. */
export function removePlayer(world: WorldState, playerId: string): void {
  world.players.delete(playerId);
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
