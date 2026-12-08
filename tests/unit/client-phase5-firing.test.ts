/**
 * Phase 5 client firing: cone streams, Chain Spark's non-piercing primary bolt,
 * remote cone events, and server-confirmed chain arcs.
 */
import { CARDS, CHAIN_SPARK, FLAME_WAND, PISTOL } from '@emberfall/content';
import {
  BASE_MAX_HP,
  computeStats,
  type Loadout,
  type PlayerStats,
  type ShotMessage,
  type WeaponProfile,
} from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import { createAmmo, equipWeapon } from '../../client/src/game/ammo';
import { CombatController } from '../../client/src/game/combat-controller';
import { MOVE_SPEED_PX_PER_SEC } from '../../client/src/game/constants';
import { resolveConditions } from '../../client/src/game/conditions';
import type { GameInternals } from '../../client/src/game/visuals-types';

interface FireCall {
  readonly weaponId: string;
  readonly remote: boolean;
}

interface Harness {
  readonly self: GameInternals;
  readonly controller: CombatController;
  readonly stats: PlayerStats;
  readonly shots: ShotMessage[];
  readonly fireCalls: FireCall[];
}

function statsFor(weapon: WeaponProfile, loadout: Loadout = {}): PlayerStats {
  return computeStats(
    { maxHp: BASE_MAX_HP, moveSpeed: MOVE_SPEED_PX_PER_SEC, weapon },
    loadout,
    CARDS,
  );
}

function harness(weapon: WeaponProfile, loadout: Loadout = {}): Harness {
  const stats = statsFor(weapon, loadout);
  const shots: ShotMessage[] = [];
  const fireCalls: FireCall[] = [];
  const noop = (): void => {};

  // Minimal harness: the controller only touches the fields initialized here.
  const self = {
    localPlayerId: 'local',
    nextFireAtMs: 0,
    ammo: createAmmo(stats.magazineSize, stats.weaponId),
    stats,
    activeWeapon: weapon,
    loadout,
    isInsideLight: () => true,
    applyConditions: noop,
    localState: { x: 10, y: 20, vx: 0, vy: 0 },
    aimRad: 0,
    nextSeq: () => 1,
    callbacks: {
      sendShot: (message: Omit<ShotMessage, 'type' | 'playerId'>): void => {
        shots.push({ ...message, type: 'shot', playerId: 'local' });
      },
      sendHit: noop,
    },
    audio: {
      playWeaponFire: (weaponId: string, options?: { readonly remote?: boolean }): void => {
        fireCalls.push({ weaponId, remote: options?.remote ?? false });
      },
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
    burnGateAtMs: new Map(),
  } as unknown as GameInternals;

  return { self, controller: new CombatController(self), stats, shots, fireCalls };
}

describe('Phase 5 client firing', () => {
  it('Flame Wand consumes one round per cadence tick without spawning a projectile', () => {
    const h = harness(FLAME_WAND);
    const conditions = resolveConditions(h.stats, true, 100);
    h.controller.tryFire(1000, conditions);

    expect(h.shots).toHaveLength(1);
    expect(h.shots[0]?.weaponId).toBe(FLAME_WAND.wireId);
    expect(h.self.ammo.rounds).toBe(FLAME_WAND.magazineSize - 1);
    expect(h.self.projectiles).toHaveLength(0);
    expect(h.self.coneBursts).toHaveLength(1);
    expect(h.fireCalls[0]).toEqual({ weaponId: 'flamewand', remote: false });
    expect(h.self.nextFireAtMs).toBeGreaterThan(1000);
  });

  it('does not fire twice inside one cadence window', () => {
    const h = harness(FLAME_WAND);
    const conditions = resolveConditions(h.stats, true, 100);
    h.controller.tryFire(1000, conditions);
    h.controller.tryFire(1001, conditions);

    expect(h.shots).toHaveLength(1);
    expect(h.self.ammo.rounds).toBe(FLAME_WAND.magazineSize - 1);
  });

  it('a weapon swap cancels the old stream, resets the magazine, and fires immediately', () => {
    const h = harness(FLAME_WAND);
    const conditions = resolveConditions(h.stats, true, 100);
    h.controller.tryFire(1000, conditions);

    const nextStats = statsFor(CHAIN_SPARK);
    h.self.stats = nextStats;
    h.self.ammo = equipWeapon(h.self.ammo, {
      id: nextStats.weaponId,
      magazineSize: nextStats.magazineSize,
    });
    h.controller.tryFire(1001, resolveConditions(nextStats, true, 100));

    expect(h.self.coneBursts).toHaveLength(0);
    expect(h.self.projectiles).toHaveLength(1);
    expect(h.self.ammo.rounds).toBe(CHAIN_SPARK.magazineSize - 1);
    expect(h.shots[1]?.weaponId).toBe(CHAIN_SPARK.wireId);
  });

  it("Chain Spark's primary bolt stops at its first hit even with Through and Through", () => {
    const h = harness(CHAIN_SPARK, { through_and_through: 1 });
    expect(h.stats.pierce).toBeGreaterThan(0);

    h.controller.tryFire(1000, resolveConditions(h.stats, true, 100));
    const shot = h.self.projectiles[0];

    expect(shot?.projectile.weapon.pierce).toBe(0);
    expect(shot?.projectile.weapon.weaponId).toBe('spark');
    expect(h.fireCalls[0]).toEqual({ weaponId: 'spark', remote: false });
  });

  it('a remote cone shot draws a cone and plays an attenuated cue', () => {
    const h = harness(PISTOL);
    h.controller.handleShotEvent({
      type: 'shotEvent',
      playerId: 'remote',
      seq: 1,
      x: 40,
      y: 60,
      aim: 0.5,
      weaponId: FLAME_WAND.wireId,
    });

    expect(h.self.coneBursts).toHaveLength(1);
    expect(h.self.trails).toHaveLength(0);
    expect(h.fireCalls[0]).toEqual({ weaponId: 'flamewand', remote: true });
  });

  it('a chain arc with at least two points creates one visual', () => {
    const h = harness(PISTOL);
    h.controller.handleChainArc({
      type: 'chainArc',
      playerId: 'remote',
      seq: 1,
      points: [
        { x: 0, y: 0 },
        { x: 40, y: 10 },
        { x: 80, y: -10 },
      ],
    });

    expect(h.self.chainArcs).toHaveLength(1);
    expect(h.self.chainArcs[0]?.visual.expired).toBe(false);

    h.controller.handleChainArc({
      type: 'chainArc',
      playerId: 'remote',
      seq: 2,
      points: [{ x: 0, y: 0 }],
    });
    expect(h.self.chainArcs).toHaveLength(1);
  });
});
