import { MAX_HP, createRng } from '@emberfall/shared';
import { CAMPSITE, DEFAULT_WEAPON_ID, enemyByKind } from '@emberfall/content';
import {
  BASE_PLAYER_MAX_HP,
  createWorld,
  ensurePlayer,
  startCombat,
  type EnemyState,
  type PlayerCombatState,
  type StateReport,
  type WorldState,
} from '../../server/src/sim/world.ts';

export function report(overrides: Partial<StateReport> = {}): StateReport {
  return {
    playerId: 'p1',
    x: 640,
    y: 300,
    hp: MAX_HP,
    downed: false,
    ...overrides,
  };
}

export function downPlayer(world: WorldState, playerId: string): PlayerCombatState {
  const state = ensurePlayer(world, playerId);
  state.hp = 0;
  state.downed = true;
  return state;
}

/** A requester and target standing 10 px apart, well inside revive range. */
export function revivablePositions(): ReadonlyMap<string, { x: number; y: number }> {
  return new Map([
    ['p1', { x: 640, y: 300 }],
    ['p2', { x: 650, y: 300 }],
  ]);
}

export function freshPlayer(): PlayerCombatState {
  return {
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
    lastPosition: { x: CAMPSITE.fire.x, y: CAMPSITE.fire.y },
    stokeStartMs: null,
  };
}

/** A live night-one room with one player standing at the fire. */
export function stokeWorld(): WorldState {
  const world = createWorld(createRng(1));
  ensurePlayer(world, 'p1');
  startCombat(world, [{ id: 'p1', x: CAMPSITE.fire.x, y: CAMPSITE.fire.y }]);
  return world;
}

export function enemyAt(id: number, kind: number): EnemyState {
  const config = enemyByKind(kind);
  if (config === undefined) {
    throw new Error(`no enemy with kind ${kind}`);
  }
  return {
    id,
    kind,
    x: 100,
    y: 300,
    hp: config.hp,
    maxHp: config.hp,
    behavior: config.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
  };
}

export function flareWorld(kinds: readonly number[], charge: number): WorldState {
  const world = stokeWorld();
  world.enemies = kinds.map((kind, index) => enemyAt(index + 1, kind));
  world.flareCharge = charge;
  world.fireHp = 60;
  return world;
}
