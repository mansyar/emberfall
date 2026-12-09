/**
 * Phase 4 client cards: Dawn Bell's cooldown cadence, split-shot firing,
 * Ember Sight crits, Kind Hands shields, Shared Warmth auras, and Ember Pact's
 * max-HP clamp.
 */
import { CAMPSITE, CARDS, DAWN_BELL, FLAME_WAND, PISTOL, SCATTER } from '@emberfall/content';
import {
  BASE_MAX_HP,
  computeStats,
  type Loadout,
  type PlayerStats,
  type ShotMessage,
  type WeaponProfile,
} from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import {
  canFire,
  cooldownStatus,
  consumeRound,
  createAmmo,
  fireCooldownMs,
  isCooldownWeapon,
} from '../../client/src/game/ammo';
import { CombatController } from '../../client/src/game/combat-controller';
import { MOVE_SPEED_PX_PER_SEC } from '../../client/src/game/constants';
import { resolveConditions } from '../../client/src/game/conditions';
import { critFeedback } from '../../client/src/game/feedback';
import type { GameInternals } from '../../client/src/game/visuals-types';
import {
  applyDamage,
  auraRegenPerSecond,
  clampShield,
  clearShield,
  grantShield,
  healBy,
  reviveAt,
  stepRegen,
  stepShield,
} from '../../client/src/game/health';
import { channelDurationMs, reviveSpeedMultiplier } from '../../client/src/game/revive';

function statsFor(weapon: WeaponProfile, loadout: Loadout = {}): PlayerStats {
  return computeStats(
    { maxHp: BASE_MAX_HP, moveSpeed: MOVE_SPEED_PX_PER_SEC, weapon },
    loadout,
    CARDS,
  );
}

interface HitUpload {
  readonly enemyId: string;
  readonly seq: number;
  readonly damage: number;
}

interface Harness {
  readonly self: GameInternals;
  readonly controller: CombatController;
  readonly stats: PlayerStats;
  readonly shots: ShotMessage[];
  readonly hits: HitUpload[];
}

function harness(
  weapon: WeaponProfile,
  loadout: Loadout = {},
  rng: () => number = Math.random,
): Harness {
  const stats = statsFor(weapon, loadout);
  const shots: ShotMessage[] = [];
  const hits: HitUpload[] = [];
  const noop = (): void => {};

  const self = {
    localPlayerId: 'local',
    nextFireAtMs: 0,
    ammo: createAmmo(stats.magazineSize, stats.weaponId),
    stats,
    activeWeapon: weapon,
    loadout,
    isInsideLight: () => true,
    applyConditions: noop,
    localState: { x: 0, y: 0, vx: 0, vy: 0 },
    aimRad: 0,
    nextSeq: () => shots.length + 1,
    callbacks: {
      sendShot: (message: Omit<ShotMessage, 'type' | 'playerId'>): void => {
        shots.push({ ...message, type: 'shot', playerId: 'local' });
      },
      sendHit: (message: HitUpload): void => {
        hits.push(message);
      },
    },
    audio: {
      playWeaponFire: noop,
      playCue: noop,
      playPing: noop,
    },
    vfx: { emit: noop },
    effectLayer: { addChild: noop },
    projectileLayer: { addChild: noop },
    trails: [],
    coneBursts: [],
    chainArcs: [],
    projectiles: [],
    projectileVisuals: new Map(),
    nextProjectileUid: 1,
    combatWeaponId: stats.weaponId,
    arenaId: 'campsite',
    arenaContent: CAMPSITE,
    latestHazards: [],
    localSlowed: false,
    burnGateAtMs: new Map(),
    health: { hp: BASE_MAX_HP, downed: false },
    obstacles: [],
    latestBoss: null,
    lastHitCrit: false,
    lastHitCritAtMs: 0,
    latestEnemies: [
      {
        id: 'enemy',
        kind: 'wisp',
        x: 120,
        y: 0,
        hp: 100,
        maxHp: 100,
        downed: false,
        burnUntilMs: 0,
        shield: 0,
      },
    ],
  } as unknown as GameInternals;

  return { self, controller: new CombatController(self, rng), stats, shots, hits };
}

describe('Phase 4 client cards', () => {
  describe('Dawn Bell cooldown firing', () => {
    it('keeps its magazine empty and fires on its own cadence', () => {
      const stats = statsFor(DAWN_BELL);
      expect(stats.magazineSize).toBe(0);
      const ammo = createAmmo(stats.magazineSize, stats.weaponId);
      expect(isCooldownWeapon(ammo)).toBe(true);
      expect(canFire(ammo, 0)).toBe(true);
      expect(consumeRound(ammo, 0, 0)).toBe(ammo);
      expect(ammo.rounds).toBe(0);
    });

    it('reports a 6 s cooldown after firing and cannot double-fire', () => {
      const h = harness(DAWN_BELL);
      const conditions = resolveConditions(h.stats, false, 0);
      expect(fireCooldownMs(conditions.fireRatePerSecond)).toBeCloseTo(6_000);

      h.controller.tryFire(1_000, conditions);
      h.controller.tryFire(1_001, conditions);
      expect(h.shots).toHaveLength(1);
      expect(h.self.projectiles).toHaveLength(0);
      expect(h.self.coneBursts).toHaveLength(0);
      expect(h.self.nextFireAtMs).toBeCloseTo(7_000);

      const status = cooldownStatus(4_000, h.self.nextFireAtMs, conditions.fireRatePerSecond);
      expect(status.remainingMs).toBeCloseTo(3_000);
      expect(status.totalMs).toBeCloseTo(6_000);
      expect(status.progress).toBeCloseTo(0.5);

      h.controller.tryFire(7_000, conditions);
      expect(h.shots).toHaveLength(2);
    });
  });

  describe('split-shot firing', () => {
    it('spawns one projectile per Scatter pellet with its configured spread', () => {
      const h = harness(SCATTER);
      h.controller.tryFire(500, resolveConditions(h.stats, false, 0));

      expect(h.stats.pellets).toBeGreaterThan(1);
      expect(h.self.projectiles).toHaveLength(h.stats.pellets);
      expect(h.self.coneBursts).toHaveLength(0);
      expect(new Set(h.self.projectiles.map((shot) => shot.projectile.seq)).size).toBe(1);
    });

    it('uses a stats-driven cone burst for Flame Wand', () => {
      const h = harness(FLAME_WAND);
      h.controller.tryFire(500, resolveConditions(h.stats, false, 0));
      expect(h.self.coneBursts).toHaveLength(1);
      expect(h.self.projectiles).toHaveLength(0);
      expect(h.stats.coneAngleDeg).toBeGreaterThan(0);
    });
  });

  describe('Ember Sight crits', () => {
    it('multiplies only a successful roll', () => {
      expect(critFeedback(0, 0.3, 10, 1.5)).toEqual({ damage: 15, crit: true });
      expect(critFeedback(0.3, 0.3, 10, 1.5)).toEqual({ damage: 10, crit: false });
    });

    it('rolls once per direct hit and flags the presentation layer', () => {
      const crit = harness(PISTOL, { ember_sight: 3 }, () => 0);
      expect(crit.stats.critChance).toBeGreaterThan(0);
      crit.controller.tryFire(1_000, resolveConditions(crit.stats, false, 0));
      crit.controller.advance(500);

      expect(crit.hits).toHaveLength(1);
      expect(crit.hits[0]?.damage).toBeCloseTo(crit.stats.damage * crit.stats.critMultiplier);
      expect(crit.self.lastHitCrit).toBe(true);
      expect(crit.self.lastHitCritAtMs).toBeGreaterThan(0);
    });

    it('leaves damage untouched when the roll misses', () => {
      const normal = harness(PISTOL, { ember_sight: 3 }, () => 0.999);
      normal.controller.tryFire(1_000, resolveConditions(normal.stats, false, 0));
      normal.controller.advance(500);

      expect(normal.hits).toHaveLength(1);
      expect(normal.hits[0]?.damage).toBeCloseTo(normal.stats.damage);
      expect(normal.self.lastHitCrit).toBe(false);
    });
  });

  describe('Kind Hands shield', () => {
    it('covers 25% of max HP, absorbs damage first, then expires', () => {
      const maxHp = 120;
      const shield = grantShield({ hp: 40, downed: false }, 999, maxHp);
      expect(shield.shield).toBe(30);
      expect(shield.shieldRemainingMs).toBe(5_000);

      const absorbed = applyDamage(shield, 20);
      expect(absorbed.hp).toBe(40);
      expect(absorbed.shield).toBe(10);

      const through = applyDamage(absorbed, 25);
      expect(through.hp).toBe(25);
      expect(through.shield).toBe(0);

      expect(stepShield(shield, 5_000).shield).toBe(0);
      expect(stepShield(shield, 5_000).shieldRemainingMs).toBe(0);
    });

    it('is never granted while downed and is clamped by Ember Pact', () => {
      expect(grantShield({ hp: 5, downed: true }, 20, 100).shield).toBeUndefined();
      const capped = clampShield(
        { hp: 5, downed: false, shield: 25, shieldRemainingMs: 4_000 },
        90,
      );
      expect(capped.shield).toBe(22);
      expect(clearShield(capped).shield).toBe(0);
    });

    it('shortens the revive bar additively with Last Ember', () => {
      expect(reviveSpeedMultiplier(0.4, false)).toBeCloseTo(1.4);
      expect(reviveSpeedMultiplier(0.4, true)).toBeCloseTo(1.9);
      expect(channelDurationMs(2, 0.4)).toBeCloseTo(1_500 / 1.4);
      expect(channelDurationMs(2, 0.4, true)).toBeCloseTo(1_500 / 1.9);
    });
  });

  describe('Shared Warmth aura', () => {
    const stats = { selfRegenAnywherePerSecond: 1, auraRadiusPx: 80 };

    it('regenerates the holder anywhere and one living ally inside 80 px', () => {
      const players = [
        { id: 'local', x: 0, y: 0, downed: false, aura: true },
        { id: 'ally', x: 60, y: 0, downed: false, aura: true },
        { id: 'far', x: 200, y: 0, downed: false, aura: true },
        { id: 'down', x: 10, y: 0, downed: true, aura: true },
        { id: 'plain', x: 20, y: 0, downed: false },
      ];
      expect(auraRegenPerSecond(stats, players, 'local', { x: 0, y: 0 })).toBe(2);
      expect(auraRegenPerSecond(stats, [], 'local', { x: 0, y: 0 })).toBe(1);
      expect(auraRegenPerSecond(stats, players, 'ally', { x: 60, y: 0 })).toBe(2);
      expect(
        auraRegenPerSecond(
          stats,
          players.filter((player) => player.id === 'far'),
          'ally',
          {
            x: 60,
            y: 0,
          },
        ),
      ).toBe(1);
    });

    it('counts each ally once and does not revive a downed holder', () => {
      const players = [
        { id: 'ally', x: 10, y: 0, downed: false, aura: true },
        { id: 'ally', x: 20, y: 0, downed: false, aura: true },
      ];
      expect(auraRegenPerSecond(stats, players, 'local', { x: 0, y: 0 })).toBe(2);
      const downed = { hp: 0, downed: true };
      expect(stepRegen(downed, 5, 1_000, 100)).toBe(downed);
    });
  });

  describe('Ember Pact', () => {
    it('clamps current HP and overshield to the reduced maximum', () => {
      const pact = statsFor(PISTOL, { ember_pact: 1 });
      expect(pact.maxHp).toBe(BASE_MAX_HP - 10);

      const revived = reviveAt({ hp: 0, downed: true }, 999, pact.maxHp);
      expect(revived.hp).toBe(pact.maxHp);
      const healed = healBy({ hp: pact.maxHp - 1, downed: false }, 50, pact.maxHp);
      expect(healed.hp).toBe(pact.maxHp);
      expect(clampShield({ hp: 10, downed: false, shield: 30 }, pact.maxHp).shield).toBe(22);
    });
  });
});
