/**
 * Server-authoritative burn damage over time and one-hop Wildfire spread.
 *
 * Burn lives on the target, never on the shooter: a Burn tick keeps damaging
 * even after its applier goes down, and lethal ticks credit that applier. Burn
 * ignores the Warden's Shield Wall once the boss is alight, because the wall
 * only rejects incoming shots, not damage already on the target.
 */
import { bossByKind } from '@emberfall/content';
import { BOSS_PHASE, BOSS_STATE, type Vec2 } from '@emberfall/shared';

import { enterPhaseTwo } from './boss.ts';
import { killBoss } from './nights.ts';
import {
  BURN_SPREAD_RANGE_PX,
  awardEmberDrop,
  distanceSquared,
  ensurePlayer,
  findEnemy,
  isBurning,
  killEnemy,
  recordKill,
} from './world-helpers.ts';
import type { BurnState, EnemyState, WorldState } from './world-types.ts';

/** Applies or refreshes Burn on one enemy, optionally igniting one neighbour. */
export function applyBurnToEnemy(
  world: WorldState,
  enemy: EnemyState,
  dps: number,
  durationMs: number,
  applierId: string,
  spreadCount: number,
  allowSpread = true,
): void {
  if (dps <= 0 || durationMs <= 0) {
    return;
  }

  const previous = enemy.burn;
  const wasBurning = isBurning(previous);
  enemy.burn = {
    dps: Math.max(previous?.dps ?? 0, dps),
    remainingMs: wasBurning ? Math.max(previous?.remainingMs ?? 0, durationMs) : durationMs,
    applierId,
    spreadCount: Math.max(previous?.spreadCount ?? 0, spreadCount),
  };

  if (!wasBurning && allowSpread && spreadCount > 0) {
    spreadBurnFrom(world, enemy, enemy.id, dps, durationMs, applierId, spreadCount);
  }
}

/** Applies or refreshes Burn on the boss; the Shield Wall cannot stop it. */
export function applyBurnToBoss(
  world: WorldState,
  boss: WorldState['boss'],
  dps: number,
  durationMs: number,
  applierId: string,
  spreadCount: number,
  allowSpread = true,
): void {
  if (dps <= 0 || durationMs <= 0 || boss === null) {
    return;
  }

  const previous = boss.burn;
  const wasBurning = isBurning(previous);
  boss.burn = {
    dps: Math.max(previous?.dps ?? 0, dps),
    remainingMs: wasBurning ? Math.max(previous?.remainingMs ?? 0, durationMs) : durationMs,
    applierId,
    spreadCount: Math.max(previous?.spreadCount ?? 0, spreadCount),
  };

  if (!wasBurning && allowSpread && spreadCount > 0) {
    spreadBurnFrom(world, boss, boss.id, dps, durationMs, applierId, spreadCount);
  }
}

/**
 * Ignites up to `spreadCount` nearest live, unburned targets within 120 px of
 * the source. Spread targets carry `spreadCount: 0`, so neither an apply nor a
 * death can cascade beyond this single hop.
 */
export function spreadBurnFrom(
  world: WorldState,
  origin: Vec2,
  sourceId: number,
  dps: number,
  durationMs: number,
  applierId: string,
  spreadCount: number,
  allowSpread = false,
): void {
  if (dps <= 0 || durationMs <= 0 || spreadCount <= 0) {
    return;
  }

  const rangeSquared = BURN_SPREAD_RANGE_PX * BURN_SPREAD_RANGE_PX;
  const candidates: Array<{ enemy: EnemyState | null; distance: number }> = [];
  for (const enemy of world.enemies) {
    if (enemy.id === sourceId || enemy.hp <= 0 || isBurning(enemy.burn)) {
      continue;
    }
    const distance = distanceSquared(origin, enemy);
    if (distance <= rangeSquared) {
      candidates.push({ enemy, distance });
    }
  }
  const boss = world.boss;
  if (
    boss !== null &&
    boss.id !== sourceId &&
    boss.hp > 0 &&
    boss.state !== BOSS_STATE.warning &&
    !isBurning(boss.burn) &&
    distanceSquared(origin, boss) <= rangeSquared
  ) {
    candidates.push({ enemy: null, distance: distanceSquared(origin, boss) });
  }

  candidates.sort((a, b) => a.distance - b.distance);
  for (const candidate of candidates.slice(0, spreadCount)) {
    if (candidate.enemy !== null) {
      applyBurnToEnemy(world, candidate.enemy, dps, durationMs, applierId, 0, allowSpread);
    } else if (boss !== null) {
      applyBurnToBoss(world, boss, dps, durationMs, applierId, 0, allowSpread);
    }
  }
}

/** Spreads once on a burning death, using the dying target's last position. */
export function spreadBurnOnDeath(
  world: WorldState,
  position: Vec2,
  sourceId: number,
  burn: BurnState | null,
): void {
  if (!isBurning(burn) || burn.spreadCount <= 0) {
    return;
  }
  spreadBurnFrom(
    world,
    position,
    sourceId,
    burn.dps,
    Math.max(burn.remainingMs, 1),
    burn.applierId,
    burn.spreadCount,
  );
}

/** Advances every active burn by `dtMs`; must be called only during a night. */
export function stepBurn(world: WorldState, dtMs: number): void {
  if (dtMs <= 0) {
    return;
  }

  // Iterate ids: a lethal tick removes the enemy, and Wildfire can burn others.
  for (const enemyId of world.enemies.map((enemy) => enemy.id)) {
    const enemy = findEnemy(world, enemyId);
    if (enemy === undefined) {
      continue;
    }
    const burn = enemy.burn;
    if (!isBurning(burn) || enemy.hp <= 0) {
      continue;
    }
    const tick = burn.dps * (dtMs / 1000);
    const applied = Math.min(tick, Math.max(0, enemy.hp));
    enemy.hp -= tick;
    const applier = ensurePlayer(world, burn.applierId);
    applier.damage = (applier.damage ?? 0) + applied;
    if (enemy.hp <= 0) {
      const position = { x: enemy.x, y: enemy.y };
      killEnemy(world, enemyId);
      recordKill(world, burn.applierId);
      awardEmberDrop(world, ensurePlayer(world, burn.applierId), enemy.kind, position);
      spreadBurnOnDeath(world, position, enemyId, burn);
      continue;
    }
    enemy.burn = burn.remainingMs > dtMs ? { ...burn, remainingMs: burn.remainingMs - dtMs } : null;
  }

  const boss = world.boss;
  if (boss === null) {
    return;
  }
  const burn = boss.burn;
  if (!isBurning(burn)) {
    boss.burn = null;
    return;
  }

  const bossTick = burn.dps * (dtMs / 1000);
  const bossApplied = Math.min(bossTick, Math.max(0, boss.hp));
  boss.hp -= bossTick;
  const bossApplier = ensurePlayer(world, burn.applierId);
  bossApplier.damage = (bossApplier.damage ?? 0) + bossApplied;
  if (boss.hp <= 0) {
    killBoss(world, boss, { x: boss.x, y: boss.y });
    return;
  }
  boss.burn = burn.remainingMs > dtMs ? { ...burn, remainingMs: burn.remainingMs - dtMs } : null;

  if (boss.phase === BOSS_PHASE.one) {
    const config = bossByKind(boss.kind);
    if (config !== undefined && boss.hp <= boss.maxHp * config.phase2AtPct) {
      enterPhaseTwo(world, boss, world.simTimeMs);
    }
  }
}
