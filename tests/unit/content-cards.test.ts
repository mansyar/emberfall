import { describe, expect, it } from 'vitest';
import { CARDS, CARDS_PER_BUNDLE, cardById, validateContent } from '@emberfall/content';
import { cardsWith, cardAt } from './content-fixtures.ts';

describe('content definitions', () => {
  // AC-1: all 22 cards are unique and every tag is represented.
  it('carries twenty-two cards covering every tag, including neutral', () => {
    expect(CARDS_PER_BUNDLE).toBe(22);
    expect(CARDS).toHaveLength(CARDS_PER_BUNDLE);
    expect(new Set(CARDS.map((card) => card.id)).size).toBe(CARDS_PER_BUNDLE);
    expect(new Set(CARDS.map((card) => card.tag))).toEqual(new Set([0, 1, 2, 3, 4]));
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
});

describe('content validation', () => {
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
});
