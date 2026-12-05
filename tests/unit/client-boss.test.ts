import { WARDEN } from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  type BossAttackMessage,
  type SnapshotBoss,
} from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import {
  BOSS_COLD_TINT,
  BOSS_SPRITE_SCALE,
  BOSS_TELEGRAPH_COLOR,
  BOSS_TELEGRAPH_EDGE,
  BOSS_TELEGRAPH_SUMMON_RADIUS_PX,
  BOSS_TELEGRAPH_WALL_RADIUS_PX,
  BOSS_WEAK_POINT_COLOR,
  bossAttackHitsPlayer,
  bossAttackView,
  bossFxEvents,
  bossHudModel,
  bossKnockbackVector,
  bossSpriteForKind,
  bossVisualPlan,
  bossWarningMarker,
} from '../../client/src/game/boss';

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
    expect(model.enrageLabel).toBe('Enrage 2:00');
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
