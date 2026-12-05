import { describe, expect, it } from 'vitest';

import {
  BOSSES,
  CAMPSITE,
  CARDS,
  CONTENT,
  EMBER,
  ENEMIES,
  LIGHT,
  NIGHTS,
  PISTOL,
  REVIVE,
  RUN,
  SHADE,
  STOKE,
  WARDEN,
  bossById,
  bossByKind,
  bossHpForPlayers,
  cardById,
  enemyByKind,
  loadContent,
  validateContent,
} from '@emberfall/content';

const MIN_SPAWN_FIRE_DISTANCE_PX = 220;

function weaponWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, weapons: [{ ...PISTOL, ...overrides }] };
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
  it('defines the pistol with the locked tuning values', () => {
    expect(PISTOL).toEqual({
      id: 'pistol',
      damage: 8,
      fireRatePerSecond: 3,
      projectileSpeed: 600,
      range: 520,
      projectileRadius: 3,
      magazineSize: 12,
      reloadMs: 1200,
    });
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

  it('carries eight cards covering every tag', () => {
    expect(CARDS).toHaveLength(8);
    expect(new Set(CARDS.map((card) => card.id)).size).toBe(8);
    expect(new Set(CARDS.map((card) => card.tag))).toEqual(new Set([1, 2, 3, 4]));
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
    expect(CONTENT.weapons).toEqual([PISTOL]);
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

  it('rejects a card bundle without exactly eight cards', () => {
    expect(() => validateContent(cardsWith(CARDS.slice(0, 7)))).toThrow(
      /Invalid Emberfall content/,
    );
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
