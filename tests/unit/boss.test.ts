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
  createWorld,
  ensurePlayer,
  jumpToNight,
  spawnBoss,
  stepWorld,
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
