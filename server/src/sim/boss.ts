/**
 * Boss spawning, phase transitions, attacks, and stepping.
 *
 * Attack hitboxes are broadcast for clients to resolve; only fire damage is
 * applied here. Timers are simulated, never wall-clock.
 */
import {
  CAMPSITE,
  bossByKind,
  bossHpForPlayers,
  enemyByKind,
  type Boss,
  type BossAttack,
} from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  resolveCircleObstacles,
  type BossAttackKind,
} from '@emberfall/shared';

import { sampleDirection } from './flow-field.ts';
import { spawnEnemyAt } from './enemies.ts';
import { damageFire } from './stoke.ts';
import {
  bossAttack,
  bossAttackContains,
  chooseSpawnPoint,
  clearOfObstacles,
  rosterChaseTargets,
} from './world-helpers.ts';
import type { BossAttackEvent, BossEntity, WorldState } from './world-types.ts';

/**
 * Brings a boss into the world at a clear spawn point. The id comes from the
 * shared enemy id space so clients can report it as `enemyId` without a new
 * wire type, but the boss stays outside `world.enemies` and its cap.
 */
export function spawnBoss(world: WorldState, config: Boss, simNowMs: number): BossEntity | null {
  const point = chooseSpawnPoint(world, config.radius, rosterChaseTargets(world));
  if (point === null) {
    return null;
  }

  const maxHp = bossHpForPlayers(config, world.players.size);
  // Summons start on their own phase-one gate, not on the enrage timer.
  const summon = bossAttack(config, 'summon');
  const nextSummonAtMs = simNowMs + (summon?.phase1CooldownMs ?? config.enrage.atMs);
  const boss: BossEntity = {
    id: world.nextEnemyId,
    kind: config.kind,
    x: point.x,
    y: point.y,
    hp: maxHp,
    maxHp,
    phase: BOSS_PHASE.one,
    state: BOSS_STATE.warning,
    shieldUp: true,
    burn: null,
    weakPointUntilMs: 0,
    staggerUntilMs: 0,
    warningUntilMs: simNowMs + config.warningMs,
    enragedAtMs: simNowMs + config.enrage.atMs,
    enraged: false,
    nextSummonAtMs,
    rewardsPaid: false,
    attackKind: BOSS_ATTACK_KIND.none,
    attackUntilMs: 0,
    attackImpactMs: 0,
    nextAttackAtMs: 0,
    facingRad: Math.atan2(CAMPSITE.fire.y - point.y, CAMPSITE.fire.x - point.x),
    attackStartedAtMs: 0,
    attackResolved: false,
    attackCooldownUntilMs: [0, 0, 0, 0, nextSummonAtMs],
    attackId: 0,
  };
  world.nextEnemyId += 1;
  world.boss = boss;
  return boss;
}

/** Switches the Warden to phase two once its HP crosses the content threshold. */
export function enterPhaseTwo(world: WorldState, boss: BossEntity, simNowMs: number): void {
  const config = bossByKind(boss.kind);
  if (config === undefined) {
    return;
  }
  boss.phase = BOSS_PHASE.two;
  boss.state = BOSS_STATE.staggered;
  boss.shieldUp = false;
  boss.staggerUntilMs = simNowMs + config.staggerMs;
  boss.weakPointUntilMs = simNowMs + config.weakPointMs;
  const summon = bossAttack(config, 'summon');
  if (summon !== undefined) {
    const nextSummonAtMs = simNowMs + summon.phase2CooldownMs;
    boss.nextSummonAtMs = nextSummonAtMs;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = nextSummonAtMs;
  }
  boss.attackKind = BOSS_ATTACK_KIND.none;
  boss.attackUntilMs = 0;
  boss.attackImpactMs = 0;
  boss.attackStartedAtMs = 0;
  boss.attackResolved = false;
  boss.attackId = 0;
  boss.nextAttackAtMs = boss.staggerUntilMs;
  world.boss = boss;
}

/** Maps a wire attack kind to its content id. */
function bossAttackForKind(config: Boss, kind: BossAttackKind): BossAttack | undefined {
  switch (kind) {
    case BOSS_ATTACK_KIND.bash:
      return bossAttack(config, 'bash');
    case BOSS_ATTACK_KIND.wall:
      return bossAttack(config, 'wall');
    case BOSS_ATTACK_KIND.slam:
      return bossAttack(config, 'slam');
    case BOSS_ATTACK_KIND.summon:
      return bossAttack(config, 'summon');
    default:
      return undefined;
  }
}

/** True when the phase and shield permit one attack kind, regardless of cooldown. */
function bossAttackReadyIgnoringCooldown(boss: BossEntity, kind: BossAttackKind): boolean {
  if (kind === BOSS_ATTACK_KIND.slam) {
    return boss.phase === BOSS_PHASE.two;
  }
  if (kind === BOSS_ATTACK_KIND.wall) {
    return boss.shieldUp && boss.phase === BOSS_PHASE.one;
  }
  return true;
}

/** True when the boss may start one attack kind at this sim time. */
function bossAttackReady(boss: BossEntity, kind: BossAttackKind, simNowMs: number): boolean {
  return (
    simNowMs >= (boss.attackCooldownUntilMs[kind] ?? 0) &&
    bossAttackReadyIgnoringCooldown(boss, kind)
  );
}

/**
 * Starts one attack at the current sim time. A deterministic seam for tests and
 * dev verbs; the natural scheduler calls it once the boss reaches the standoff.
 */
export function startBossAttack(
  world: WorldState,
  kind: BossAttackKind,
  simNowMs: number,
): boolean {
  if (kind === BOSS_ATTACK_KIND.none) {
    return false;
  }
  const boss = world.boss;
  if (
    boss === null ||
    boss.state !== BOSS_STATE.active ||
    boss.attackKind !== BOSS_ATTACK_KIND.none
  ) {
    return false;
  }
  // An in-flight summon may finish, but enrage never starts another one.
  if (kind === BOSS_ATTACK_KIND.summon && boss.enraged) {
    return false;
  }
  const config = bossByKind(boss.kind);
  const attack = config === undefined ? undefined : bossAttackForKind(config, kind);
  if (config === undefined || attack === undefined || !bossAttackReady(boss, kind, simNowMs)) {
    return false;
  }

  let impactAtMs: number;
  let untilMs: number;
  let baseCooldownMs: number;
  let event: BossAttackEvent;
  switch (attack.id) {
    case 'bash':
      impactAtMs = simNowMs + attack.windupMs;
      untilMs = impactAtMs + attack.activeMs + attack.recoveryMs;
      baseCooldownMs = attack.cooldownMs;
      event = {
        attackId: world.nextBossAttackId,
        kind,
        x: boss.x,
        y: boss.y,
        angle: boss.facingRad,
        startedAtSimMs: simNowMs,
        impactAtSimMs: impactAtMs,
        radius: attack.rangePx,
        arcDeg: attack.arcDeg,
        damage: attack.playerDamage,
        fireDamage: attack.fireDamage,
        knockback: attack.knockbackPx,
      };
      break;
    case 'wall':
      impactAtMs = simNowMs + attack.windupMs + attack.durationMs;
      untilMs = impactAtMs + attack.recoveryMs;
      baseCooldownMs = attack.cooldownMs;
      event = {
        attackId: world.nextBossAttackId,
        kind,
        x: boss.x,
        y: boss.y,
        angle: boss.facingRad,
        startedAtSimMs: simNowMs,
        impactAtSimMs: impactAtMs,
        radius: 0,
        arcDeg: attack.blockArcDeg,
        damage: 0,
        fireDamage: 0,
        knockback: 0,
      };
      break;
    case 'slam':
      impactAtMs = simNowMs + attack.windupMs;
      untilMs = impactAtMs + attack.activeMs + attack.recoveryMs;
      baseCooldownMs = attack.cooldownMs;
      event = {
        attackId: world.nextBossAttackId,
        kind,
        x: boss.x,
        y: boss.y,
        angle: 0,
        startedAtSimMs: simNowMs,
        impactAtSimMs: impactAtMs,
        radius: attack.radiusPx,
        arcDeg: 360,
        damage: attack.playerDamage,
        fireDamage: attack.fireDamage,
        knockback: 0,
      };
      break;
    case 'summon':
      impactAtMs = simNowMs + attack.windupMs;
      untilMs = impactAtMs;
      baseCooldownMs =
        boss.phase === BOSS_PHASE.two ? attack.phase2CooldownMs : attack.phase1CooldownMs;
      event = {
        attackId: world.nextBossAttackId,
        kind,
        x: boss.x,
        y: boss.y,
        angle: boss.facingRad,
        startedAtSimMs: simNowMs,
        impactAtSimMs: impactAtMs,
        radius: 0,
        arcDeg: 360,
        damage: 0,
        fireDamage: 0,
        knockback: 0,
      };
      break;
    default:
      // New content-only attack ids have no wire kind until Phase 3 wires them.
      return false;
  }

  boss.attackKind = kind;
  boss.attackStartedAtMs = simNowMs;
  boss.attackResolved = false;
  boss.attackImpactMs = impactAtMs;
  boss.attackUntilMs = untilMs;
  boss.attackCooldownUntilMs[kind] =
    untilMs + (boss.enraged ? baseCooldownMs * (1 - config.enrage.cooldownPct) : baseCooldownMs);
  if (attack.id === 'summon') {
    boss.nextSummonAtMs = boss.attackCooldownUntilMs[kind] ?? untilMs + baseCooldownMs;
  }
  boss.nextAttackAtMs = untilMs;
  boss.attackId = world.nextBossAttackId;
  world.nextBossAttackId += 1;
  world.lastBossAttack = event;
  return true;
}

/** Marches the boss along the fire field, optionally at a reduced speed. */
function marchBoss(
  world: WorldState,
  boss: BossEntity,
  config: Boss,
  distance: number,
  dtMs: number,
  speedPct = 1,
): void {
  if (distance <= config.standoffPx) {
    return;
  }
  const field = world.fields.get('fire');
  if (field === undefined) {
    return;
  }
  const direction = sampleDirection(field, CAMPSITE.width, CAMPSITE.height, boss);
  if (direction.x === 0 && direction.y === 0) {
    return;
  }

  const slowFactor = Math.max(0, 1 - (boss.slowPct ?? 0));
  const speed =
    config.speed *
    (boss.phase === BOSS_PHASE.two ? 1 + config.phase2SpeedPct : 1) *
    speedPct *
    slowFactor;
  const stepPx = Math.min((speed * dtMs) / 1000, distance - config.standoffPx);
  const resolved = resolveCircleObstacles(
    { x: boss.x + direction.x * stepPx, y: boss.y + direction.y * stepPx },
    boss,
    config.radius,
    CAMPSITE.obstacles,
    CAMPSITE.width,
    CAMPSITE.height,
  );
  boss.x = resolved.x;
  boss.y = resolved.y;
}

/**
 * Spawns a capped ring of adds around the boss after a summon's wind-up. Pulse
 * trash is not counted, but `spawnEnemyAt` still enforces `MAX_ENEMIES`.
 */
function resolveSummon(world: WorldState, boss: BossEntity, config: Boss): void {
  const summon = bossAttack(config, 'summon');
  if (summon === undefined) {
    return;
  }
  const phaseTwo = boss.phase === BOSS_PHASE.two;
  const kind = phaseTwo ? summon.phase2Kind : summon.phase1Kind;
  const add = enemyByKind(kind);
  if (add === undefined) {
    return;
  }

  const adds = world.enemies.filter((enemy) => enemy.bossAdd === true);
  let available = summon.totalCap - adds.length;
  if (!phaseTwo) {
    const swarmlings = adds.filter((enemy) => enemy.kind === summon.phase1Kind).length;
    available = Math.min(available, summon.phase1Cap - swarmlings);
  }
  const count = Math.min(
    phaseTwo ? summon.phase2Count : summon.phase1Count,
    Math.max(0, available),
  );
  if (count === 0) {
    return;
  }

  const ringPx = config.radius + add.radius + 8;
  const roster = rosterChaseTargets(world);
  const usedAngles = new Set<number>();
  for (let spawned = 0; spawned < count; spawned += 1) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const index = (spawned + attempt) % 8;
      if (usedAngles.has(index)) {
        continue;
      }
      const angle = boss.facingRad + (index * Math.PI) / 4;
      const point = {
        x: boss.x + Math.cos(angle) * ringPx,
        y: boss.y + Math.sin(angle) * ringPx,
      };
      if (
        point.x - add.radius < 0 ||
        point.y - add.radius < 0 ||
        point.x + add.radius > CAMPSITE.width ||
        point.y + add.radius > CAMPSITE.height ||
        !clearOfObstacles(point, add.radius)
      ) {
        continue;
      }
      const enemy = spawnEnemyAt(world, kind, point, roster);
      if (enemy !== null) {
        enemy.bossAdd = true;
        usedAngles.add(index);
        break;
      }
    }
  }
}

/**
 * One boss tick. Timers are simulated, never wall-clock. The body faces the
 * fire, attacks from its standoff, and otherwise marches along the fire flow
 * field. Attack hitboxes are broadcast for clients to resolve; only fire damage
 * is applied here.
 */
export function advanceBoss(
  world: WorldState,
  boss: BossEntity,
  config: Boss,
  simNowMs: number,
  dtMs: number,
): void {
  // A Dawn Bell slow drains here and scales only `marchBoss`; windups, attack
  // deadlines, and telegraphs keep their original simulated timing.
  const remaining = (boss.slowRemainingMs ?? 0) - dtMs;
  if (remaining <= 0) {
    boss.slowRemainingMs = 0;
    boss.slowPct = 0;
  } else {
    boss.slowRemainingMs = remaining;
  }

  if (boss.state === BOSS_STATE.warning) {
    if (simNowMs >= boss.warningUntilMs) {
      boss.state = BOSS_STATE.active;
    }
    return;
  }
  if (boss.state === BOSS_STATE.staggered) {
    if (simNowMs >= boss.staggerUntilMs) {
      boss.state = BOSS_STATE.active;
    }
    return;
  }
  if (boss.state !== BOSS_STATE.active) {
    return;
  }

  if (!boss.enraged && simNowMs >= boss.enragedAtMs) {
    boss.enraged = true;
    for (let index = 0; index < boss.attackCooldownUntilMs.length; index += 1) {
      const untilMs = boss.attackCooldownUntilMs[index] ?? 0;
      const remainingMs = Math.max(0, untilMs - simNowMs);
      boss.attackCooldownUntilMs[index] = simNowMs + remainingMs * (1 - config.enrage.cooldownPct);
    }
    boss.nextSummonAtMs =
      boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] ?? boss.nextSummonAtMs;
  }

  boss.facingRad = Math.atan2(CAMPSITE.fire.y - boss.y, CAMPSITE.fire.x - boss.x);
  const distance = Math.hypot(boss.x - CAMPSITE.fire.x, boss.y - CAMPSITE.fire.y);

  if (boss.attackKind !== BOSS_ATTACK_KIND.none) {
    const attack = bossAttackForKind(config, boss.attackKind);
    if (!boss.attackResolved && simNowMs >= boss.attackImpactMs) {
      if (attack?.id === 'bash' || attack?.id === 'slam') {
        const shape = {
          x: boss.x,
          y: boss.y,
          angle: attack.id === 'slam' ? 0 : boss.facingRad,
          radius: attack.id === 'bash' ? attack.rangePx : attack.radiusPx,
          arcDeg: attack.id === 'bash' ? attack.arcDeg : 360,
        };
        if (bossAttackContains(shape, CAMPSITE.fire)) {
          damageFire(world, attack.fireDamage);
        }
        if (attack.id === 'slam') {
          boss.weakPointUntilMs = simNowMs + config.weakPointMs;
        }
        boss.attackResolved = true;
      } else if (attack?.id === 'summon') {
        resolveSummon(world, boss, config);
        boss.attackResolved = true;
      }
    }

    if (simNowMs >= boss.attackUntilMs) {
      boss.attackKind = BOSS_ATTACK_KIND.none;
      boss.attackStartedAtMs = 0;
      boss.attackImpactMs = 0;
      boss.attackUntilMs = 0;
      boss.attackResolved = false;
      boss.attackId = 0;
      return;
    }

    if (boss.attackKind === BOSS_ATTACK_KIND.wall) {
      const wall = bossAttack(config, 'wall');
      if (
        wall !== undefined &&
        simNowMs >= boss.attackStartedAtMs + wall.windupMs &&
        simNowMs < boss.attackImpactMs
      ) {
        marchBoss(world, boss, config, distance, dtMs, wall.speedPct);
      }
    }
    return;
  }

  // The GDD marches the Warden to a standoff before it attacks. Starting from
  // spawn would fire a 70 px cone at a fire hundreds of pixels away.
  if (distance > config.standoffPx + 1 || simNowMs < boss.nextAttackAtMs) {
    marchBoss(world, boss, config, distance, dtMs);
    return;
  }

  // One fixed priority order; phase and availability filter it rather than
  // reorder it, so Wall preempts Bash in phase 1 and Slam preempts it in phase 2.
  const order: BossAttackKind[] = [
    BOSS_ATTACK_KIND.summon,
    BOSS_ATTACK_KIND.wall,
    BOSS_ATTACK_KIND.slam,
    BOSS_ATTACK_KIND.bash,
  ];
  for (const kind of order) {
    if (!bossAttackReady(boss, kind, simNowMs)) {
      continue;
    }
    if (kind === BOSS_ATTACK_KIND.summon && boss.enraged) {
      continue;
    }
    if (startBossAttack(world, kind, simNowMs)) {
      return;
    }
  }

  const enabled = order.filter(
    (kind) =>
      !(kind === BOSS_ATTACK_KIND.summon && boss.enraged) &&
      bossAttackReadyIgnoringCooldown(boss, kind),
  );
  if (enabled.length > 0) {
    boss.nextAttackAtMs = Math.min(...enabled.map((kind) => boss.attackCooldownUntilMs[kind] ?? 0));
  }
  marchBoss(world, boss, config, distance, dtMs);
}
