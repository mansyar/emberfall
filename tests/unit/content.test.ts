import { describe, expect, it } from 'vitest';

import {
  BOSSES,
  CAMPSITE,
  CARDS,
  CARDS_PER_BUNDLE,
  CONTENT,
  CHAIN_SPARK,
  DAWN_BELL,
  DEFAULT_WEAPON_ID,
  EMBER,
  EMBER_PISTOL,
  ENEMIES,
  FLAME_WAND,
  LIGHT,
  NEEDLE,
  NIGHTS,
  PISTOL,
  REVIVE,
  RUN,
  SCATTER,
  SHADE,
  STOKE,
  WARDEN,
  WEAPONS,
  bossById,
  bossByKind,
  bossHpForPlayers,
  cardById,
  enemyByKind,
  loadContent,
  validateContent,
  weaponById,
  weaponByWireId,
} from '@emberfall/content';

const MIN_SPAWN_FIRE_DISTANCE_PX = 220;

function weaponWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, weapons: [{ ...PISTOL, ...overrides }] };
}

function coneWeaponWith(overrides: Record<string, unknown>): unknown {
  const weapons = WEAPONS.map((weapon) =>
    weapon.id === FLAME_WAND.id ? { ...weapon, ...overrides } : weapon,
  );
  return { ...CONTENT, weapons };
}

function chainWeaponWith(overrides: Record<string, unknown>): unknown {
  const weapons = WEAPONS.map((weapon) =>
    weapon.id === CHAIN_SPARK.id ? { ...weapon, ...overrides } : weapon,
  );
  return { ...CONTENT, weapons };
}

function pulseWeaponWith(overrides: Record<string, unknown>): unknown {
  const weapons = WEAPONS.map((weapon) =>
    weapon.id === DAWN_BELL.id ? { ...weapon, ...overrides } : weapon,
  );
  return { ...CONTENT, weapons };
}

function enemyWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, enemies: [{ ...SHADE, ...overrides }] };
}

function arenaWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, arena: { ...CAMPSITE, ...overrides } };
}

function nightsWith(nights: readonly unknown[]): unknown {
  return { ...CONTENT, nights };
}

function bossesWith(bosses: readonly unknown[]): unknown {
  return { ...CONTENT, bosses };
}

function cardsWith(cards: readonly unknown[]): unknown {
  return { ...CONTENT, cards };
}

function cardAt(index: number) {
  const card = CARDS[index];
  if (card === undefined) {
    throw new Error(`The shipped bundle has no card at index ${index}.`);
  }
  return card;
}

describe('content definitions', () => {
  it('defines the Ember Pistol with the locked tuning values', () => {
    expect(EMBER_PISTOL).toEqual({
      kind: 'projectile',
      id: 'ember_pistol',
      wireId: 1,
      name: 'Ember Pistol',
      damage: 8,
      fireRatePerSecond: 3,
      projectileSpeed: 600,
      range: 520,
      projectileRadius: 3,
      magazineSize: 12,
      reloadMs: 1200,
      pellets: 1,
      spreadDeg: 0,
      basePierce: 0,
    });
  });

  it('defines the Scattergun with the locked tuning values', () => {
    expect(SCATTER).toEqual({
      kind: 'projectile',
      id: 'scatter',
      wireId: 2,
      name: 'Scattergun',
      damage: 5,
      fireRatePerSecond: 1.2,
      projectileSpeed: 560,
      range: 260,
      projectileRadius: 2.5,
      magazineSize: 6,
      reloadMs: 1200,
      pellets: 6,
      spreadDeg: 30,
      basePierce: 0,
    });
  });

  it('defines the Needle Bow with the locked tuning values', () => {
    expect(NEEDLE).toEqual({
      kind: 'projectile',
      id: 'needle',
      wireId: 3,
      name: 'Needle Bow',
      damage: 18,
      fireRatePerSecond: 1.5,
      projectileSpeed: 820,
      range: 680,
      projectileRadius: 3,
      magazineSize: 8,
      reloadMs: 1200,
      pellets: 1,
      spreadDeg: 0,
      basePierce: 2,
    });
  });

  it('defines the Flame Wand with the locked cone tuning values', () => {
    expect(FLAME_WAND).toEqual({
      kind: 'cone',
      id: 'flamewand',
      wireId: 4,
      name: 'Flame Wand',
      damage: 3,
      fireRatePerSecond: 6,
      range: 180,
      coneAngleDeg: 50,
      magazineSize: 40,
      reloadMs: 1200,
      burnDamagePerSecond: 3,
      burnDurationMs: 3000,
    });
  });

  it('defines the Chain Spark with the locked chain tuning values', () => {
    expect(CHAIN_SPARK).toEqual({
      kind: 'chain',
      id: 'spark',
      wireId: 5,
      name: 'Chain Spark',
      damage: 10,
      fireRatePerSecond: 2,
      projectileSpeed: 680,
      range: 520,
      projectileRadius: 3,
      magazineSize: 10,
      reloadMs: 1200,
      pellets: 1,
      spreadDeg: 0,
      basePierce: 0,
      baseChainCount: 2,
      chainRangePx: 160,
    });
  });

  it('defines Dawn Bell with the locked pulse tuning values', () => {
    expect(DAWN_BELL).toEqual({
      kind: 'pulse',
      id: 'bell',
      wireId: 6,
      name: 'Dawn Bell',
      damage: 12,
      fireRatePerSecond: 1 / 6,
      range: 160,
      pulseRadiusPx: 160,
      healAmount: 12,
      slowPct: 0.4,
      bossSlowPct: 0.2,
      slowDurationMs: 3000,
      magazineSize: 0,
      reloadMs: 0,
    });
  });

  // AC-1: the catalog stays valid with six unique weapons and wire ids.
  it('ships six weapons with unique ids and wire ids', () => {
    expect(WEAPONS).toEqual([EMBER_PISTOL, SCATTER, NEEDLE, FLAME_WAND, CHAIN_SPARK, DAWN_BELL]);
    expect(new Set(WEAPONS.map((weapon) => weapon.id)).size).toBe(6);
    expect(WEAPONS.map((weapon) => weapon.wireId)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('looks weapons up by id and wire id, and defaults to the Ember Pistol', () => {
    expect(DEFAULT_WEAPON_ID).toBe('ember_pistol');
    expect(weaponById(DEFAULT_WEAPON_ID)).toEqual(EMBER_PISTOL);
    expect(weaponById('scatter')?.name).toBe('Scattergun');
    expect(weaponByWireId(2)).toEqual(SCATTER);
    expect(weaponByWireId(3)?.id).toBe('needle');
    expect(weaponById('flamewand')).toEqual(FLAME_WAND);
    expect(weaponByWireId(4)).toEqual(FLAME_WAND);
    expect(weaponById('spark')).toEqual(CHAIN_SPARK);
    expect(weaponByWireId(5)).toEqual(CHAIN_SPARK);
    expect(weaponById('bell')).toEqual(DAWN_BELL);
    expect(weaponByWireId(6)).toEqual(DAWN_BELL);
    expect(weaponById('missing')).toBeUndefined();
    expect(weaponByWireId(99)).toBeUndefined();
  });

  it('keeps PISTOL as an alias of the Ember Pistol for existing callers', () => {
    expect(PISTOL).toBe(EMBER_PISTOL);
    expect(PISTOL.id).toBe('ember_pistol');
  });

  it('defines the shade with the locked tuning values', () => {
    expect(SHADE).toEqual({
      id: 'shade',
      kind: 1,
      hp: 24,
      speed: 90,
      radius: 10,
      contactDamage: 10,
      contactCooldownMs: 500,
      respawnMs: 8000,
      cost: 2,
      firstNight: 1,
      fireDamage: 5,
      behavior: 'chase',
    });
  });

  it('defines the run, light, and ember tuning', () => {
    expect(RUN).toEqual({
      nights: 10,
      dawnDurationMs: 20000,
      dawnFireHeal: 15,
      reviveHpPercent: 0.5,
    });
    expect(LIGHT).toEqual({
      baseRadiusPx: 160,
      shrinkPerNightPx: 5,
      regenPerSecond: 2,
      regenDelayMs: 3000,
      fireRateBonusPct: 0.1,
    });
    expect(EMBER).toEqual({
      pityKills: 5,
      pityKillsLowFire: 3,
      lowFirePercent: 0.5,
      swarmlingKillWeight: 0.5,
      pickupRadiusPx: 24,
      depositRadiusPx: 40,
      healPerEmber: 5,
      carryCap: 3,
    });
  });

  it('defines the stoke tuning and exposes it on CONTENT', () => {
    const expected = {
      maxCharge: 100,
      chargeMs: 3000,
      rangePx: 40,
      rangeTolerancePx: 8,
      clearsShadeCharge: 34,
      clearsBruteCharge: 67,
      emberHealPerCleared: 5,
    };
    expect(STOKE).toEqual(expected);
    expect(CONTENT.stoke).toEqual(expected);
  });

  it('rejects inverted stoke tier thresholds', () => {
    expect(() =>
      validateContent({
        ...CONTENT,
        stoke: { ...STOKE, clearsShadeCharge: 70, clearsBruteCharge: 34 },
      }),
    ).toThrow();
    expect(() =>
      validateContent({ ...CONTENT, stoke: { ...STOKE, clearsBruteCharge: 101 } }),
    ).toThrow();
  });

  it('carries ten ordered nights with the locked durations and pulse points', () => {
    expect(NIGHTS).toHaveLength(10);
    expect(NIGHTS.map((night) => night.night)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(NIGHTS.map((night) => night.durationMs)).toEqual([
      45000, 50000, 55000, 60000, 70000, 60000, 80000, 60000, 65000, 70000,
    ]);
    expect(NIGHTS.map((night) => night.pulsePoints)).toEqual([0, 4, 5, 6, 8, 9, 11, 12, 14, 16]);
  });

  // AC-1: all 22 cards are unique and every tag is represented.
  it('carries twenty-two cards covering every tag, including neutral', () => {
    expect(CARDS_PER_BUNDLE).toBe(22);
    expect(CARDS).toHaveLength(CARDS_PER_BUNDLE);
    expect(new Set(CARDS.map((card) => card.id)).size).toBe(CARDS_PER_BUNDLE);
    expect(new Set(CARDS.map((card) => card.tag))).toEqual(new Set([0, 1, 2, 3, 4]));
  });

  it('carries five enemies with unique kinds and first nights', () => {
    expect(ENEMIES).toHaveLength(5);
    expect(new Set(ENEMIES.map((enemy) => enemy.kind)).size).toBe(5);
    expect(enemyByKind(2)?.id).toBe('swarmling');
    expect(enemyByKind(3)?.behavior).toBe('charger');
    expect(enemyByKind(4)?.behavior).toBe('ranged');
    expect(enemyByKind(5)?.hp).toBe(90);
    expect(enemyByKind(99)).toBeUndefined();
  });

  it('looks up cards by id', () => {
    expect(cardById('sharpened_embers')?.modifiers.damagePct).toBe(0.2);
    expect(cardById('night_eyes')?.modifiers.outsideLightDamagePct).toBe(0.1);
    expect(cardById('missing')).toBeUndefined();
  });

  it('ships weapon cards that resolve to catalog weapons', () => {
    expect(cardById('w_scatter')).toEqual({
      id: 'w_scatter',
      name: 'Scattergun',
      description: 'Six pellets in a close cone. Equips the Scattergun.',
      tag: 0,
      maxStacks: 1,
      replacesWeaponId: 'scatter',
      modifiers: {},
    });
    expect(cardById('w_needle')).toEqual({
      id: 'w_needle',
      name: 'Needle Bow',
      description: 'A fast bolt that pierces two more bodies. Equips the Needle Bow.',
      tag: 2,
      maxStacks: 1,
      replacesWeaponId: 'needle',
      modifiers: {},
    });
    expect(cardById('w_flame')).toEqual({
      id: 'w_flame',
      name: 'Flame Wand',
      description: 'A short cone of fire that burns. Equips the Flame Wand.',
      tag: 1,
      maxStacks: 1,
      replacesWeaponId: 'flamewand',
      modifiers: {},
    });
    expect(cardById('w_spark')).toEqual({
      id: 'w_spark',
      name: 'Chain Spark',
      description: 'A bolt that leaps between targets. Equips the Chain Spark.',
      tag: 2,
      maxStacks: 1,
      replacesWeaponId: 'spark',
      modifiers: {},
    });
    expect(cardById('w_bell')).toEqual({
      id: 'w_bell',
      name: 'Dawn Bell',
      description: 'A slow bell that heals allies and slows enemies. Equips the Dawn Bell.',
      tag: 3,
      maxStacks: 1,
      replacesWeaponId: 'bell',
      modifiers: {},
    });
  });

  // AC-1/AC-2: every new card is present with the exact declared modifier set.
  it('defines the seven new upgrade cards with their locked modifiers', () => {
    expect(cardById('deep_pockets')).toMatchObject({
      tag: 0,
      maxStacks: 2,
      modifiers: { magazinePct: 0.5 },
    });
    expect(cardById('split_shot')).toMatchObject({
      tag: 2,
      maxStacks: 2,
      modifiers: { extraProjectiles: 1, damagePct: -0.1 },
    });
    expect(cardById('ember_sight')).toMatchObject({
      tag: 2,
      maxStacks: 3,
      modifiers: { critChancePct: 0.1, critDamagePct: 0.5 },
    });
    expect(cardById('kind_hands')).toMatchObject({
      tag: 3,
      maxStacks: 1,
      modifiers: { reviveSpeedPct: 0.4, reviveShieldPct: 0.25, reviveShieldMs: 5000 },
    });
    expect(cardById('shared_warmth')).toMatchObject({
      tag: 3,
      maxStacks: 1,
      modifiers: {
        auraRegenPerSecond: 1,
        auraRadiusPx: 80,
        selfRegenAnywherePerSecond: 1,
      },
    });
    expect(cardById('ember_pact')).toMatchObject({
      tag: 4,
      maxStacks: 1,
      modifiers: { outsideLightDamagePct: 0.25, maxHpFlat: -10 },
    });
    expect(cardById('second_dawn')).toMatchObject({
      tag: 4,
      maxStacks: 1,
      modifiers: { extraDawnChoices: 1 },
    });
  });

  it('defines burn cards with non-negative modifiers', () => {
    expect(cardById('kindling')).toEqual({
      id: 'kindling',
      name: 'Kindling',
      description: 'Hits ignite for 3 s. +3 burn damage per second per stack.',
      tag: 1,
      maxStacks: 2,
      modifiers: { burnDamagePerSecond: 3, burnDurationMs: 3000 },
    });
    expect(cardById('wildfire')).toEqual({
      id: 'wildfire',
      name: 'Wildfire',
      description: 'Burning targets ignite one more nearby enemy.',
      tag: 1,
      maxStacks: 1,
      modifiers: { burnSpreadCount: 1 },
    });
  });

  it('defines a 1280x720 campsite with a 100 HP fire', () => {
    expect(CAMPSITE.width).toBe(1280);
    expect(CAMPSITE.height).toBe(720);
    expect(CAMPSITE.fire).toEqual({ x: 640, y: 380, hp: 100 });
  });

  it('keeps five to seven obstacles inside the arena', () => {
    expect(CAMPSITE.obstacles.length).toBeGreaterThanOrEqual(5);
    expect(CAMPSITE.obstacles.length).toBeLessThanOrEqual(7);

    for (const obstacle of CAMPSITE.obstacles) {
      expect(obstacle.width).toBeGreaterThan(0);
      expect(obstacle.height).toBeGreaterThan(0);
      expect(obstacle.x).toBeGreaterThanOrEqual(0);
      expect(obstacle.y).toBeGreaterThanOrEqual(0);
      expect(obstacle.x + obstacle.width).toBeLessThanOrEqual(CAMPSITE.width);
      expect(obstacle.y + obstacle.height).toBeLessThanOrEqual(CAMPSITE.height);
    }
  });

  it('places eight spawn points on the arena edge, clear of obstacles and the fire', () => {
    expect(CAMPSITE.spawnPoints).toHaveLength(8);

    for (const spawn of CAMPSITE.spawnPoints) {
      const distance = Math.hypot(spawn.x - CAMPSITE.fire.x, spawn.y - CAMPSITE.fire.y);
      expect(distance).toBeGreaterThanOrEqual(MIN_SPAWN_FIRE_DISTANCE_PX);

      for (const obstacle of CAMPSITE.obstacles) {
        const inside =
          spawn.x > obstacle.x &&
          spawn.x < obstacle.x + obstacle.width &&
          spawn.y > obstacle.y &&
          spawn.y < obstacle.y + obstacle.height;
        expect(inside).toBe(false);
      }
    }
  });

  it('exposes the validated content bundle', () => {
    expect(CONTENT.weapons).toEqual(WEAPONS);
    expect(CONTENT.enemies).toEqual(ENEMIES);
    expect(CONTENT.cards).toEqual(CARDS);
    expect(CONTENT.nights).toEqual(NIGHTS);
    expect(CONTENT.run).toEqual(RUN);
    expect(CONTENT.light).toEqual(LIGHT);
    expect(CONTENT.ember).toEqual(EMBER);
    expect(CONTENT.revive).toEqual(REVIVE);
    expect(CONTENT.arena).toEqual(CAMPSITE);
  });

  it('round-trips the shipped content through the validator', () => {
    expect(validateContent(CONTENT)).toEqual(CONTENT);
  });
});

describe('warden boss content', () => {
  it('defines the Warden with the locked contract values', () => {
    expect(WARDEN).toEqual({
      id: 'warden',
      kind: 6,
      name: 'The Warden',
      hpBase: 1600,
      hpPerExtraPlayerPct: 0.5,
      radius: 20,
      speed: 45,
      phase2SpeedPct: 0.3,
      standoffPx: 40,
      warningMs: 1000,
      attacks: [
        {
          id: 'bash',
          windupMs: 700,
          activeMs: 120,
          recoveryMs: 500,
          cooldownMs: 3500,
          playerDamage: 18,
          fireDamage: 10,
          rangePx: 70,
          arcDeg: 90,
          knockbackPx: 80,
        },
        {
          id: 'wall',
          windupMs: 300,
          durationMs: 3000,
          recoveryMs: 400,
          cooldownMs: 12000,
          speedPct: 0.5,
          blockArcDeg: 120,
        },
        {
          id: 'slam',
          windupMs: 800,
          activeMs: 150,
          recoveryMs: 900,
          cooldownMs: 6000,
          playerDamage: 25,
          fireDamage: 15,
          radiusPx: 90,
          phase: 2,
        },
        {
          id: 'summon',
          windupMs: 500,
          phase1CooldownMs: 12000,
          phase2CooldownMs: 15000,
          phase1Kind: 2,
          phase1Count: 3,
          phase1Cap: 6,
          phase2Kind: 3,
          phase2Count: 2,
          totalCap: 12,
        },
      ],
      phase2AtPct: 0.6,
      staggerMs: 1200,
      weakPointMs: 4000,
      enrage: { atMs: 120000, cooldownPct: 0.25 },
      rewards: { embers: 3, fireHeal: 10, bankedPicks: 1 },
      bossNightPressurePct: 0.5,
    });
  });

  it('marks only night 5 with the Warden', () => {
    expect(NIGHTS[4]).toEqual({ night: 5, durationMs: 70000, pulsePoints: 8, bossId: 'warden' });
    expect(NIGHTS.filter((night) => night.bossId !== undefined)).toEqual([NIGHTS[4]]);
  });

  it('exposes the validated boss bundle and looks the Warden up by id and kind', () => {
    expect(CONTENT.bosses).toEqual(BOSSES);
    expect(BOSSES).toEqual([WARDEN]);
    expect(bossById('warden')).toEqual(WARDEN);
    expect(bossByKind(6)).toEqual(WARDEN);
    expect(bossById('missing')).toBeUndefined();
    expect(bossByKind(99)).toBeUndefined();
  });

  it('scales Warden max HP from 1600 solo to 4000 at four players', () => {
    expect([1, 2, 3, 4].map((players) => bossHpForPlayers(WARDEN, players))).toEqual([
      1600, 2400, 3200, 4000,
    ]);
    expect(bossHpForPlayers(WARDEN, 0)).toBe(1600);
  });
});

describe('content validation', () => {
  it('loads the shipped bundle after validation', () => {
    expect(loadContent(CONTENT)).toEqual(CONTENT);
  });

  it('rejects a zero-damage weapon at load time', () => {
    expect(() => loadContent(weaponWith({ damage: 0 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a missing spawn list at load time', () => {
    expect(() => loadContent(arenaWith({ spawnPoints: undefined }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a negative weapon damage', () => {
    expect(() => validateContent(weaponWith({ damage: -1 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a zero fire rate', () => {
    expect(() => validateContent(weaponWith({ fireRatePerSecond: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a negative enemy speed', () => {
    expect(() => validateContent(enemyWith({ speed: -90 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a first night outside 1..10', () => {
    expect(() => validateContent(enemyWith({ firstNight: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(enemyWith({ firstNight: 11 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a ranged enemy missing its projectile fields', () => {
    expect(() => validateContent(enemyWith({ behavior: 'ranged' }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() =>
      validateContent(
        enemyWith({
          behavior: 'ranged',
          attackRangePx: 280,
          attackCooldownMs: 2000,
          projectileDamage: 8,
          projectileSpeed: 220,
        }),
      ),
    ).toThrow(/projectileRadius/);
  });

  it('rejects a charger missing its detonation or fire damage', () => {
    expect(() => validateContent(enemyWith({ behavior: 'charger' }))).toThrow(/detonateRadiusPx/);
    expect(() =>
      validateContent(enemyWith({ behavior: 'charger', detonateRadiusPx: 48, fireDamage: 0 })),
    ).toThrow(/fireDamage/);
  });

  it('rejects an empty weapon list', () => {
    expect(() => validateContent({ ...CONTENT, weapons: [] })).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an empty enemy list', () => {
    expect(() => validateContent({ ...CONTENT, enemies: [] })).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an empty obstacle list', () => {
    expect(() => validateContent(arenaWith({ obstacles: [] }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an empty spawn list', () => {
    expect(() => validateContent(arenaWith({ spawnPoints: [] }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an obstacle outside the arena', () => {
    const obstacles = [{ x: 1200, y: 0, width: 200, height: 100 }, ...CAMPSITE.obstacles.slice(1)];

    expect(() => validateContent(arenaWith({ obstacles }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a zero-size obstacle', () => {
    const obstacles = [{ x: 10, y: 10, width: 0, height: 10 }, ...CAMPSITE.obstacles.slice(1)];

    expect(() => validateContent(arenaWith({ obstacles }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a spawn point inside an obstacle', () => {
    const obstacles = [
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 1100, y: 0, width: 100, height: 100 },
      { x: 0, y: 620, width: 100, height: 100 },
      { x: 1100, y: 620, width: 100, height: 100 },
      { x: 590, y: 0, width: 100, height: 40 },
    ];

    expect(() => validateContent(arenaWith({ obstacles }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a spawn point too close to the fire', () => {
    const spawnPoints = CAMPSITE.spawnPoints.map(() => ({
      x: CAMPSITE.fire.x,
      y: CAMPSITE.fire.y,
    }));

    expect(() => validateContent(arenaWith({ spawnPoints }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a fire outside the arena', () => {
    expect(() =>
      validateContent(arenaWith({ fire: { x: 2000, y: CAMPSITE.fire.y, hp: CAMPSITE.fire.hp } })),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate weapon ids', () => {
    expect(() =>
      validateContent({ ...CONTENT, weapons: [PISTOL, { ...PISTOL, damage: 9 }] }),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate weapon wire ids', () => {
    expect(() =>
      validateContent({ ...CONTENT, weapons: [EMBER_PISTOL, { ...SCATTER, wireId: 1 }] }),
    ).toThrow(/wire ids/);
  });

  it('rejects a weapon wire id outside 1..255', () => {
    expect(() => validateContent(weaponWith({ wireId: 0 }))).toThrow(/Invalid Emberfall content/);
    expect(() => validateContent(weaponWith({ wireId: 256 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a weapon with no pellets', () => {
    expect(() => validateContent(weaponWith({ pellets: 0 }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a weapon with negative spread or pierce', () => {
    expect(() => validateContent(weaponWith({ spreadDeg: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(weaponWith({ basePierce: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a weapon kind other than projectile, cone, chain, or pulse', () => {
    expect(() => validateContent(weaponWith({ kind: 'beam' }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('accepts the pulse weapon and rejects invalid pulse tuning', () => {
    expect(validateContent(pulseWeaponWith({}))).toBeDefined();
    expect(() => validateContent(pulseWeaponWith({ pulseRadiusPx: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ healAmount: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ slowPct: 1.5 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ bossSlowPct: -0.1 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ slowDurationMs: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(pulseWeaponWith({ magazineSize: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('accepts a cone angle from 1 through 360 and rejects anything else', () => {
    expect(validateContent(coneWeaponWith({ coneAngleDeg: 360 }))).toBeDefined();
    expect(() => validateContent(coneWeaponWith({ coneAngleDeg: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(coneWeaponWith({ coneAngleDeg: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(coneWeaponWith({ coneAngleDeg: 361 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a cone weapon with non-positive burn values', () => {
    expect(() => validateContent(coneWeaponWith({ burnDamagePerSecond: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(coneWeaponWith({ burnDurationMs: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a chain weapon with a non-positive range or an invalid jump count', () => {
    expect(() => validateContent(chainWeaponWith({ chainRangePx: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(chainWeaponWith({ chainRangePx: -1 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(chainWeaponWith({ baseChainCount: 0 }))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() => validateContent(chainWeaponWith({ baseChainCount: 1.5 }))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects duplicate wire ids across projectile, cone, chain, and pulse weapons', () => {
    expect(() =>
      validateContent({ ...CONTENT, weapons: [EMBER_PISTOL, { ...FLAME_WAND, wireId: 1 }] }),
    ).toThrow(/wire ids/);
    expect(() =>
      validateContent({ ...CONTENT, weapons: [EMBER_PISTOL, { ...CHAIN_SPARK, wireId: 1 }] }),
    ).toThrow(/wire ids/);
    expect(() =>
      validateContent({ ...CONTENT, weapons: [EMBER_PISTOL, { ...DAWN_BELL, wireId: 1 }] }),
    ).toThrow(/wire ids/);
  });

  it('rejects duplicate enemy ids', () => {
    expect(() => validateContent({ ...CONTENT, enemies: [SHADE, { ...SHADE, hp: 30 }] })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects duplicate enemy kinds', () => {
    const enemies = ENEMIES.map((enemy) => ({ ...enemy, kind: 1 }));

    expect(() => validateContent({ ...CONTENT, enemies })).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate card ids', () => {
    const first = cardAt(0);
    const cards = [first, { ...first }, ...CARDS.slice(2)];

    expect(() => validateContent(cardsWith(cards))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a card bundle missing a tag', () => {
    const cards = CARDS.map((card) => ({ ...card, tag: 1 }));

    expect(() => validateContent(cardsWith(cards))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a card bundle without exactly twenty-two cards', () => {
    expect(() => validateContent(cardsWith(CARDS.slice(0, CARDS_PER_BUNDLE - 1)))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an out-of-range card tag', () => {
    const first = cardAt(0);

    expect(() => validateContent(cardsWith([{ ...first, tag: 5 }, ...CARDS.slice(1)]))).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a card whose replacesWeaponId does not resolve', () => {
    const first = cardAt(0);

    expect(() =>
      validateContent(cardsWith([{ ...first, replacesWeaponId: 'missing' }, ...CARDS.slice(1)])),
    ).toThrow(/replacesWeaponId/);
  });

  it('rejects a night table that is missing or has an extra night', () => {
    expect(() => validateContent(nightsWith(NIGHTS.slice(0, 9)))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() =>
      validateContent(nightsWith([...NIGHTS, { night: 11, durationMs: 60000, pulsePoints: 20 }])),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a night table out of order', () => {
    const nights = NIGHTS.map((night) => ({ ...night, night: 1 }));

    expect(() => validateContent(nightsWith(nights))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a run whose night count does not match the table', () => {
    expect(() => validateContent({ ...CONTENT, run: { ...RUN, nights: 9 } })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects an unknown arena field', () => {
    expect(() => validateContent(arenaWith({ lava: true }))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an unknown card modifier', () => {
    const first = cardAt(0);
    const cards = [
      { ...first, modifiers: { ...first.modifiers, luckPct: 0.1 } },
      ...CARDS.slice(1),
    ];

    expect(() => validateContent(cardsWith(cards))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects negative burn modifiers on a card', () => {
    const first = cardAt(0);

    for (const field of ['burnDamagePerSecond', 'burnDurationMs', 'burnSpreadCount']) {
      const cards = [
        { ...first, modifiers: { ...first.modifiers, [field]: -1 } },
        ...CARDS.slice(1),
      ];

      expect(() => validateContent(cardsWith(cards))).toThrow(/Invalid Emberfall content/);
    }
  });

  it('rejects a bundle without the revive section', () => {
    const withoutRevive: Record<string, unknown> = { ...CONTENT };
    delete withoutRevive.revive;

    expect(() => validateContent(withoutRevive)).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a revive range that is not positive', () => {
    expect(() => validateContent({ ...CONTENT, revive: { ...REVIVE, rangePx: -1 } })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('rejects a revive channel table missing a party size', () => {
    expect(() =>
      validateContent({
        ...CONTENT,
        revive: { ...REVIVE, channelMsByParty: { two: 1500, three: 1250 } },
      }),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects a revive decay above one', () => {
    expect(() =>
      validateContent({ ...CONTENT, revive: { ...REVIVE, releaseDecayPerSecond: 1.5 } }),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an unknown revive field', () => {
    expect(() => validateContent({ ...CONTENT, revive: { ...REVIVE, lava: true } })).toThrow(
      /Invalid Emberfall content/,
    );
  });

  it('reports the failing path in the error message', () => {
    expect(() => validateContent(weaponWith({ damage: -1 }))).toThrow(/weapons/);
  });

  it('rejects an empty boss list', () => {
    expect(() => validateContent(bossesWith([]))).toThrow(/Invalid Emberfall content/);
  });

  it('rejects duplicate boss ids', () => {
    expect(() => validateContent(bossesWith([WARDEN, { ...WARDEN }]))).toThrow(/boss ids/);
  });

  it('rejects duplicate boss kinds', () => {
    const bosses = [WARDEN, { ...WARDEN, id: 'other', name: 'Other' }];

    expect(() => validateContent(bossesWith(bosses))).toThrow(/boss kinds/);
  });

  it('rejects a boss kind that collides with an enemy kind', () => {
    expect(() => validateContent(bossesWith([{ ...WARDEN, kind: 2 }]))).toThrow(/enemy kinds/);
  });

  it('rejects a night that references an unknown boss', () => {
    const nights = NIGHTS.map((night) =>
      night.night === 5 ? { ...night, bossId: 'missing' } : night,
    );

    expect(() => validateContent(nightsWith(nights))).toThrow(/night boss/);
  });

  it('rejects a boss missing an attack or declaring one twice', () => {
    expect(() =>
      validateContent(bossesWith([{ ...WARDEN, attacks: WARDEN.attacks.slice(0, 3) }])),
    ).toThrow(/attacks/);
    expect(() =>
      validateContent(bossesWith([{ ...WARDEN, attacks: [WARDEN.attacks[0], ...WARDEN.attacks] }])),
    ).toThrow(/attacks/);
  });

  it('rejects a boss percentage outside 0..1', () => {
    expect(() => validateContent(bossesWith([{ ...WARDEN, phase2AtPct: 1.5 }]))).toThrow(
      /Invalid Emberfall content/,
    );
    expect(() =>
      validateContent(bossesWith([{ ...WARDEN, enrage: { atMs: 1000, cooldownPct: -0.1 } }])),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects non-integer boss rewards and caps', () => {
    expect(() =>
      validateContent(bossesWith([{ ...WARDEN, rewards: { ...WARDEN.rewards, embers: 1.5 } }])),
    ).toThrow(/Invalid Emberfall content/);
    const summon = WARDEN.attacks[3];
    expect(() =>
      validateContent(
        bossesWith([
          { ...WARDEN, attacks: [...WARDEN.attacks.slice(0, 3), { ...summon, totalCap: -1 }] },
        ]),
      ),
    ).toThrow(/Invalid Emberfall content/);
  });

  it('rejects an unknown boss field', () => {
    expect(() => validateContent(bossesWith([{ ...WARDEN, lava: true }]))).toThrow(
      /Invalid Emberfall content/,
    );
  });
});
