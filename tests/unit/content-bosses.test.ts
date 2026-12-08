import { describe, expect, it } from 'vitest';
import {
  BOSSES,
  CONTENT,
  GAUNT,
  NIGHTS,
  WARDEN,
  bossById,
  bossByKind,
  bossHpForPlayers,
  validateContent,
} from '@emberfall/content';
import { nightsWith, bossesWith } from './content-fixtures.ts';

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

  it('marks night 5 with the Warden and night 7 with the Gaunt', () => {
    expect(NIGHTS[4]).toEqual({ night: 5, durationMs: 70000, pulsePoints: 8, bossId: 'warden' });
    expect(NIGHTS[6]).toEqual({ night: 7, durationMs: 80000, pulsePoints: 11, bossId: 'gaunt' });
    expect(NIGHTS.filter((night) => night.bossId !== undefined)).toEqual([NIGHTS[4], NIGHTS[6]]);
  });

  it('exposes the validated boss bundle and looks both bosses up by id and kind', () => {
    expect(CONTENT.bosses).toEqual(BOSSES);
    expect(BOSSES).toEqual([WARDEN, GAUNT]);
    expect(bossById('warden')).toEqual(WARDEN);
    expect(bossByKind(6)).toEqual(WARDEN);
    expect(bossById('gaunt')).toEqual(GAUNT);
    expect(bossByKind(7)).toEqual(GAUNT);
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
