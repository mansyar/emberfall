import { describe, expect, it } from 'vitest';

import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  MAX_EMBERS,
  MAX_HP,
  NIGHT_PHASE,
  createRng,
} from '@emberfall/shared';
import { CAMPSITE, NIGHTS, RUN, WARDEN, bossHpForPlayers } from '@emberfall/content';

import {
  PLAYER_RADIUS_PX,
  acceptHit,
  applyReport,
  bossAttackContains,
  createWorld,
  ensurePlayer,
  jumpToNight,
  spawnBoss,
  startBossAttack,
  stepWorld,
  type BossEntity,
  type ChaseablePlayer,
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

  it('refuses none and summon and rejects attacks during warning or stagger', () => {
    const world = bossWorld();
    const boss = rangedBoss(world, 50);

    expect(startBossAttack(world, BOSS_ATTACK_KIND.none, 0)).toBe(false);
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
