/**
 * Phase 3: server-side simulation for the Dawn Bell card pool.
 *
 * Covers the authoritative half of FR-5/6/7/9/10: pulse damage, slow and
 * cooldown, the crit-aware hit ceiling, Kind Hands revive speed and shields,
 * Ember Pact's max-HP clamp, and Second Dawn's wider offer.
 */
import { describe, expect, it } from 'vitest';
import {
  CARDS,
  DAWN_BELL,
  EMBER_PISTOL,
  FLAME_WAND,
  SHADE,
  SPITTER,
  WARDEN,
} from '@emberfall/content';
import { BOSS_ATTACK_KIND, BOSS_STATE, NIGHT_PHASE, createRng, type Vec2 } from '@emberfall/shared';

import { spawnBoss, advanceBoss } from '../../server/src/sim/boss.ts';
import { resolveConeShot } from '../../server/src/sim/combat.ts';
import { advanceEnemies, rebuildFields } from '../../server/src/sim/enemies.ts';
import { statsFor } from '../../server/src/sim/loadout.ts';
import {
  acceptHit,
  applyPickedCard,
  beginDawnOffer,
  createWorld,
  ensurePlayer,
  resolveBellPulse,
  restartRun,
  revivePlayer,
  reviveSpeedMultiplier,
  stepBurn,
  type EnemyState,
  type WorldState,
} from '../../server/src/sim/world.ts';

const SHOOTER = 'p3-shooter';
const ORIGIN: Vec2 = { x: 640, y: 300 };

function enemy(id: number, x: number, y: number, overrides: Partial<EnemyState> = {}): EnemyState {
  return {
    id,
    kind: SHADE.kind,
    x,
    y,
    hp: 1000,
    maxHp: 1000,
    behavior: SHADE.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
    ...overrides,
  };
}

function worldWithShooter(
  weaponId: string = DAWN_BELL.id,
  loadout: Record<string, number> = {},
): { world: WorldState; shooter: ReturnType<typeof ensurePlayer> } {
  const world = createWorld(createRng(7));
  const shooter = ensurePlayer(world, SHOOTER);
  shooter.weaponId = weaponId;
  shooter.loadout = loadout;
  shooter.lastPosition = { ...ORIGIN };
  world.phase = NIGHT_PHASE.night;
  return { world, shooter };
}

function pulse(world: WorldState, nowMs: number, origin: Vec2 = ORIGIN) {
  return resolveBellPulse(world, SHOOTER, origin, nowMs);
}

describe('Dawn Bell pulse (FR-5 / AC-4)', () => {
  it('damages bodies in radius, ignores outside bodies, and reports the pulse payload', () => {
    const { world } = worldWithShooter();
    const near = enemy(1, 740, 300);
    const far = enemy(2, 900, 300);
    world.enemies.push(near, far);

    const result = pulse(world, 0);

    expect(result.accepted).toBe(true);
    expect(result.radius).toBe(DAWN_BELL.pulseRadiusPx);
    expect(result.healAmount).toBe(DAWN_BELL.healAmount);
    expect(result.hits.map((hit) => hit.enemyId)).toEqual([1]);
    expect(near.hp).toBe(1000 - statsFor({}, CARDS, DAWN_BELL.id).damage);
    expect(far.hp).toBe(1000);
  });

  it('slows enemies 40% for 3 s and refreshes the timer on a later pulse', () => {
    const { world } = worldWithShooter();
    const target = enemy(1, 700, 300);
    world.enemies.push(target);

    expect(pulse(world, 0).accepted).toBe(true);
    expect(target.slowPct).toBeCloseTo(DAWN_BELL.slowPct);
    expect(target.slowRemainingMs).toBe(DAWN_BELL.slowDurationMs);

    // Exactly one interval has passed at 1/6 shots per second, so a second ring
    // is legal and restarts the three-second slow rather than stacking it.
    expect(pulse(world, 6000).accepted).toBe(true);
    expect(target.slowPct).toBeCloseTo(DAWN_BELL.slowPct);
    expect(target.slowRemainingMs).toBe(DAWN_BELL.slowDurationMs);
  });

  it('slows the boss 20% without touching its attack windup or deadline', () => {
    const { world } = worldWithShooter();
    const boss = spawnBoss(world, WARDEN, 5);
    expect(boss).not.toBeNull();
    if (boss === null) {
      return;
    }
    boss.x = 700;
    boss.y = 300;
    boss.state = BOSS_STATE.active;
    boss.attackKind = BOSS_ATTACK_KIND.bash;
    boss.attackStartedAtMs = 100;
    boss.attackImpactMs = 3000;
    boss.attackUntilMs = 5000;
    world.enemies.push(enemy(1, 740, 300));

    expect(pulse(world, 0).accepted).toBe(true);
    expect(boss.slowPct).toBeCloseTo(DAWN_BELL.bossSlowPct);
    expect(boss.slowRemainingMs).toBe(DAWN_BELL.slowDurationMs);

    advanceBoss(world, boss, WARDEN, 0, 100);
    expect(boss.attackStartedAtMs).toBe(100);
    expect(boss.attackImpactMs).toBe(3000);
    expect(boss.slowRemainingMs).toBe(DAWN_BELL.slowDurationMs - 100);
  });

  it('uses a 5% jitter-graced 1000 / fire rate, including Quick Hands and the light bonus', () => {
    const { world } = worldWithShooter(DAWN_BELL.id, { w_bell: 1, quick_hands: 1 });
    world.light.fireRateBonusPct = 0.1;
    const stats = statsFor(world.players.get(SHOOTER)?.loadout ?? {}, CARDS, DAWN_BELL.id);
    const minimumInterval = Math.floor(
      1000 / (stats.fireRatePerSecond * (1 + world.light.fireRateBonusPct) * 1.05),
    );
    world.enemies.push(enemy(1, 700, 300));

    expect(minimumInterval).toBeLessThan(6000);
    expect(pulse(world, 0).accepted).toBe(true);
    expect(pulse(world, minimumInterval - 1).reason).toBe('rate');
    expect(pulse(world, minimumInterval).accepted).toBe(true);
  });

  it('clears the pulse rate guard on restart', () => {
    const { world } = worldWithShooter();
    expect(pulse(world, 0).accepted).toBe(true);
    expect(pulse(world, 1).reason).toBe('rate');

    restartRun(world, [{ id: SHOOTER, x: ORIGIN.x, y: ORIGIN.y }]);
    const shooter = ensurePlayer(world, SHOOTER);
    shooter.weaponId = DAWN_BELL.id;
    shooter.lastPosition = { ...ORIGIN };
    world.phase = NIGHT_PHASE.night;

    expect(pulse(world, 1).accepted).toBe(true);
  });

  it('reduces enemy movement while slowed and clears the slow after its duration', () => {
    const living = [{ id: 'p3-target', x: ORIGIN.x, y: ORIGIN.y }];
    const run = (slowed: boolean) => {
      const world = createWorld(createRng(7));
      rebuildFields(world, living);
      const target = enemy(1, 760, 300, {
        kind: SPITTER.kind,
        behavior: SPITTER.behavior,
        slowPct: slowed ? DAWN_BELL.slowPct : 0,
        slowRemainingMs: slowed ? DAWN_BELL.slowDurationMs : 0,
      });
      world.enemies.push(target);
      advanceEnemies(world, living, 0, 100, []);
      return target;
    };

    const normal = run(false);
    const slowed = run(true);
    const normalStep = normal.x - 760;
    const slowedStep = slowed.x - 760;
    expect(slowedStep).toBeLessThan(normalStep);
    expect(slowedStep / normalStep).toBeCloseTo(1 - DAWN_BELL.slowPct);
    expect(slowed.slowRemainingMs).toBe(DAWN_BELL.slowDurationMs - 100);

    const expiryWorld = createWorld(createRng(7));
    rebuildFields(expiryWorld, living);
    const expiring = enemy(2, 760, 300, {
      slowPct: DAWN_BELL.slowPct,
      slowRemainingMs: 100,
    });
    expiryWorld.enemies.push(expiring);
    advanceEnemies(expiryWorld, living, 100, 100, []);
    expect(expiring.slowPct).toBe(0);
    expect(expiring.slowRemainingMs).toBe(0);
  });
});

describe('crit validation (FR-6 / AC-5)', () => {
  it('accepts a client-rolled Ember Sight crit at the raised ceiling and rejects one point above it', () => {
    const { world } = worldWithShooter(EMBER_PISTOL.id, { ember_sight: 3 });
    const target = enemy(1, 740, 300);
    world.enemies.push(target);
    const stats = statsFor({ ember_sight: 3 }, CARDS, EMBER_PISTOL.id);
    const crit = stats.damage * stats.critMultiplier;

    expect(crit).toBeGreaterThan(stats.damage);
    expect(acceptHit(world, SHOOTER, target.id, crit, ORIGIN, 0, 1)).toMatchObject({
      accepted: true,
    });
    expect(acceptHit(world, SHOOTER, target.id, crit + 1, ORIGIN, 0, 2)).toMatchObject({
      accepted: false,
      reason: 'damage',
    });
  });

  it('applies Burn as flat non-critting damage even with Ember Sight equipped', () => {
    const { world } = worldWithShooter(FLAME_WAND.id, { ember_sight: 3 });
    const target = enemy(1, 740, 300);
    world.enemies.push(target);

    expect(resolveConeShot(world, SHOOTER, ORIGIN, 0, 0).accepted).toBe(true);
    const dps = target.burn?.dps;
    expect(dps).toBeGreaterThan(0);
    const before = target.hp;
    stepBurn(world, 1000);
    expect(before - target.hp).toBeCloseTo(dps ?? 0);
  });
});

describe('revive speed and shields (FR-7 / AC-6)', () => {
  it('adds Kind Hands and Last Ember and grants a 25% max-HP overshield to both players', () => {
    const world = createWorld(createRng(7));
    const reviver = ensurePlayer(world, 'reviver');
    const target = ensurePlayer(world, 'target');
    reviver.loadout = { kind_hands: 1 };
    reviver.lastPosition = { ...ORIGIN };
    target.lastPosition = { x: 650, y: 300 };
    target.downed = true;
    target.hp = 0;
    target.bleedoutMs = 10_000;
    world.phase = NIGHT_PHASE.night;

    expect(reviveSpeedMultiplier(world, 'reviver')).toBeCloseTo(1.4);

    const outcome = revivePlayer(
      world,
      'reviver',
      'target',
      new Map([
        ['reviver', reviver.lastPosition],
        ['target', target.lastPosition],
      ]),
    );

    expect(outcome).toMatchObject({
      ok: true,
      hp: 50,
      shield: 25,
      reviverShield: 25,
      shieldMs: 5000,
    });
    expect(target.shield).toBe(25);
    expect(target.shieldUntilMs).toBe(5000);
    expect(reviver.shield).toBe(25);
    expect(reviver.shieldUntilMs).toBe(5000);

    ensurePlayer(world, 'down-1').downed = true;
    ensurePlayer(world, 'down-2').downed = true;
    expect(reviveSpeedMultiplier(world, 'reviver')).toBeCloseTo(1.9);
  });
});

describe('card pool mutations (FR-9 / FR-10 / FR-12)', () => {
  it('clamps current HP when Ember Pact lowers max HP, without downing the player', () => {
    const world = createWorld(createRng(7));
    const state = ensurePlayer(world, 'pact');
    state.hp = 100;

    expect(applyPickedCard(state, 'ember_pact')).toBe(true);
    expect(statsFor(state.loadout, CARDS, state.weaponId).maxHp).toBe(90);
    expect(state.hp).toBe(90);
    expect(state.downed).toBe(false);

    state.hp = 5;
    expect(applyPickedCard(state, 'night_eyes')).toBe(true);
    expect(state.hp).toBe(5);
  });

  it('offers four cards with Second Dawn and keeps the exclusions intact', () => {
    const world = createWorld(createRng(7));
    const state = ensurePlayer(world, 'second');
    state.loadout = { second_dawn: 1, w_bell: 1 };
    state.picksRemaining = 1;
    world.phase = NIGHT_PHASE.dawn;

    beginDawnOffer(world, 'second');

    expect(state.offer).toHaveLength(4);
    expect(new Set(state.offer).size).toBe(4);
    expect(state.offer).not.toContain('w_bell');
  });

  it('lets the dev card command grant every card in the pool', () => {
    for (const card of CARDS) {
      const world = createWorld(createRng(7));
      const state = ensurePlayer(world, 'dev');
      expect(applyPickedCard(state, card.id)).toBe(true);
      expect(state.loadout[card.id]).toBe(1);
    }
    expect(CARDS).toHaveLength(22);
  });
});
