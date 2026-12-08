import { bossByKind, CAMPSITE, GAUNT, PISTOL, WARDEN } from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  type BossAttackMessage,
  type SnapshotBoss,
  type SnapshotMessage,
} from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import {
  BOSS_COLD_TINT,
  BOSS_ENRAGE_TELL_MS,
  BOSS_SPRITE_SCALE,
  BOSS_TELEGRAPH_COLOR,
  BOSS_TELEGRAPH_EDGE,
  BOSS_TELEGRAPH_INNER_RADIUS_PX,
  BOSS_TELEGRAPH_SUMMON_RADIUS_PX,
  BOSS_TELEGRAPH_WALL_RADIUS_PX,
  BOSS_WEAK_POINT_COLOR,
  bossAttackHitsPlayer,
  bossAttackView,
  bossFxEvents,
  bossHasShield,
  bossHudModel,
  bossImpactDue,
  bossKnockbackVector,
  bossTelegraphInnerRadiusPx,
  bossNameForKind,
  bossSpriteForKind,
  bossVisualPlan,
  bossWarningMarker,
  resolveBossImpact,
  shouldCancelBossAttack,
  synthesizeBossAttack,
} from '../../client/src/game/boss';
import { BossController } from '../../client/src/game/boss-controller';
import { applyDamage, FULL_HEALTH, type HealthState } from '../../client/src/game/health';
import type { GameInternals } from '../../client/src/game/visuals-types';

function boss(overrides: Partial<SnapshotBoss> = {}): SnapshotBoss {
  return {
    id: 7,
    kind: WARDEN.kind,
    x: 640,
    y: 360,
    hp: 120,
    maxHp: 200,
    phase: BOSS_PHASE.one,
    state: BOSS_STATE.active,
    shieldUp: true,
    burning: false,
    slowed: false,
    weakPointMs: 0,
    enrageMs: 120_000,
    warningMs: 0,
    attackKind: BOSS_ATTACK_KIND.none,
    attackImpactMs: 0,
    ...overrides,
  };
}

function attack(overrides: Partial<BossAttackMessage> = {}): BossAttackMessage {
  return {
    type: 'bossAttack',
    attackId: 1,
    attackKind: BOSS_ATTACK_KIND.bash,
    x: 640,
    y: 360,
    angle: 0,
    startedAtMs: 1_000,
    impactAtMs: 1_500,
    radius: 70,
    arcDeg: 90,
    damage: 18,
    fireDamage: 0,
    knockback: 80,
    ...overrides,
  };
}

describe('boss HUD model', () => {
  it('hides the whole block when there is no boss', () => {
    expect(bossHudModel(null)).toBeNull();
  });

  it('maps name, health, phase, shield and enrage from the snapshot', () => {
    const model = bossHudModel(boss());
    expect(model).not.toBeNull();
    if (model === null) {
      throw new Error('Expected a HUD model');
    }
    expect(model.name).toBe(WARDEN.name);
    expect(model.hpRatio).toBe(0.6);
    expect(model.hpFill).toBe('60.0%');
    expect(model.hpLabel).toBe('HP 120/200');
    expect(model.meta).toBe('Phase 1 · Shield up');
    // The tell starts at 90 s; before that the HUD shows no countdown.
    expect(BOSS_ENRAGE_TELL_MS).toBe(90_000);
    expect(model.enrageLabel).toBe('');
    expect(model.enraged).toBe(false);
    expect(model.nightTimerHidden).toBe(true);
  });

  it('names phase two, a downed shield, the weak point and the entry warning', () => {
    const model = bossHudModel(
      boss({
        phase: BOSS_PHASE.two,
        shieldUp: false,
        weakPointMs: 2_000,
        state: BOSS_STATE.warning,
        warningMs: 800,
      }),
    );
    expect(model?.meta).toBe('Phase 2 · Shield down · Weak point · Entering');
  });

  it('switches to Enraged exactly when the timer is spent', () => {
    expect(bossHudModel(boss({ enrageMs: 1 }))?.enrageLabel).toBe('Enrage 0:01');
    expect(bossHudModel(boss({ enrageMs: 0 }))?.enraged).toBe(true);
    expect(bossHudModel(boss({ enrageMs: 0 }))?.enrageLabel).toBe('Enraged');
  });

  it('starts the enrage countdown at 1:30, not the full 2:00', () => {
    expect(bossHudModel(boss({ enrageMs: 120_000 }))?.enrageLabel).toBe('');
    expect(bossHudModel(boss({ enrageMs: 90_001 }))?.enrageLabel).toBe('');
    expect(bossHudModel(boss({ enrageMs: 90_000 }))?.enrageLabel).toBe('Enrage 1:30');
  });
});

describe('boss warning marker', () => {
  it('shows on the boss only during the warning state', () => {
    expect(bossWarningMarker(boss({ state: BOSS_STATE.warning, warningMs: 600 }))).toEqual({
      visible: true,
      x: 640,
      y: 360,
    });
    expect(bossWarningMarker(boss()).visible).toBe(false);
    expect(bossWarningMarker(boss({ state: BOSS_STATE.staggered })).visible).toBe(false);
  });
});

describe('boss telegraph view', () => {
  it('maps each attack kind to a distinct shape', () => {
    expect(bossAttackView(attack(), 1_100, 0)?.shape).toBe('cone');
    expect(bossAttackView(attack({ attackKind: BOSS_ATTACK_KIND.wall }), 1_100, 0)?.shape).toBe(
      'arc',
    );
    expect(bossAttackView(attack({ attackKind: BOSS_ATTACK_KIND.slam }), 1_100, 0)?.shape).toBe(
      'circle',
    );
    expect(bossAttackView(attack({ attackKind: BOSS_ATTACK_KIND.summon }), 1_100, 0)?.shape).toBe(
      'ring',
    );
    expect(bossAttackView(attack({ attackKind: BOSS_ATTACK_KIND.none }), 1_100, 0)).toBeNull();
  });

  it('uses the server clock offset and hides the instant impact passes', () => {
    const view = bossAttackView(attack(), 0, 1_100);
    expect(view?.visible).toBe(true);
    expect(view?.progress).toBeCloseTo(0.2);
    expect(bossAttackView(attack(), 400, 1_100)?.visible).toBe(false);
    expect(bossAttackView(attack(), 500, 1_100)?.visible).toBe(false);
    expect(bossAttackView(attack(), 0, 900)?.progress).toBe(0);
    expect(bossAttackView(attack(), 0, 900)?.visible).toBe(false);
  });

  it('clamps progress and keeps the attack geometry', () => {
    const view = bossAttackView(attack(), 1_250, 0);
    expect(view?.progress).toBe(0.5);
    expect(bossAttackView(attack(), 2_000, 0)?.progress).toBe(1);
    expect(view).toMatchObject({ x: 640, y: 360, angle: 0, radius: 70, arcDeg: 90 });
  });

  it('sizes wall and summon telegraphs that arrive without a radius', () => {
    const wall = bossAttackView(attack({ attackKind: BOSS_ATTACK_KIND.wall, radius: 0 }), 1_100, 0);
    const summon = bossAttackView(
      attack({ attackKind: BOSS_ATTACK_KIND.summon, radius: 0 }),
      1_100,
      0,
    );
    expect(wall?.shape).toBe('arc');
    expect(wall?.radius).toBe(BOSS_TELEGRAPH_WALL_RADIUS_PX);
    expect(summon?.shape).toBe('ring');
    expect(summon?.radius).toBe(BOSS_TELEGRAPH_SUMMON_RADIUS_PX);
    expect(wall?.radius).toBeGreaterThan(0);
    expect(summon?.radius).toBeGreaterThan(0);
  });

  it('puts a far-front shooter inside the Shield Wall tell and a rear shooter outside', () => {
    const wall = attack({
      attackKind: BOSS_ATTACK_KIND.wall,
      radius: 0,
      arcDeg: 120,
      angle: 0,
    });
    const view = bossAttackView(wall, 1_100, 0);
    expect(view).not.toBeNull();
    if (view === null) {
      throw new Error('Expected a wall telegraph');
    }
    expect(view.radius).toBe(BOSS_TELEGRAPH_WALL_RADIUS_PX);
    expect(BOSS_TELEGRAPH_WALL_RADIUS_PX).toBeGreaterThanOrEqual(PISTOL.range);

    const insideArc = (x: number, y: number): boolean => {
      const distance = Math.hypot(x - view.x, y - view.y);
      const bearing = Math.atan2(y - view.y, x - view.x);
      const diff = Math.atan2(Math.sin(bearing - view.angle), Math.cos(bearing - view.angle));
      return distance <= view.radius && Math.abs(diff) <= (view.arcDeg * Math.PI) / 360;
    };
    expect(insideArc(view.x + 200, view.y)).toBe(true);
    expect(insideArc(view.x - 200, view.y)).toBe(false);
  });

  it('fills the Shield Wall band over the standoff and defence zone (N1)', () => {
    expect(BOSS_TELEGRAPH_INNER_RADIUS_PX).toBe(24);
    expect(bossTelegraphInnerRadiusPx(BOSS_TELEGRAPH_WALL_RADIUS_PX)).toBe(24);

    const view = bossAttackView(
      attack({ attackKind: BOSS_ATTACK_KIND.wall, radius: 0, arcDeg: 120, angle: 0 }),
      1_100,
      0,
    );
    expect(view).not.toBeNull();
    if (view === null) {
      throw new Error('Expected a wall telegraph');
    }

    // The band's inner edge must stay inside the 40 px standoff and the ~80 px
    // defence ring; the server blocks the whole front arc at any distance.
    const innerRadius = bossTelegraphInnerRadiusPx(view.radius);
    const inBand = (x: number, y: number): boolean => {
      const distance = Math.hypot(x - view.x, y - view.y);
      const bearing = Math.atan2(y - view.y, x - view.x);
      const diff = Math.atan2(Math.sin(bearing - view.angle), Math.cos(bearing - view.angle));
      return distance > innerRadius && distance <= view.radius && Math.abs(diff) <= Math.PI / 3;
    };
    expect(inBand(view.x + WARDEN.standoffPx, view.y)).toBe(true);
    expect(inBand(view.x + 80, view.y)).toBe(true);
    expect(inBand(view.x - WARDEN.standoffPx, view.y)).toBe(false);
  });

  it('uses danger red with a white edge at two times scale', () => {
    expect(BOSS_TELEGRAPH_COLOR).toBe('#e94560');
    expect(BOSS_TELEGRAPH_EDGE).toBe('#ffffff');
    expect(BOSS_SPRITE_SCALE).toBe(2);
    expect(BOSS_COLD_TINT).not.toBe(BOSS_WEAK_POINT_COLOR);
  });
});

describe('boss local damage geometry', () => {
  it('hits inside the Bash cone and misses outside its angle', () => {
    expect(bossAttackHitsPlayer(attack(), 690, 360, 6)).toBe(true);
    expect(bossAttackHitsPlayer(attack(), 590, 360, 6)).toBe(false);
    expect(bossAttackHitsPlayer(attack(), 660, 410, 6)).toBe(false);
  });

  it('counts the player radius at the edge of a Bash and a Slam', () => {
    expect(bossAttackHitsPlayer(attack(), 715, 360, 6)).toBe(true);
    expect(bossAttackHitsPlayer(attack(), 717, 360, 6)).toBe(false);
    const slam = attack({ attackKind: BOSS_ATTACK_KIND.slam, radius: 90, damage: 25 });
    expect(bossAttackHitsPlayer(slam, 695, 360, 6)).toBe(true);
    expect(bossAttackHitsPlayer(slam, 737, 360, 6)).toBe(false);
  });

  it('never hurts with Shield Wall, Summon, or a zero-damage event', () => {
    expect(bossAttackHitsPlayer(attack({ attackKind: BOSS_ATTACK_KIND.wall }), 690, 360, 6)).toBe(
      false,
    );
    expect(bossAttackHitsPlayer(attack({ attackKind: BOSS_ATTACK_KIND.summon }), 690, 360, 6)).toBe(
      false,
    );
    expect(bossAttackHitsPlayer(attack({ damage: 0 }), 690, 360, 6)).toBe(false);
  });

  it('knocks back only for Bash, directly away from the boss', () => {
    expect(bossKnockbackVector(attack(), 700, 360)).toEqual({ x: 80, y: 0 });
    expect(bossKnockbackVector(attack(), 640, 320)).toEqual({ x: 0, y: -80 });
    expect(bossKnockbackVector(attack(), 640, 360)).toEqual({ x: 0, y: 0 });
    expect(bossKnockbackVector(attack({ attackKind: BOSS_ATTACK_KIND.slam }), 700, 360)).toEqual({
      x: 0,
      y: 0,
    });
    expect(bossKnockbackVector(attack({ knockback: 0 }), 700, 360)).toEqual({ x: 0, y: 0 });
  });
});

describe('boss art and FX transitions', () => {
  it('maps only the Warden kind to the pinned sprite', () => {
    expect(bossSpriteForKind(WARDEN.kind)).toBe('actor.warden');
    expect(bossSpriteForKind(-1)).toBeNull();
  });

  it('resolves name and art by kind, falling back to a drawn shape for other kinds', () => {
    const unknownKind = WARDEN.kind + 999;
    expect(bossByKind(unknownKind)).toBeUndefined();
    expect(bossNameForKind(WARDEN.kind)).toBe(WARDEN.name);
    expect(bossNameForKind(unknownKind)).toBe('Boss');
    expect(bossHudModel(boss({ kind: unknownKind }))?.name).toBe('Boss');
    expect(bossSpriteForKind(WARDEN.kind)).toBe('actor.warden');
    expect(bossSpriteForKind(unknownKind)).toBeNull();
  });

  it('falls back to shapes when art is off or a texture is missing', () => {
    expect(bossVisualPlan('off', true, true)).toEqual({ body: false, shield: false });
    expect(bossVisualPlan('on', true, false)).toEqual({ body: true, shield: false });
    expect(bossVisualPlan('on', false, false)).toEqual({ body: false, shield: false });
  });

  it('fires shatter when the shield drops and death on disappearance', () => {
    const shielded = boss({ shieldUp: true });
    const broken = boss({ shieldUp: false });
    expect(bossFxEvents(shielded, broken)).toEqual({ shatter: true, death: null });
    expect(bossFxEvents(shielded, null)).toEqual({ shatter: false, death: { x: 640, y: 360 } });
    expect(bossFxEvents(broken, broken)).toEqual({ shatter: false, death: null });
    expect(bossFxEvents(null, shielded)).toEqual({ shatter: false, death: null });
  });
});

describe('boss attack reconciliation and local impact (F1/F2/F5)', () => {
  const front = { x: 690, y: 360, radiusPx: 6 };

  /** Mirrors the game loop using the same pure helpers `game.ts` calls. */
  function resolvePending(
    snapshotBoss: SnapshotBoss | null,
    pending: BossAttackMessage | null,
    nowMs: number,
    applied: Set<number>,
    health: HealthState,
  ): {
    health: HealthState;
    knockback: { x: number; y: number };
    pending: BossAttackMessage | null;
  } {
    const active = shouldCancelBossAttack(snapshotBoss, pending) ? null : pending;
    if (active === null) {
      return { health, knockback: { x: 0, y: 0 }, pending: null };
    }
    const effect = resolveBossImpact(active, nowMs, 0, applied, front);
    if (effect === null) {
      return { health, knockback: { x: 0, y: 0 }, pending: active };
    }
    return {
      health: applyDamage(health, effect.damage),
      knockback: effect.knockback,
      pending: active,
    };
  }

  it('cancels a pending Bash when a snapshot crosses 60% with no attack', () => {
    const pending = attack({ attackId: 31, startedAtMs: 1_000, impactAtMs: 1_700 });
    const crossed = boss({
      phase: BOSS_PHASE.two,
      attackKind: BOSS_ATTACK_KIND.none,
      attackImpactMs: 0,
    });
    expect(shouldCancelBossAttack(crossed, pending)).toBe(true);
    expect(shouldCancelBossAttack(null, pending)).toBe(true);
    expect(shouldCancelBossAttack(boss(), pending)).toBe(true);
    // A pre-event snapshot still showing the same active kind is not a cancel.
    expect(
      shouldCancelBossAttack(
        boss({ phase: BOSS_PHASE.two, attackKind: BOSS_ATTACK_KIND.bash }),
        pending,
      ),
    ).toBe(false);

    const after = resolvePending(crossed, pending, 1_700, new Set(), FULL_HEALTH);
    expect(after.pending).toBeNull();
    expect(after.health.hp).toBe(FULL_HEALTH.hp);
    expect(after.knockback).toEqual({ x: 0, y: 0 });
    // A none snapshot cannot resurrect the canceled attack through synthesis.
    expect(synthesizeBossAttack(crossed, 5_000, -1)).toBeNull();
  });

  it('synthesizes a mid-join attack from snapshot geometry with a client-only id', () => {
    const snapshotBoss = boss({
      x: CAMPSITE.fire.x - 40,
      y: CAMPSITE.fire.y,
      attackKind: BOSS_ATTACK_KIND.bash,
      attackImpactMs: 700,
    });
    const serverTimeMs = 10_000;
    const event = synthesizeBossAttack(snapshotBoss, serverTimeMs, -1);
    expect(event).toMatchObject({
      attackId: -1,
      attackKind: BOSS_ATTACK_KIND.bash,
      x: snapshotBoss.x,
      y: snapshotBoss.y,
      angle: Math.atan2(CAMPSITE.fire.y - snapshotBoss.y, CAMPSITE.fire.x - snapshotBoss.x),
      startedAtMs: serverTimeMs,
      impactAtMs: serverTimeMs + 700,
      radius: 70,
      arcDeg: 90,
      damage: 18,
      fireDamage: 10,
      knockback: 80,
    });
    // The synthesized event drives the same snapshot-only tell as a real event.
    expect(event !== null && bossAttackView(event, serverTimeMs + 100, 0)?.radius).toBe(70);

    expect(
      synthesizeBossAttack(
        boss({ attackKind: BOSS_ATTACK_KIND.wall, attackImpactMs: 3_000 }),
        serverTimeMs,
        -2,
      ),
    ).toMatchObject({
      radius: 0,
      arcDeg: 120,
      damage: 0,
      fireDamage: 0,
      knockback: 0,
      impactAtMs: serverTimeMs + 3_000,
    });
    expect(
      synthesizeBossAttack(
        boss({ attackKind: BOSS_ATTACK_KIND.slam, attackImpactMs: 800 }),
        serverTimeMs,
        -3,
      ),
    ).toMatchObject({ radius: 90, arcDeg: 360, damage: 25, fireDamage: 15, knockback: 0 });
    expect(
      synthesizeBossAttack(
        boss({ state: BOSS_STATE.warning, attackKind: BOSS_ATTACK_KIND.bash }),
        serverTimeMs,
        -4,
      ),
    ).toBeNull();
  });

  it('applies Bash 18 HP once with 80 px knockback and never reapplies', () => {
    const bash = attack({ attackId: 41, startedAtMs: 1_000, impactAtMs: 1_500 });
    const applied = new Set<number>();
    expect(resolveBossImpact(bash, 1_499, 0, applied, front)).toBeNull();
    expect(applied.size).toBe(0);

    const effect = resolveBossImpact(bash, 1_500, 0, applied, front);
    expect(effect?.damage).toBe(18);
    expect(effect?.knockback).toEqual({ x: 80, y: 0 });
    const health = applyDamage(FULL_HEALTH, effect?.damage ?? 0);
    expect(FULL_HEALTH.hp - health.hp).toBe(18);

    expect(resolveBossImpact(bash, 1_600, 0, applied, front)).toBeNull();
    expect(applied.size).toBe(1);
    expect(applyDamage(health, 0).hp).toBe(health.hp);
  });

  it('applies Slam 25 HP in a full circle with no knockback', () => {
    const slam = attack({
      attackId: 42,
      attackKind: BOSS_ATTACK_KIND.slam,
      angle: 0,
      arcDeg: 360,
      radius: 90,
      damage: 25,
      fireDamage: 15,
      knockback: 0,
      startedAtMs: 1_000,
      impactAtMs: 1_800,
    });
    const applied = new Set<number>();
    const rear = { x: 590, y: 360, radiusPx: 6 };
    // The same point is outside Bash's cone but inside Slam's circle.
    expect(bossAttackHitsPlayer(attack(), rear.x, rear.y, rear.radiusPx)).toBe(false);
    const effect = resolveBossImpact(slam, 1_800, 0, applied, rear);
    expect(effect?.damage).toBe(25);
    expect(effect?.knockback).toEqual({ x: 0, y: 0 });
    expect(FULL_HEALTH.hp - applyDamage(FULL_HEALTH, effect?.damage ?? 0).hp).toBe(25);
    expect(resolveBossImpact(slam, 2_000, 0, applied, rear)).toBeNull();
  });

  it('uses the server clock offset for the impact deadline', () => {
    const bash = attack({ attackId: 43, startedAtMs: 1_000, impactAtMs: 1_500 });
    const applied = new Set<number>();
    expect(bossImpactDue(bash, 1_299, 200, applied)).toBe(false);
    expect(bossImpactDue(bash, 1_300, 200, applied)).toBe(true);
    expect(resolveBossImpact(bash, 1_299, 200, applied, front)).toBeNull();
    expect(resolveBossImpact(bash, 1_300, 200, applied, front)?.damage).toBe(18);
  });

  it('does not synthesize a second damage instance after an impact already passed', () => {
    const bash = attack({ attackId: 44, startedAtMs: 1_000, impactAtMs: 1_500 });
    const applied = new Set<number>();
    const effect = resolveBossImpact(bash, 1_500, 0, applied, front);
    const health = applyDamage(FULL_HEALTH, effect?.damage ?? 0);
    expect(FULL_HEALTH.hp - health.hp).toBe(18);

    // The client has cleared its pending attack, but the server still reports
    // the same active kind with zero impact time remaining.
    const lingering = boss({ attackKind: BOSS_ATTACK_KIND.bash, attackImpactMs: 0 });
    expect(shouldCancelBossAttack(lingering, bash)).toBe(false);
    const rebuilt = synthesizeBossAttack(lingering, 1_600, -9);
    expect(rebuilt).toBeNull();
    const second = rebuilt === null ? null : resolveBossImpact(rebuilt, 1_600, 0, applied, front);
    expect(second).toBeNull();
    expect(applyDamage(health, second?.damage ?? 0).hp).toBe(health.hp);

    // Wall and Summon tells are also gone once their impact has passed.
    const postImpactWall = boss({ attackKind: BOSS_ATTACK_KIND.wall });
    const postImpactSummon = boss({ attackKind: BOSS_ATTACK_KIND.summon });
    expect(synthesizeBossAttack(postImpactWall, 1_600, -10)).toBeNull();
    expect(synthesizeBossAttack(postImpactSummon, 1_600, -11)).toBeNull();
  });
});

describe('night-seven Gaunt client model (AC-12)', () => {
  it('names and draws the Gaunt from content with no shield', () => {
    expect(bossNameForKind(GAUNT.kind)).toBe('The Gaunt');
    expect(bossSpriteForKind(GAUNT.kind)).toBe('actor.gaunt');
    expect(bossHasShield(GAUNT.kind)).toBe(false);
    expect(bossHasShield(WARDEN.kind)).toBe(true);
  });

  it('shows phase, weak point and enrage without a shield in the HUD', () => {
    const gaunt = boss({
      id: 9,
      kind: GAUNT.kind,
      hp: 1_800,
      maxHp: 1_800,
      shieldUp: false,
      phase: BOSS_PHASE.two,
      state: BOSS_STATE.active,
      weakPointMs: 2_000,
      enrageMs: 90_000,
    });
    const model = bossHudModel(gaunt);
    expect(model?.name).toBe('The Gaunt');
    expect(model?.meta).toBe('Phase 2 · Weak point');
    expect(model?.enrageLabel).toBe('Enrage 1:30');
    expect(model?.nightTimerHidden).toBe(true);
    expect(bossWarningMarker(gaunt).visible).toBe(false);
    expect(
      bossWarningMarker(boss({ kind: GAUNT.kind, state: BOSS_STATE.warning, warningMs: 600 }))
        .visible,
    ).toBe(true);
  });

  it('renders the Gaunt attack set as cone, circle and ring shape-and-color tells', () => {
    expect(bossAttackView(attack({ attackKind: BOSS_ATTACK_KIND.bash }), 1_100, 0)?.shape).toBe(
      'cone',
    );
    expect(bossAttackView(attack({ attackKind: BOSS_ATTACK_KIND.slam }), 1_100, 0)?.shape).toBe(
      'circle',
    );
    expect(bossAttackView(attack({ attackKind: BOSS_ATTACK_KIND.summon }), 1_100, 0)?.shape).toBe(
      'ring',
    );
    const plan = bossVisualPlan('on', true, bossHasShield(GAUNT.kind));
    expect(plan.body).toBe(true);
    expect(plan.shield).toBe(false);
    expect(bossSpriteForKind(GAUNT.kind)).toBe('actor.gaunt');
  });
});

describe('triple grave sequential events on the client (R1-F1)', () => {
  /** One server event per circle, with the next windup starting at the prior impact. */
  function grave(attackId: number, startedAtMs: number, impactAtMs: number): BossAttackMessage {
    return attack({
      attackId,
      attackKind: BOSS_ATTACK_KIND.summon,
      x: 640,
      y: 360,
      angle: 0,
      startedAtMs,
      impactAtMs,
      radius: 70,
      arcDeg: 360,
      damage: 20,
      fireDamage: 12,
      knockback: 0,
    });
  }

  it('keeps all three circles live through push, impact, sync and snapshots', () => {
    const triple = GAUNT.attacks.find((entry) => entry.id === 'triple_grave');
    expect(triple).toBeDefined();
    if (triple === undefined || !('intervalMs' in triple)) {
      throw new Error('Expected the triple_grave attack');
    }
    const { windupMs, intervalMs, radiusPx, playerDamage } = triple;
    const events = [
      grave(1, 0, windupMs),
      grave(2, windupMs, windupMs + intervalMs),
      grave(3, windupMs + intervalMs, windupMs + 2 * intervalMs),
    ];

    // A stub visual keeps sync() off Pixi while still exercising queue pruning.
    const fakeVisual = {
      kind: GAUNT.kind,
      setState: (): void => {},
      setAttack: (): void => {},
      telegraph: { removeFromParent: (): void => {} },
      container: { removeFromParent: (): void => {} },
      destroy: (): void => {},
    };
    const self = {
      latestBoss: null,
      previousBoss: null,
      latestBossAttack: null,
      bossVisual: fakeVisual,
      bossBursts: [],
      bossLayer: { addChild: (): void => {} },
      appliedBossAttacks: new Set<number>(),
      nextLocalBossAttackId: -1,
      serverTimeOffsetKnown: false,
      serverTimeOffsetMs: 0,
      health: FULL_HEALTH,
      localState: { x: 690, y: 360 },
      ended: false,
      debugInvulnerable: false,
      reducedMotion: false,
      artLoader: null,
    } as unknown as GameInternals;
    const controller = new BossController(self);
    const snapshot = {
      type: 'snapshot',
      boss: boss({
        kind: GAUNT.kind,
        x: 640,
        y: 360,
        attackKind: BOSS_ATTACK_KIND.summon,
        attackImpactMs: 0,
      }),
      serverTimeMs: 0,
    } as unknown as SnapshotMessage;

    controller.pushAttack(events[0] as BossAttackMessage, 0);
    const telegraphed = new Set<number>();
    for (let nowMs = 0; nowMs <= windupMs + 2 * intervalMs + 50; nowMs += 50) {
      // The server emits the next circle exactly at the previous impact.
      if (nowMs === windupMs) {
        controller.pushAttack(events[1] as BossAttackMessage, nowMs);
      }
      if (nowMs === windupMs + intervalMs) {
        controller.pushAttack(events[2] as BossAttackMessage, nowMs);
      }
      controller.noteSnapshot(snapshot);
      const pending = self.latestBossAttack;
      if (pending !== null) {
        const view = bossAttackView(pending.message, nowMs, self.serverTimeOffsetMs);
        if (view?.visible && view.shape === 'circle' && view.radius === radiusPx) {
          telegraphed.add(pending.message.attackId);
        }
      }
      controller.applyImpact(nowMs);
      controller.sync(nowMs);
    }

    expect([...telegraphed]).toEqual([1, 2, 3]);
    expect([...self.appliedBossAttacks].sort()).toEqual([1, 2, 3]);
    expect(FULL_HEALTH.hp - self.health.hp).toBe(3 * playerDamage);
  });

  it('does not carry an applied synthesized marker over to the next circle (R2-F4)', () => {
    const triple = GAUNT.attacks.find((entry) => entry.id === 'triple_grave');
    if (triple === undefined || !('intervalMs' in triple)) {
      throw new Error('Expected the triple_grave attack');
    }
    const { windupMs, intervalMs, playerDamage } = triple;
    const self = {
      latestBoss: null,
      previousBoss: null,
      latestBossAttack: null,
      bossVisual: null,
      bossBursts: [],
      bossLayer: { addChild: (): void => {} },
      appliedBossAttacks: new Set<number>(),
      nextLocalBossAttackId: -1,
      serverTimeOffsetKnown: true,
      serverTimeOffsetMs: 0,
      health: { ...FULL_HEALTH },
      localState: { x: 690, y: 360 },
      ended: false,
      debugInvulnerable: false,
      reducedMotion: false,
      artLoader: null,
    } as unknown as GameInternals;
    const controller = new BossController(self);
    // Mid-join client: tell for circle 1 rebuilt from the snapshot.
    controller.noteSnapshot({
      type: 'snapshot',
      boss: boss({
        kind: GAUNT.kind,
        x: 640,
        y: 360,
        attackKind: BOSS_ATTACK_KIND.summon,
        attackImpactMs: windupMs,
      }),
      serverTimeMs: 0,
    } as unknown as SnapshotMessage);
    // Circle 1 (synthesized id -1) impacts and damages the local player.
    controller.applyImpact(windupMs);
    expect(self.appliedBossAttacks.has(-1)).toBe(true);
    expect(FULL_HEALTH.hp - self.health.hp).toBe(playerDamage);
    // The real circle-2 event arrives at circle 1's impact, before prune.
    controller.pushAttack(grave(2, windupMs, windupMs + intervalMs), windupMs);
    expect(self.appliedBossAttacks.has(2)).toBe(false);
    controller.applyImpact(windupMs + intervalMs);
    expect(self.appliedBossAttacks.has(2)).toBe(true);
    expect(FULL_HEALTH.hp - self.health.hp).toBe(2 * playerDamage);
  });

  it('still supersedes a synthesized tell when the real same-circle event arrives (R2-F4)', () => {
    const triple = GAUNT.attacks.find((entry) => entry.id === 'triple_grave');
    if (triple === undefined || !('intervalMs' in triple)) {
      throw new Error('Expected the triple_grave attack');
    }
    const { windupMs, playerDamage } = triple;
    const self = {
      latestBoss: null,
      previousBoss: null,
      latestBossAttack: null,
      bossVisual: null,
      bossBursts: [],
      bossLayer: { addChild: (): void => {} },
      appliedBossAttacks: new Set<number>(),
      nextLocalBossAttackId: -1,
      serverTimeOffsetKnown: true,
      serverTimeOffsetMs: 0,
      health: { ...FULL_HEALTH },
      localState: { x: 690, y: 360 },
      ended: false,
      debugInvulnerable: false,
      reducedMotion: false,
      artLoader: null,
    } as unknown as GameInternals;
    const controller = new BossController(self);
    controller.noteSnapshot({
      type: 'snapshot',
      boss: boss({
        kind: GAUNT.kind,
        x: 640,
        y: 360,
        attackKind: BOSS_ATTACK_KIND.summon,
        attackImpactMs: windupMs,
      }),
      serverTimeMs: 0,
    } as unknown as SnapshotMessage);
    // The real circle-1 event (same kind + impact) supersedes the synth tell.
    controller.pushAttack(grave(1, 0, windupMs), 0);
    controller.applyImpact(windupMs);
    expect(self.appliedBossAttacks.has(1)).toBe(true);
    expect(FULL_HEALTH.hp - self.health.hp).toBe(playerDamage);
  });
});
