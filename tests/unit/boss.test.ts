import { describe, expect, it } from 'vitest';

import {
  BASE_MAX_HP,
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  MAX_EMBERS,
  MAX_ENEMIES,
  MAX_HP,
  NIGHT_PHASE,
  circleIntersectsRect,
  createRng,
} from '@emberfall/shared';
import {
  CAMPSITE,
  CINDER,
  GAUNT,
  NIGHTS,
  RUN,
  SHADE,
  SWARMLING,
  WARDEN,
  bossById,
  bossByKind,
  bossHpForPlayers,
  validateContent,
} from '@emberfall/content';

import { bossesWith, nightsWith } from './content-fixtures.ts';
import { drainSpawnQueue } from '../../server/src/sim/nights.ts';

import {
  PLAYER_RADIUS_PX,
  acceptHit,
  applyReport,
  bossAttackContains,
  createWorld,
  damageFire,
  ensurePlayer,
  jumpToNight,
  spawnBoss,
  spawnEnemy,
  spendPulse,
  startBossAttack,
  stepWorld,
  type BossEntity,
  type ChaseablePlayer,
  type EnemyContactEvent,
  type WorldState,
} from '../../server/src/sim/world.ts';

const LONG_NIGHTS = NIGHTS.map((night) => ({ ...night, durationMs: 3_600_000 }));

function rosterFor(ids: readonly string[]): ChaseablePlayer[] {
  return ids.map((id) => ({ id, x: CAMPSITE.fire.x, y: CAMPSITE.fire.y }));
}

/** A started night-five room with the Warden already spawned at sim time zero. */
function bossWorld(ids: readonly string[] = ['p1']): WorldState {
  const world = createWorld(() => 0, { nights: LONG_NIGHTS });
  const roster = rosterFor(ids);
  for (const player of roster) {
    ensurePlayer(world, player.id);
  }
  world.started = true;
  world.night = 5;
  world.phase = NIGHT_PHASE.night;
  world.nightRemainingMs = LONG_NIGHTS[4]?.durationMs ?? 3_600_000;
  world.pulseRemainingMs = 3_600_000;
  const boss = spawnBoss(world, WARDEN, world.simTimeMs);
  expect(boss).not.toBeNull();
  return world;
}

function activeBoss(world: WorldState): NonNullable<WorldState['boss']> {
  const boss = world.boss;
  expect(boss).not.toBeNull();
  if (boss === null) {
    throw new Error('Expected a boss');
  }
  boss.state = BOSS_STATE.active;
  boss.warningUntilMs = 0;
  return boss;
}

function hitBoss(world: WorldState, bossId: number, damage = 8): ReturnType<typeof acceptHit> {
  const boss = world.boss;
  if (boss === null) {
    throw new Error('Expected a boss');
  }
  return acceptHit(world, 'p1', bossId, damage, { x: boss.x, y: boss.y }, world.wallClockMs);
}

/** An active boss `distancePx` to the left of the fire, facing it. */
function rangedBoss(world: WorldState, distancePx = 50): BossEntity {
  const boss = activeBoss(world);
  boss.x = CAMPSITE.fire.x - distancePx;
  boss.y = CAMPSITE.fire.y;
  boss.facingRad = 0;
  return boss;
}

/** Advances the sim by exact 50 ms ticks, starting from the last wall clock. */
function stepTicks(world: WorldState, ticks: number): void {
  let nowMs = world.wallClockMs;
  for (let tick = 0; tick < ticks; tick += 1) {
    nowMs += 50;
    stepWorld(world, rosterFor(['p1']), nowMs, 50);
  }
}

type DrainedAttack = NonNullable<WorldState['lastBossAttack']>;

/** Mirrors server.ts: drain the single event slot once per tick. */
function stepTicksWithEvents(world: WorldState, ticks: number): DrainedAttack[] {
  const events: DrainedAttack[] = [];
  let nowMs = world.wallClockMs;
  for (let tick = 0; tick < ticks; tick += 1) {
    nowMs += 50;
    stepWorld(world, rosterFor(['p1']), nowMs, 50);
    if (world.lastBossAttack !== null) {
      events.push(world.lastBossAttack);
      world.lastBossAttack = null;
    }
  }
  return events;
}

describe('boss content and spawn (FR-2)', () => {
  it('scales max HP linearly with the roster', () => {
    expect(bossHpForPlayers(WARDEN, 1)).toBe(1600);
    expect(bossHpForPlayers(WARDEN, 2)).toBe(2400);
    expect(bossHpForPlayers(WARDEN, 3)).toBe(3200);
    expect(bossHpForPlayers(WARDEN, 4)).toBe(4000);
    expect(bossWorld(['p1', 'p2']).boss?.maxHp).toBe(2400);
  });

  it('spawns from the night table only on boss nights, at a wire u16 id outside the enemy list', () => {
    const world = createWorld(createRng(1), { nights: LONG_NIGHTS });
    ensurePlayer(world, 'p1');

    expect(jumpToNight(world, 4)).toBe(true);
    expect(world.boss).toBeNull();
    expect(jumpToNight(world, 6)).toBe(true);
    expect(world.boss).toBeNull();

    expect(jumpToNight(world, 5)).toBe(true);
    const boss = world.boss;
    expect(boss).not.toBeNull();
    if (boss === null) {
      return;
    }
    expect(boss.kind).toBe(6);
    expect(boss.id).toBeGreaterThan(0);
    expect(boss.id).toBeLessThanOrEqual(65535);
    expect(world.enemies.some((enemy) => enemy.id === boss.id)).toBe(false);
    expect(boss.hp).toBe(1600);
    expect(boss.shieldUp).toBe(true);
    expect(boss.phase).toBe(BOSS_PHASE.one);
    expect(boss.state).toBe(BOSS_STATE.warning);
    expect(boss.warningUntilMs).toBe(WARDEN.warningMs);
  });

  it('starts the next boss night from the dawn clock', () => {
    const world = createWorld(createRng(2), { nights: LONG_NIGHTS });
    ensurePlayer(world, 'p1');
    expect(jumpToNight(world, 4)).toBe(true);
    world.phase = NIGHT_PHASE.dawn;
    world.dawnRemainingMs = 0;

    stepWorld(world, rosterFor(['p1']), 0, 50);
    expect(world.night).toBe(5);
    expect(world.phase).toBe(NIGHT_PHASE.night);
    expect(world.boss?.state).toBe(BOSS_STATE.warning);
  });
});

describe('Gaunt content definition (FR-1, FR-9)', () => {
  it('locks the unique identity and two-phase tuning contract', () => {
    expect(GAUNT.id).toBe('gaunt');
    expect(GAUNT.kind).toBe(7);
    expect(GAUNT.kind).not.toBe(WARDEN.kind);
    expect(GAUNT.hpBase).toBe(1800);
    expect(GAUNT.hpPerExtraPlayerPct).toBe(0.5);
    expect(GAUNT.phase2AtPct).toBe(0.6);
    expect(GAUNT.speed).toBe(42);
    expect(GAUNT.phase2SpeedPct).toBe(WARDEN.phase2SpeedPct);
    expect(GAUNT.enrage).toEqual({ atMs: 120000, cooldownPct: 0.25 });
    expect(GAUNT.bossNightPressurePct).toBe(0.5);
  });

  it('declares a wide sweep and a circle in phase one, plus a triple circle in phase two', () => {
    expect(GAUNT.attacks.map((attack) => attack.id)).toEqual([
      'reaping_sweep',
      'grave_slam',
      'triple_grave',
    ]);
    const sweep = GAUNT.attacks[0];
    const slam = GAUNT.attacks[1];
    const triple = GAUNT.attacks[2];
    expect(sweep).toMatchObject({ arcDeg: 140, cooldownMs: 3500, rangePx: 80 });
    expect(slam).toMatchObject({ radiusPx: 90, cooldownMs: 6000 });
    expect(slam).not.toHaveProperty('phase');
    expect(triple).toMatchObject({ circles: 3, intervalMs: 350, cooldownMs: 9000, phase: 2 });
  });

  it('scales Gaunt max HP by 50% for every extra player', () => {
    expect([1, 2, 3, 4].map((players) => bossHpForPlayers(GAUNT, players))).toEqual([
      1800, 2700, 3600, 4500,
    ]);
  });

  it('ships the Gaunt in the bundle and marks night 7 with it', () => {
    expect(bossById('gaunt')).toEqual(GAUNT);
    expect(bossByKind(GAUNT.kind)).toEqual(GAUNT);
    expect(NIGHTS[6]).toEqual({ night: 7, durationMs: 80000, pulsePoints: 11, bossId: 'gaunt' });
  });

  it('spawns the Gaunt from the night table on night 7', () => {
    const world = createWorld(createRng(3), { nights: LONG_NIGHTS });
    ensurePlayer(world, 'p1');

    expect(jumpToNight(world, 7)).toBe(true);
    expect(world.boss?.kind).toBe(GAUNT.kind);
    expect(world.boss?.hp).toBe(GAUNT.hpBase);
    expect(world.boss?.state).toBe(BOSS_STATE.warning);
  });
});

describe('boss content validation (FR-1, FR-2)', () => {
  it('rejects duplicate boss ids', () => {
    expect(() => validateContent(bossesWith([WARDEN, GAUNT, { ...GAUNT }]))).toThrow(/boss ids/);
  });

  it('rejects duplicate boss kinds', () => {
    const bosses = [WARDEN, GAUNT, { ...GAUNT, id: 'other', name: 'Other' }];
    expect(() => validateContent(bossesWith(bosses))).toThrow(/boss kinds/);
  });

  it('rejects a night that references an unknown boss', () => {
    const nights = NIGHTS.map((night) =>
      night.night === 7 ? { ...night, bossId: 'missing' } : night,
    );

    expect(() => validateContent(nightsWith(nights))).toThrow(/night boss/);
  });

  it('rejects a boss with an incomplete or duplicated attack set', () => {
    expect(() =>
      validateContent(bossesWith([WARDEN, { ...GAUNT, attacks: GAUNT.attacks.slice(0, 2) }])),
    ).toThrow(/attacks/);
    expect(() =>
      validateContent(
        bossesWith([WARDEN, { ...GAUNT, attacks: [GAUNT.attacks[0], ...GAUNT.attacks] }]),
      ),
    ).toThrow(/attacks/);
  });
});

describe('boss warning, movement, and soft push (FR-4)', () => {
  it('is untargetable during the one-second warning and active afterwards', () => {
    const world = bossWorld();
    const boss = world.boss;
    if (boss === null) {
      return;
    }

    const early = hitBoss(world, boss.id);
    expect(early).toEqual({ accepted: false, reason: 'no_enemy', enemyHp: 1600 });
    expect(boss.hp).toBe(1600);

    stepWorld(world, rosterFor(['p1']), 0, 50);
    expect(world.boss?.state).toBe(BOSS_STATE.warning);

    world.simTimeMs = 1000;
    stepWorld(world, rosterFor(['p1']), 1000, 50);
    expect(world.boss?.state).toBe(BOSS_STATE.active);

    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true, enemyHp: 1592 });
  });

  it('marches to the fire standoff and never gnaws it', () => {
    const world = bossWorld();
    const boss = activeBoss(world);
    boss.x = CAMPSITE.fire.x - 200;
    boss.y = CAMPSITE.fire.y;
    const fireHp = world.fireHp;

    for (let tick = 0; tick < 80; tick += 1) {
      const nowMs = (tick + 1) * 50;
      stepWorld(world, rosterFor(['p1']), nowMs, 50);
    }

    const distance = Math.hypot(boss.x - CAMPSITE.fire.x, boss.y - CAMPSITE.fire.y);
    expect(distance).toBeGreaterThanOrEqual(WARDEN.standoffPx - 1);
    expect(distance).toBeLessThanOrEqual(WARDEN.standoffPx + 1);
    expect(world.fireHp).toBe(fireHp);
  });

  it('moves thirty percent faster in phase two', () => {
    const first = bossWorld();
    const firstBoss = activeBoss(first);
    firstBoss.x = CAMPSITE.fire.x - 200;
    firstBoss.y = CAMPSITE.fire.y;
    first.simTimeMs = 1000;
    stepWorld(first, rosterFor(['p1']), 1000, 1000);
    const phaseOneStep = CAMPSITE.fire.x - 200 - firstBoss.x;

    const second = bossWorld();
    const secondBoss = activeBoss(second);
    secondBoss.x = CAMPSITE.fire.x - 200;
    secondBoss.y = CAMPSITE.fire.y;
    secondBoss.phase = BOSS_PHASE.two;
    second.simTimeMs = 1000;
    stepWorld(second, rosterFor(['p1']), 1000, 1000);
    const phaseTwoStep = CAMPSITE.fire.x - 200 - secondBoss.x;

    expect(-phaseOneStep).toBeCloseTo(WARDEN.speed, 5);
    expect(-phaseTwoStep).toBeCloseTo(WARDEN.speed * (1 + WARDEN.phase2SpeedPct), 5);
  });

  it('soft-pushes a player out of the boss body', () => {
    const world = bossWorld();
    const boss = activeBoss(world);
    const pushed = applyReport(world, CAMPSITE.fire, {
      playerId: 'p1',
      x: boss.x,
      y: boss.y,
      hp: MAX_HP,
      downed: false,
    });

    expect(Math.hypot(pushed.x - boss.x, pushed.y - boss.y)).toBeCloseTo(
      WARDEN.radius + PLAYER_RADIUS_PX,
      5,
    );
    expect(pushed.x).toBeGreaterThanOrEqual(PLAYER_RADIUS_PX);
    expect(pushed.x).toBeLessThanOrEqual(CAMPSITE.width - PLAYER_RADIUS_PX);
  });
});

describe('boss phase transition (AC-7)', () => {
  it('staggers, shatters the shield, opens a four-second weak point, and switches phase at 60%', () => {
    const world = bossWorld();
    const boss = activeBoss(world);
    world.simTimeMs = 500;

    boss.weakPointUntilMs = 0;
    boss.hp = Math.floor(boss.maxHp * WARDEN.phase2AtPct) + 9;
    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true });
    expect(boss.phase).toBe(BOSS_PHASE.one);

    boss.hp = boss.maxHp * WARDEN.phase2AtPct;
    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true });

    expect(boss.phase).toBe(BOSS_PHASE.two);
    expect(boss.state).toBe(BOSS_STATE.staggered);
    expect(boss.shieldUp).toBe(false);
    expect(boss.staggerUntilMs).toBe(500 + WARDEN.staggerMs);
    expect(boss.weakPointUntilMs).toBe(500 + WARDEN.weakPointMs);
    expect(boss.attackKind).toBe(BOSS_ATTACK_KIND.none);

    // The weak point is live during the stagger: a staggered boss is targetable.
    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true });

    world.simTimeMs = 500 + WARDEN.staggerMs - 1;
    stepWorld(world, rosterFor(['p1']), world.simTimeMs, 50);
    expect(world.boss?.state).toBe(BOSS_STATE.staggered);

    world.simTimeMs = 500 + WARDEN.staggerMs;
    stepWorld(world, rosterFor(['p1']), world.simTimeMs, 50);
    expect(world.boss?.state).toBe(BOSS_STATE.active);

    world.simTimeMs = 500 + WARDEN.weakPointMs;
    expect(world.boss?.weakPointUntilMs).toBeLessThanOrEqual(world.simTimeMs);
  });
});

describe('boss death and rewards (AC-10)', () => {
  it('pays embers, fire heal, and one banked pick to every connected player, downed included', () => {
    const world = bossWorld(['p1', 'p2']);
    const boss = activeBoss(world);
    const healthy = ensurePlayer(world, 'p1');
    const downed = ensurePlayer(world, 'p2');
    downed.downed = true;
    downed.hp = 0;
    downed.bankedPicks = 1;
    world.fireHp = 50;
    boss.hp = 8;
    const corpse = { x: boss.x, y: boss.y };

    const outcome = hitBoss(world, boss.id);
    expect(outcome).toMatchObject({ accepted: true, killed: true, enemyHp: 0 });
    expect(world.boss).toBeNull();
    expect(world.phase).toBe(NIGHT_PHASE.dawn);
    expect(world.droppedEmbers).toHaveLength(3);
    for (const ember of world.droppedEmbers) {
      expect(ember.x).toBe(corpse.x);
      expect(ember.y).toBe(corpse.y);
    }
    expect(world.fireHp).toBe(50 + WARDEN.rewards.fireHeal + RUN.dawnFireHeal);
    expect(healthy.picksRemaining).toBe(1 + WARDEN.rewards.bankedPicks);
    expect(downed.picksRemaining).toBe(1 + 1 + WARDEN.rewards.bankedPicks);
    expect(downed.downed).toBe(false);
    expect(boss.rewardsPaid).toBe(true);
  });

  it('refuses a second killing hit and pays nothing twice', () => {
    const world = bossWorld();
    const boss = activeBoss(world);
    boss.hp = 8;
    const corpse = { x: boss.x, y: boss.y };

    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true, killed: true });
    const fireHp = world.fireHp;
    const embers = world.droppedEmbers.length;
    expect(acceptHit(world, 'p1', boss.id, 8, corpse, world.wallClockMs)).toEqual({
      accepted: false,
      reason: 'no_enemy',
      enemyHp: 0,
    });
    expect(world.droppedEmbers).toHaveLength(embers);
    expect(world.fireHp).toBe(fireHp);
    expect(world.phase).toBe(NIGHT_PHASE.dawn);
    expect(boss.rewardsPaid).toBe(true);
    expect(world.droppedEmbers.length).toBeLessThanOrEqual(MAX_EMBERS);
  });
});

describe('boss attack geometry (FR-5, FR-7)', () => {
  it('includes the cone and circle shapes, boundaries, and full-circle arcs', () => {
    const cone = { x: 0, y: 0, angle: 0, radius: 70, arcDeg: 90 };
    expect(bossAttackContains(cone, { x: 70, y: 0 })).toBe(true);
    expect(bossAttackContains(cone, { x: 71, y: 0 })).toBe(false);
    expect(bossAttackContains(cone, { x: 70 / Math.SQRT2, y: 70 / Math.SQRT2 })).toBe(true);
    expect(bossAttackContains(cone, { x: 0, y: 70 })).toBe(false);
    expect(bossAttackContains({ ...cone, arcDeg: 360 }, { x: -70, y: 0 })).toBe(true);
    expect(bossAttackContains({ ...cone, radius: 0 }, { x: 0, y: 0 })).toBe(false);
    // The attack centre itself is inside, whatever the facing.
    expect(bossAttackContains(cone, { x: 0, y: 0 })).toBe(true);
    // Angles wrap across the ±π seam: facing 3.5 rad vs a point due east is
    // 159° away the short way round, inside a 340° arc.
    expect(bossAttackContains({ ...cone, angle: 3.5, arcDeg: 340 }, { x: 70, y: 0 })).toBe(true);
  });

  it('opens a 90 degree / 70 px Bash cone, emits one event, and damages fire once', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 50);
    const playerHp = world.players.get('p1')?.hp;

    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, world.simTimeMs)).toBe(true);
    expect(world.lastBossAttack).toEqual({
      attackId: 1,
      kind: BOSS_ATTACK_KIND.bash,
      x: boss.x,
      y: boss.y,
      angle: 0,
      startedAtSimMs: 0,
      impactAtSimMs: 700,
      radius: 70,
      arcDeg: 90,
      damage: 18,
      fireDamage: 10,
      knockback: 80,
    });
    expect(boss.attackId).toBe(1);
    expect(boss.attackUntilMs).toBe(1320);
    expect(boss.nextAttackAtMs).toBe(1320);
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash]).toBe(1320 + 3500);
    expect(world.players.get('p1')?.hp).toBe(playerHp);

    stepTicks(world, 13);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp);
    stepTicks(world, 2);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 10);
    stepTicks(world, 8);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 10);
  });

  it('spares the fire when it is outside the Bash cone', () => {
    const world = bossWorld();
    rangedBoss(world, 100);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, world.simTimeMs)).toBe(true);
    stepTicks(world, 15);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp);
  });

  it('resolves Slam as a 90 px circle only in phase two and opens the weak point', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 80);

    expect(startBossAttack(world, BOSS_ATTACK_KIND.slam, world.simTimeMs)).toBe(false);
    boss.phase = BOSS_PHASE.two;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.slam, world.simTimeMs)).toBe(true);
    expect(world.lastBossAttack).toMatchObject({
      kind: BOSS_ATTACK_KIND.slam,
      angle: 0,
      startedAtSimMs: 0,
      impactAtSimMs: 800,
      radius: 90,
      arcDeg: 360,
      damage: 25,
      fireDamage: 15,
      knockback: 0,
    });
    expect(boss.attackUntilMs).toBe(1850);
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.slam]).toBe(1850 + 6000);

    stepTicks(world, 16);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp);
    stepTicks(world, 1);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 15);
    expect(boss.weakPointUntilMs).toBe(800 + WARDEN.weakPointMs);
    expect(boss.attackResolved).toBe(true);
  });

  it('spares the fire when Slam is out of range', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 100);
    boss.phase = BOSS_PHASE.two;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.slam, world.simTimeMs)).toBe(true);
    stepTicks(world, 17);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp);
  });

  it('enforces the Bash cooldown boundary and stops the body while attacking', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    const startX = boss.x;

    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 0)).toBe(true);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 100)).toBe(false);
    stepTicks(world, 28);
    expect(boss.x).toBe(startX);
    expect(boss.attackKind).toBe(BOSS_ATTACK_KIND.none);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 4819)).toBe(false);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 4820)).toBe(true);
  });

  it('refuses none, gates summon, and rejects attacks during warning or stagger', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 50);

    expect(startBossAttack(world, BOSS_ATTACK_KIND.none, 0)).toBe(false);
    // Summon is a real attack now, but its phase-one gate is still 12 s away.
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(false);
    boss.state = BOSS_STATE.warning;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 0)).toBe(false);
    boss.state = BOSS_STATE.staggered;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 0)).toBe(false);
    boss.state = BOSS_STATE.active;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 0)).toBe(true);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.wall, 0)).toBe(false);
  });
});

describe('shield wall (FR-6)', () => {
  it('holds a 120 degree front arc for 3 s at half movement speed', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    const control = bossWorld();
    const controlBoss = rangedBoss(control, 200);

    expect(startBossAttack(world, BOSS_ATTACK_KIND.wall, 0)).toBe(true);
    expect(world.lastBossAttack).toMatchObject({
      kind: BOSS_ATTACK_KIND.wall,
      startedAtSimMs: 0,
      impactAtSimMs: 3300,
      radius: 0,
      arcDeg: 120,
      damage: 0,
      fireDamage: 0,
      knockback: 0,
    });
    expect(boss.attackUntilMs).toBe(3700);

    stepTicks(world, 6);
    expect(boss.x).toBe(CAMPSITE.fire.x - 200);
    stepTicks(world, 14);
    stepTicks(control, 20);
    const wallMoved = boss.x - (CAMPSITE.fire.x - 200);
    const normalMoved = controlBoss.x - (CAMPSITE.fire.x - 200);
    expect(wallMoved).toBeGreaterThan(10);
    expect(wallMoved).toBeLessThan(normalMoved * 0.75);
  });

  it('rejects a front-arc hit report and accepts a rear-arc one while the wall is up', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.wall, 0)).toBe(true);
    stepTicks(world, 8);

    const front = { x: boss.x + 100, y: boss.y };
    const rear = { x: boss.x - 100, y: boss.y };
    expect(acceptHit(world, 'p1', boss.id, 8, front, world.wallClockMs)).toEqual({
      accepted: false,
      reason: 'shield',
      enemyHp: 1600,
    });
    expect(boss.hp).toBe(1600);
    expect(acceptHit(world, 'p1', boss.id, 8, rear, world.wallClockMs)).toMatchObject({
      accepted: true,
      enemyHp: 1592,
    });

    stepTicks(world, 61);
    expect(acceptHit(world, 'p1', boss.id, 8, front, world.wallClockMs)).toMatchObject({
      accepted: true,
    });
  });

  it('requires the phase-one shield and clears the wall on the transition', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 50);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.wall, 0)).toBe(true);
    boss.hp = boss.maxHp * WARDEN.phase2AtPct;
    hitBoss(world, boss.id);
    expect(boss.shieldUp).toBe(false);
    expect(boss.attackKind).toBe(BOSS_ATTACK_KIND.none);
    expect(boss.attackUntilMs).toBe(0);
    expect(boss.attackStartedAtMs).toBe(0);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.wall, world.simTimeMs)).toBe(false);
  });
});

describe('weak-point damage (FR-10)', () => {
  it('doubles accepted damage inside the window and uses base damage outside', () => {
    const world = bossWorld();
    const boss = activeBoss(world);
    boss.weakPointUntilMs = 100;
    world.simTimeMs = 50;

    expect(hitBoss(world, boss.id, 8)).toMatchObject({ accepted: true, enemyHp: 1584 });
    expect(hitBoss(world, boss.id, 9)).toEqual({
      accepted: false,
      reason: 'damage',
      enemyHp: 1584,
    });
    world.simTimeMs = 150;
    expect(hitBoss(world, boss.id, 8)).toMatchObject({ accepted: true, enemyHp: 1576 });
  });

  it('clamps at zero and runs the death path once', () => {
    const world = bossWorld();
    const boss = activeBoss(world);
    boss.hp = 10;
    boss.weakPointUntilMs = 100;
    world.simTimeMs = 50;

    expect(hitBoss(world, boss.id, 8)).toMatchObject({ accepted: true, killed: true, enemyHp: 0 });
    expect(world.boss).toBeNull();
    expect(acceptHit(world, 'p1', boss.id, 8, { x: boss.x, y: boss.y }, 0)).toEqual({
      accepted: false,
      reason: 'no_enemy',
      enemyHp: 0,
    });
    expect(world.fireHp).toBe(world.fireMaxHp);
  });
});

describe('boss summons and caps (AC-6)', () => {
  /** Starts a summon now and steps past its 500 ms wind-up. */
  function summonNow(world: WorldState, boss: BossEntity): void {
    boss.attackKind = BOSS_ATTACK_KIND.none;
    boss.nextSummonAtMs = world.simTimeMs;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = world.simTimeMs;
    // Keep the scheduler from starting an unrelated attack during the wind-up.
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash] = Number.POSITIVE_INFINITY;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.wall] = Number.POSITIVE_INFINITY;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.slam] = Number.POSITIVE_INFINITY;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, world.simTimeMs)).toBe(true);
    stepTicks(world, 11);
  }

  it('spawns three marked Swarmlings at impact with a zero-damage event', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);

    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(false);
    boss.nextSummonAtMs = 0;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = 0;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(true);
    expect(world.lastBossAttack).toEqual({
      attackId: 1,
      kind: BOSS_ATTACK_KIND.summon,
      x: boss.x,
      y: boss.y,
      angle: 0,
      startedAtSimMs: 0,
      impactAtSimMs: 500,
      radius: 0,
      arcDeg: 360,
      damage: 0,
      fireDamage: 0,
      knockback: 0,
    });
    expect(boss.attackUntilMs).toBe(500);
    // Like every other attack, the cooldown runs from the end of the wind-up.
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon]).toBe(12_500);
    expect(boss.nextSummonAtMs).toBe(12_500);
    expect(world.enemies).toHaveLength(0);

    stepTicks(world, 9);
    expect(world.enemies).toHaveLength(0);
    stepTicks(world, 2);
    expect(world.enemies).toHaveLength(3);
    for (const enemy of world.enemies) {
      expect(enemy.kind).toBe(SWARMLING.kind);
      expect(enemy.bossAdd).toBe(true);
    }
    expect(world.players.get('p1')?.hp).toBe(BASE_MAX_HP);
  });

  it('stops at six living phase-one adds but still consumes the summon gate', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);

    summonNow(world, boss);
    expect(world.enemies).toHaveLength(3);
    summonNow(world, boss);
    expect(world.enemies).toHaveLength(6);
    summonNow(world, boss);
    expect(world.enemies).toHaveLength(6);
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon]).toBeGreaterThan(world.simTimeMs);
  });

  it('does not count or mark pulse trash toward the add cap', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    const trash = spawnEnemy(world, SHADE.kind, rosterFor(['p1']));
    expect(trash).not.toBeNull();
    expect(trash?.bossAdd).toBeUndefined();

    summonNow(world, boss);
    expect(world.enemies.filter((enemy) => enemy.bossAdd === true)).toHaveLength(3);
    expect(world.enemies).toHaveLength(4);

    for (let index = 0; index < 6; index += 1) {
      expect(spawnEnemy(world, SHADE.kind, rosterFor(['p1']))).not.toBeNull();
    }
    summonNow(world, boss);
    // Trash is outside the add cap: two more Swarmlings still join the seven Shades.
    expect(world.enemies).toHaveLength(13);
    expect(world.enemies.filter((enemy) => enemy.bossAdd === true)).toHaveLength(6);
    expect(world.enemies.length).toBeLessThanOrEqual(MAX_ENEMIES);
  });

  it('keeps the six-add cap when pulse trash fills the shared enemy cap', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    summonNow(world, boss);
    summonNow(world, boss);
    while (world.enemies.length < MAX_ENEMIES) {
      expect(spawnEnemy(world, SHADE.kind, rosterFor(['p1']))).not.toBeNull();
    }

    summonNow(world, boss);
    expect(world.enemies.filter((enemy) => enemy.bossAdd === true)).toHaveLength(6);
    expect(world.enemies).toHaveLength(MAX_ENEMIES);
  });

  it('summons two marked Cinders on a 15 s phase-two gate', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    boss.phase = BOSS_PHASE.two;

    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(false);
    boss.nextSummonAtMs = 0;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = 0;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(true);
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon]).toBe(15_500);
    stepTicks(world, 11);
    expect(world.enemies).toHaveLength(2);
    for (const enemy of world.enemies) {
      expect(enemy.kind).toBe(CINDER.kind);
      expect(enemy.bossAdd).toBe(true);
    }
  });

  it('places adds in clear space beside the boss', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    summonNow(world, boss);
    expect(world.enemies).toHaveLength(3);

    for (const enemy of world.enemies) {
      const distance = Math.hypot(enemy.x - boss.x, enemy.y - boss.y);
      expect(distance).toBeGreaterThanOrEqual(WARDEN.radius + SWARMLING.radius);
      expect(distance).toBeLessThanOrEqual(WARDEN.radius + SWARMLING.radius + 16);
      expect(
        CAMPSITE.obstacles.some((obstacle) =>
          circleIntersectsRect(enemy, SWARMLING.radius, obstacle),
        ),
      ).toBe(false);
    }
  });
});

describe('boss enrage (AC-9)', () => {
  it('shortens remaining cooldowns by 25 percent at the 120 s boundary', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    expect(boss.enraged).toBe(false);
    expect(boss.enragedAtMs).toBe(WARDEN.enrage.atMs);

    boss.enragedAtMs = 1000;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash] = 2000;
    world.simTimeMs = 1000;
    stepWorld(world, rosterFor(['p1']), 1000, 50);
    expect(boss.enraged).toBe(true);
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash]).toBeCloseTo(1750, 5);
    expect(boss.enragedAtMs).toBeLessThanOrEqual(world.simTimeMs);
  });

  it('refuses new summons once enraged but still starts shortened Bash and Slam', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    boss.enraged = true;
    boss.nextSummonAtMs = 0;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = 0;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(false);

    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 0)).toBe(true);
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash]).toBeCloseTo(
      1320 + 3500 * (1 - WARDEN.enrage.cooldownPct),
      5,
    );
    expect(world.lastBossAttack?.impactAtSimMs).toBe(700);

    const second = bossWorld();
    const secondBoss = rangedBoss(second, 200);
    secondBoss.phase = BOSS_PHASE.two;
    secondBoss.enraged = true;
    expect(startBossAttack(second, BOSS_ATTACK_KIND.slam, 0)).toBe(true);
    expect(secondBoss.attackCooldownUntilMs[BOSS_ATTACK_KIND.slam]).toBeCloseTo(
      1850 + 6000 * (1 - WARDEN.enrage.cooldownPct),
      5,
    );
    expect(second.lastBossAttack?.impactAtSimMs).toBe(800);
  });

  it('prefers Shield Wall in phase 1 and Slam in phase 2 over a ready Bash', () => {
    const first = bossWorld();
    const firstBoss = rangedBoss(first, WARDEN.standoffPx);
    firstBoss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = 1_000_000;
    firstBoss.nextAttackAtMs = 0;
    stepWorld(first, rosterFor(['p1']), first.simTimeMs, 50);
    expect(firstBoss.attackKind).toBe(BOSS_ATTACK_KIND.wall);

    const second = bossWorld();
    const secondBoss = rangedBoss(second, WARDEN.standoffPx);
    secondBoss.phase = BOSS_PHASE.two;
    secondBoss.shieldUp = false;
    secondBoss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = 1_000_000;
    secondBoss.nextAttackAtMs = 0;
    stepWorld(second, rosterFor(['p1']), second.simTimeMs, 50);
    expect(secondBoss.attackKind).toBe(BOSS_ATTACK_KIND.slam);
  });

  it('exposes a positive enrage timer that reaches zero once enrage fires', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 200);
    // The snapshot encodes `remaining(enragedAtMs)`; no wire field changes here.
    const snapshotEnrageMs = (): number =>
      Math.max(0, Math.round(boss.enragedAtMs - world.simTimeMs));
    expect(snapshotEnrageMs()).toBeGreaterThan(0);

    boss.enragedAtMs = world.simTimeMs;
    expect(snapshotEnrageMs()).toBe(0);
  });
});

function gauntWorld(ids: readonly string[] = ['p1']): WorldState {
  const world = createWorld(createRng(7), { nights: LONG_NIGHTS });
  for (const playerId of ids) {
    ensurePlayer(world, playerId);
  }
  world.started = true;
  expect(jumpToNight(world, 7)).toBe(true);
  return world;
}

describe('Gaunt night-7 spawn (P2.T1)', () => {
  it('spawns at a clear point after a one-second warning and is untargetable until active', () => {
    const world = gauntWorld(['p1']);
    const boss = world.boss;
    expect(boss).not.toBeNull();
    if (boss === null) {
      return;
    }
    expect(boss.kind).toBe(GAUNT.kind);
    expect(boss.hp).toBe(GAUNT.hpBase);
    expect(boss.maxHp).toBe(GAUNT.hpBase);
    expect(boss.state).toBe(BOSS_STATE.warning);
    expect(boss.warningUntilMs).toBe(GAUNT.warningMs);
    expect(boss.shieldUp).toBe(false);
    expect(world.enemies.some((enemy) => enemy.id === boss.id)).toBe(false);
    expect(CAMPSITE.spawnPoints.some((point) => point.x === boss.x && point.y === boss.y)).toBe(
      true,
    );
    expect(
      CAMPSITE.obstacles.every(
        (obstacle) =>
          boss.x + GAUNT.radius <= obstacle.x ||
          boss.x - GAUNT.radius >= obstacle.x + obstacle.width ||
          boss.y + GAUNT.radius <= obstacle.y ||
          boss.y - GAUNT.radius >= obstacle.y + obstacle.height,
      ),
    ).toBe(true);
    expect(hitBoss(world, boss.id)).toEqual({
      accepted: false,
      reason: 'no_enemy',
      enemyHp: GAUNT.hpBase,
    });

    stepWorld(world, rosterFor(['p1']), 999, 50);
    expect(world.boss?.state).toBe(BOSS_STATE.warning);
    world.simTimeMs = 1000;
    stepWorld(world, rosterFor(['p1']), 1000, 50);
    expect(world.boss?.state).toBe(BOSS_STATE.active);
    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true });
  });

  it('keeps night-7 trash pulses alive while the Gaunt summons nothing', () => {
    const world = gauntWorld();
    const boss = activeBoss(world);
    boss.phase = BOSS_PHASE.two;
    boss.shieldUp = false;
    spendPulse(world, rosterFor(['p1']));
    drainSpawnQueue(world, rosterFor(['p1']));
    expect(world.enemies.length).toBeGreaterThan(0);
    expect(world.enemies.some((enemy) => enemy.bossAdd)).toBe(false);

    const enemiesBefore = world.enemies.length;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = 0;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, world.simTimeMs)).toBe(true);
    stepTicks(world, 20);
    expect(world.enemies.length).toBe(enemiesBefore);
  });
});

describe('Gaunt body and movement (P2.T2.1)', () => {
  it('paths fire-only to a standoff, deals no contact damage, and pushes players out of its body', () => {
    const world = gauntWorld();
    const boss = activeBoss(world);
    boss.x = CAMPSITE.fire.x - 200;
    boss.y = CAMPSITE.fire.y;
    const fireHp = world.fireHp;
    const playerHp = world.players.get('p1')?.hp;
    const contacts: EnemyContactEvent[] = [];
    for (let tick = 0; tick < 80; tick += 1) {
      const nowMs = (tick + 1) * 50;
      contacts.push(...stepWorld(world, rosterFor(['p1']), nowMs, 50));
    }
    const distance = Math.hypot(boss.x - CAMPSITE.fire.x, boss.y - CAMPSITE.fire.y);
    expect(distance).toBeGreaterThanOrEqual(GAUNT.standoffPx - 1);
    expect(distance).toBeLessThanOrEqual(GAUNT.standoffPx + 1);
    expect(world.fireHp).toBe(fireHp);
    expect(world.players.get('p1')?.hp).toBe(playerHp);
    expect(contacts.every((contact) => contact.enemyId !== boss.id)).toBe(true);

    const pushed = applyReport(world, CAMPSITE.fire, {
      playerId: 'p1',
      x: boss.x,
      y: boss.y,
      hp: MAX_HP,
      downed: false,
    });
    expect(Math.hypot(pushed.x - boss.x, pushed.y - boss.y)).toBeCloseTo(
      GAUNT.radius + PLAYER_RADIUS_PX,
      5,
    );
  });

  it('moves at its data speed and takes the phase-two speed multiplier', () => {
    const world = gauntWorld();
    const boss = activeBoss(world);
    boss.x = CAMPSITE.fire.x - 400;
    boss.y = CAMPSITE.fire.y;
    stepWorld(world, rosterFor(['p1']), 50, 50);
    const firstStep = 400 - Math.abs(boss.x - CAMPSITE.fire.x);
    expect(firstStep).toBeCloseTo((GAUNT.speed * 50) / 1000, 5);

    boss.phase = BOSS_PHASE.two;
    const phaseOneX = boss.x;
    stepWorld(world, rosterFor(['p1']), 100, 50);
    expect(Math.abs(phaseOneX - boss.x)).toBeCloseTo(
      (GAUNT.speed * (1 + GAUNT.phase2SpeedPct) * 50) / 1000,
      5,
    );
  });
});

describe('Gaunt attacks (P2.T2.2)', () => {
  it('fires a 140-degree reaping cone, damages fire only after windup, and respects cooldown', () => {
    const world = gauntWorld();
    const boss = rangedBoss(world, 50);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, 0)).toBe(true);
    expect(world.lastBossAttack).toEqual({
      attackId: 1,
      kind: BOSS_ATTACK_KIND.bash,
      x: boss.x,
      y: boss.y,
      angle: 0,
      startedAtSimMs: 0,
      impactAtSimMs: 700,
      radius: 80,
      arcDeg: 140,
      damage: 18,
      fireDamage: 10,
      knockback: 80,
    });
    expect(boss.attackUntilMs).toBe(1350);
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash]).toBe(1350 + 3500);

    stepTicks(world, 13);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp);
    stepTicks(world, 2);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 10);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.bash, world.simTimeMs)).toBe(false);
  });

  it('fires the grave circle in both phases and spares the fire outside its radius', () => {
    const world = gauntWorld();
    const boss = rangedBoss(world, 80);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.slam, 0)).toBe(true);
    expect(world.lastBossAttack).toMatchObject({
      kind: BOSS_ATTACK_KIND.slam,
      radius: 90,
      arcDeg: 360,
      damage: 25,
      fireDamage: 15,
      impactAtSimMs: 800,
    });
    expect(boss.attackUntilMs).toBe(1850);
    stepTicks(world, 16);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp);
    stepTicks(world, 1);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 15);

    const outside = gauntWorld();
    rangedBoss(outside, 100);
    expect(startBossAttack(outside, BOSS_ATTACK_KIND.slam, 0)).toBe(true);
    stepTicks(outside, 17);
    expect(outside.fireHp).toBe(CAMPSITE.fire.hp);
  });

  it('locks triple_grave until phase two, then resolves three sequential circles', () => {
    const world = gauntWorld();
    const boss = rangedBoss(world, 50);
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(false);

    boss.phase = BOSS_PHASE.two;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(true);
    expect(world.lastBossAttack).toMatchObject({
      kind: BOSS_ATTACK_KIND.summon,
      radius: 70,
      arcDeg: 360,
      damage: 20,
      fireDamage: 12,
      impactAtSimMs: 700,
    });
    expect(boss.attackUntilMs).toBe(700 + 2 * 350 + 150 + 900);

    stepTicks(world, 13);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp);
    stepTicks(world, 2);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 12);
    stepTicks(world, 7);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 24);
    stepTicks(world, 7);
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 36);
    expect(boss.attackResolved).toBe(true);
    stepTicks(world, 21);
    expect(boss.attackKind).toBe(BOSS_ATTACK_KIND.none);
  });

  it('emits a fresh full telegraph for each triple_grave circle (R1-F1)', () => {
    const world = gauntWorld();
    const boss = rangedBoss(world, 50);
    boss.phase = BOSS_PHASE.two;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, 0)).toBe(true);

    const events: DrainedAttack[] = [];
    if (world.lastBossAttack !== null) {
      events.push(world.lastBossAttack);
      world.lastBossAttack = null;
    }
    // stepWorld resolves at the tick's starting sim time, so the first impact
    // lands on tick 15 and each later circle starts at the previous impact.
    events.push(...stepTicksWithEvents(world, 15));
    events.push(...stepTicksWithEvents(world, 7));
    events.push(...stepTicksWithEvents(world, 7));

    expect(events).toHaveLength(3);
    expect(events.map((event) => event.attackId)).toEqual([1, 2, 3]);
    expect(events.map((event) => event.startedAtSimMs)).toEqual([0, 700, 1050]);
    expect(events.map((event) => event.impactAtSimMs)).toEqual([700, 1050, 1400]);
    for (const event of events) {
      expect(event).toMatchObject({
        kind: BOSS_ATTACK_KIND.summon,
        radius: 70,
        arcDeg: 360,
        damage: 20,
        fireDamage: 12,
        knockback: 0,
      });
    }
    expect(world.fireHp).toBe(CAMPSITE.fire.hp - 3 * 12);
    expect(boss.attackResolved).toBe(true);
  });

  it('shortens cooldowns by 25% at enrage without stopping the Gaunt signature attack', () => {
    const world = gauntWorld();
    const boss = rangedBoss(world, 200);
    boss.enragedAtMs = 1000;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash] = 2000;
    world.simTimeMs = 1000;
    stepWorld(world, rosterFor(['p1']), 1000, 50);
    expect(boss.enraged).toBe(true);
    expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash]).toBeCloseTo(1750, 5);

    boss.phase = BOSS_PHASE.two;
    boss.attackKind = BOSS_ATTACK_KIND.none;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = 0;
    expect(startBossAttack(world, BOSS_ATTACK_KIND.summon, world.simTimeMs)).toBe(true);
  });
});

describe('Gaunt phase transition, death, and run victory (P2.T2.3, P2.T3)', () => {
  it('staggers, speeds up and unlocks its signature attack exactly once at 60% HP', () => {
    const world = gauntWorld();
    const boss = activeBoss(world);
    world.simTimeMs = 500;
    boss.hp = Math.floor(boss.maxHp * GAUNT.phase2AtPct) + 9;
    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true });
    expect(boss.phase).toBe(BOSS_PHASE.one);

    boss.hp = boss.maxHp * GAUNT.phase2AtPct;
    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true });
    expect(boss.phase).toBe(BOSS_PHASE.two);
    expect(boss.state).toBe(BOSS_STATE.staggered);
    expect(boss.shieldUp).toBe(false);
    expect(boss.staggerUntilMs).toBe(500 + GAUNT.staggerMs);
    expect(boss.weakPointUntilMs).toBe(500 + GAUNT.weakPointMs);

    const staggerUntilMs = boss.staggerUntilMs;
    boss.hp = boss.maxHp * 0.4;
    hitBoss(world, boss.id);
    expect(boss.staggerUntilMs).toBe(staggerUntilMs);
    expect(boss.phase).toBe(BOSS_PHASE.two);
  });

  it('pays the Warden-parity rewards once and ends the run in victory once', () => {
    const world = gauntWorld(['p1', 'p2']);
    const boss = activeBoss(world);
    const downed = ensurePlayer(world, 'p2');
    downed.downed = true;
    downed.hp = 0;
    downed.bankedPicks = 1;
    world.fireHp = 50;
    boss.hp = 8;
    const corpse = { x: boss.x, y: boss.y };

    expect(hitBoss(world, boss.id)).toMatchObject({ accepted: true, killed: true });
    expect(world.boss).toBeNull();
    expect(world.phase).toBe(NIGHT_PHASE.victory);
    expect(world.ended).toBe(true);
    expect(world.droppedEmbers).toHaveLength(GAUNT.rewards.embers);
    expect(world.fireHp).toBe(50 + GAUNT.rewards.fireHeal + RUN.dawnFireHeal);
    expect(world.players.get('p1')?.picksRemaining).toBe(1 + GAUNT.rewards.bankedPicks);
    expect(world.players.get('p2')?.picksRemaining).toBe(1 + 1 + GAUNT.rewards.bankedPicks);
    expect(boss.rewardsPaid).toBe(true);

    const emberCount = world.droppedEmbers.length;
    expect(acceptHit(world, 'p1', boss.id, 8, corpse, world.wallClockMs)).toEqual({
      accepted: false,
      reason: 'no_enemy',
      enemyHp: 0,
    });
    expect(world.droppedEmbers).toHaveLength(emberCount);
    expect(world.phase).toBe(NIGHT_PHASE.victory);
  });

  it('pays nothing and clears the Gaunt on fire death or full wipe', () => {
    const fire = gauntWorld();
    const fireBoss = activeBoss(fire);
    fire.fireHp = 5;
    damageFire(fire, 5);
    stepWorld(fire, rosterFor(['p1']), 50, 50);
    expect(fire.phase).toBe(NIGHT_PHASE.defeat);
    expect(fire.boss).toBeNull();
    expect(fireBoss.rewardsPaid).toBe(false);
    expect(fire.droppedEmbers).toHaveLength(0);

    const wipe = gauntWorld();
    const wipeBoss = activeBoss(wipe);
    const player = ensurePlayer(wipe, 'p1');
    player.downed = true;
    player.hp = 0;
    player.bleedoutMs = 0;
    stepWorld(wipe, rosterFor(['p1']), 50, 50);
    expect(wipe.phase).toBe(NIGHT_PHASE.defeat);
    expect(wipe.boss).toBeNull();
    expect(wipeBoss.rewardsPaid).toBe(false);
    expect(wipe.droppedEmbers).toHaveLength(0);
  });
});
