/**
 * Round 1 review regressions: reviver shields, Deep Pockets magazines, Dawn
 * Bell cooldown HUD, shield flicker/coding, downed auras and pulse jitter.
 */
import { readFileSync } from 'node:fs';

import { CARDS, DAWN_BELL, FLAME_WAND, PISTOL, SHADE } from '@emberfall/content';
import { MAX_HP, NIGHT_PHASE, encodeMessage, createRng, type Vec2 } from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import { createAmmo } from '../../client/src/game/ammo';
import { Game } from '../../client/src/game/game';
import type { GameInternals } from '../../client/src/game/visuals-types';
import { FULL_HEALTH } from '../../client/src/game/health';
import { updateAuraRings } from '../../client/src/game/presentation';
import { applyLoadout, initialStats } from '../../client/src/game/run-controller';
import { formatWeaponStatus } from '../../client/src/ui/hud';
import {
  acceptHit,
  createWorld,
  ensurePlayer,
  resolveBellPulse,
  resolveConeShot,
  type EnemyState,
} from '../../server/src/sim/world.ts';
import { statsFor } from '../../server/src/sim/loadout.ts';

function source(path: string): string {
  return readFileSync(new URL(`../../client/${path}`, import.meta.url), 'utf8');
}

describe('F1 — reviver overshield', () => {
  it('grants and caps the Kind Hands shield announced by reviveBurst', () => {
    // The Game constructor needs a browser window; only the method is under test.
    const reviver = Object.create(Game.prototype) as Game;
    reviver.health = { hp: 100, downed: false };
    reviver.stats = { ...initialStats(), maxHp: 100 };

    reviver.applyReviverShield(25);
    expect(reviver.health.shield).toBe(25);

    reviver.applyReviverShield(25);
    expect(reviver.health.shield).toBe(25);
    reviver.applyReviverShield(0);
    expect(reviver.health.shield).toBe(25);
  });

  it('applies the burst shield to the reviver and refreshes the HUD', () => {
    const main = source('src/app.ts');
    expect(main).toContain('game.applyReviverShield(message.shield)');
    expect(main).toContain('message.byId === playerId && message.shield > 0');
    expect(main).toContain(
      'hud.setSelfHp(Math.round(health.hp), game.getMaxHp(), health.downed, health.shield ?? 0)',
    );
  });
});

describe('F2 — Deep Pockets magazine', () => {
  it('resizes the live magazine when a loadout changes without a weapon swap', () => {
    const self = {
      localPlayerId: 'self',
      loadout: {},
      activeWeapon: PISTOL,
      stats: initialStats(),
      health: FULL_HEALTH,
      ammo: createAmmo(PISTOL.magazineSize, PISTOL.id),
      applyConditions: (): void => {},
      // Only the fields applyLoadout touches are needed for this controller test.
    } as unknown as GameInternals;

    applyLoadout(self, [{ cardId: 'deep_pockets', stacks: 1 }], PISTOL.wireId);
    expect(self.stats.magazineSize).toBeGreaterThan(PISTOL.magazineSize);
    expect(self.ammo.magazineSize).toBe(self.stats.magazineSize);
    expect(self.ammo.rounds).toBe(self.ammo.magazineSize);
  });
});

const SHOOTER = 'r1-shooter';
const ORIGIN: Vec2 = { x: 640, y: 300 };

function shade(id: number): EnemyState {
  return {
    id,
    kind: SHADE.kind,
    x: 700,
    y: 300,
    hp: 1000,
    maxHp: 1000,
    behavior: SHADE.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
  };
}

function worldFor(weaponId: string, loadout: Record<string, number>, random: () => number) {
  const world = createWorld(random);
  const shooter = ensurePlayer(world, SHOOTER);
  shooter.weaponId = weaponId;
  shooter.loadout = loadout;
  shooter.lastPosition = { ...ORIGIN };
  world.phase = NIGHT_PHASE.night;
  return world;
}

describe('F3 — server-resolved Ember Sight crits and hit rejection', () => {
  it('rejects forged client hits while holding Dawn Bell', () => {
    const world = worldFor(DAWN_BELL.id, {}, createRng(7));
    const target = shade(1);
    world.enemies.push(target);
    const outcome = acceptHit(world, SHOOTER, target.id, 10, ORIGIN, 0, 1);
    expect(outcome).toMatchObject({ accepted: false, reason: 'weapon', enemyHp: 1000 });
    expect(target.hp).toBe(1000);
  });

  it('rolls Ember Sight crits on Dawn Bell direct damage', () => {
    const directDamage = (random: () => number): number => {
      const world = worldFor(DAWN_BELL.id, { ember_sight: 1 }, random);
      const target = shade(1);
      world.enemies.push(target);
      resolveBellPulse(world, SHOOTER, ORIGIN, 0);
      return 1000 - target.hp;
    };
    const normal = directDamage(() => 0.99);
    const crit = directDamage(() => 0);
    expect(normal).toBeGreaterThan(0);
    expect(crit / normal).toBeCloseTo(1.5, 1);
  });

  it('rolls Ember Sight crits on Flame Wand direct damage', () => {
    const directDamage = (random: () => number): number => {
      const world = worldFor(FLAME_WAND.id, { ember_sight: 1 }, random);
      const target = shade(1);
      world.enemies.push(target);
      resolveConeShot(world, SHOOTER, ORIGIN, 0, 0);
      return 1000 - target.hp;
    };
    const normal = directDamage(() => 0.99);
    const crit = directDamage(() => 0);
    expect(normal).toBeGreaterThan(0);
    expect(crit / normal).toBeCloseTo(1.5, 1);
  });
});

describe('F8 — Dawn Bell arrival jitter grace', () => {
  it('accepts a 30 ms early pulse but still rejects obvious spam', () => {
    const world = worldFor(DAWN_BELL.id, { w_bell: 1, quick_hands: 1 }, createRng(7));
    world.light.fireRateBonusPct = 0.1;
    const stats = statsFor(world.players.get(SHOOTER)?.loadout ?? {}, CARDS, DAWN_BELL.id);
    const nominal = Math.floor(
      1000 / (stats.fireRatePerSecond * (1 + world.light.fireRateBonusPct)),
    );
    const pulse = (nowMs: number): ReturnType<typeof resolveBellPulse> =>
      resolveBellPulse(world, SHOOTER, ORIGIN, nowMs);

    expect(pulse(0).accepted).toBe(true);
    expect(pulse(Math.floor(nominal / 2)).reason).toBe('rate');
    expect(pulse(nominal - 30).accepted).toBe(true);
    expect(pulse(nominal - 29).reason).toBe('rate');
  });
});

describe('F4 — Dawn Bell cooldown bar', () => {
  it('drains then refills the cooldown fill from cooldownProgress', () => {
    const view = (cooldownProgress: number) =>
      formatWeaponStatus({
        rounds: 0,
        magazineSize: 0,
        reloading: false,
        progress: 0,
        cooldownWeapon: true,
        cooldownRemainingMs: Math.round((1 - cooldownProgress) * 6000),
        cooldownProgress,
      });
    expect(view(1).fill).toBe('0%');
    expect(view(0.5).fill).toBe('50%');
    expect(view(0).fill).toBe('100%');
  });

  it('passes the cooldown progress through syncAmmo', () => {
    expect(source('src/app.ts')).toContain(
      'progress: isCooldownWeapon(status) ? status.cooldownProgress : status.progress,',
    );
  });
});

describe('F5 — shield HUD stability', () => {
  it('passes the shield to setSelfHp on every 20 Hz state tick', () => {
    expect(source('src/app.ts')).toContain(
      'hud.setSelfHp(hp, session.getMaxHp(), health.downed, health.shield ?? 0)',
    );
  });

  it('positions the overshield strip inside the meter with legible stripes', () => {
    const css = source('src/styles/hud.css');
    expect(css).toContain('.hud-meter {\n  position: relative;');
    expect(css).toContain(
      '.hud-meter-fill--shield {\n  position: absolute;\n  top: 0;\n  right: 0;\n  height: 100%;',
    );
    expect(css).toContain(
      'transparent 4px,\n    var(--color-night) 4px,\n    var(--color-night) 6px',
    );
  });
});

describe('F7 — downed aura ring', () => {
  it('hides the local Shared Warmth ring while the player is downed', () => {
    const layer = {
      children: [] as { parent: unknown }[],
      addChild(child: { parent: unknown }): void {
        child.parent = this;
        this.children.push(child);
      },
      removeChild(child: { parent: unknown }): void {
        const index = this.children.indexOf(child);
        if (index >= 0) {
          this.children.splice(index, 1);
        }
        child.parent = null;
      },
    };
    const self = {
      localPlayerId: 'self',
      stats: { ...initialStats(), auraRegenPerSecond: 1 },
      health: { hp: 100, downed: false },
      localState: { x: 100, y: 100 },
      timeline: { sample: () => [] },
      latestPlayers: [],
      groundEffectLayer: layer,
      // Only the fields read by updateAuraRings are needed here.
    } as unknown as GameInternals;

    updateAuraRings(self, 0);
    expect(layer.children).toHaveLength(1);
    const marker = layer.children[0]!;
    expect(marker.parent).toBe(layer);
    self.health = { hp: 0, downed: true };
    updateAuraRings(self, 1);
    expect(marker.parent).toBeNull();
  });
});

describe('F6 — reviveBurst shield codec validation', () => {
  it('rejects out-of-range reviver shields', () => {
    const burst = { type: 'reviveBurst' as const, byId: 'a', targetId: 'b', shield: 0 };
    expect(() => encodeMessage(burst)).not.toThrow();
    expect(() => encodeMessage({ ...burst, shield: MAX_HP + 1 })).toThrow();
    expect(() => encodeMessage({ ...burst, shield: -1 })).toThrow();
  });
});
