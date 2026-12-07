import { describe, expect, it } from 'vitest';

import {
  CARDS,
  DEFAULT_WEAPON_ID,
  NEEDLE,
  PISTOL,
  SCATTER,
  SHADE,
  cardById,
} from '@emberfall/content';
import { createRng, type CardDefinition } from '@emberfall/shared';

import {
  autoPickCard,
  buildOffer,
  loadoutCards,
  pickFromOffer,
  statsFor,
} from '../../server/src/sim/loadout.ts';
import {
  acceptHit,
  createWorld,
  ensurePlayer,
  type EnemyState,
} from '../../server/src/sim/world.ts';

function allMaxedExcept(ids: readonly string[]): Record<string, number> {
  const loadout: Record<string, number> = {};
  for (const card of CARDS) {
    loadout[card.id] = ids.includes(card.id) ? 0 : card.maxStacks;
  }
  return loadout;
}

describe('buildOffer', () => {
  it('offers three distinct valid cards', () => {
    const offer = buildOffer(CARDS, {}, createRng(1));

    expect(offer).toHaveLength(3);
    expect(new Set(offer).size).toBe(3);
    for (const cardId of offer) {
      expect(cardById(cardId)?.maxStacks).toBeGreaterThan(0);
    }
  });

  it('never offers a maxed card', () => {
    const loadout = allMaxedExcept(['night_eyes']);
    const offer = buildOffer(CARDS, loadout, createRng(2));

    expect(offer).toHaveLength(3);
    expect(offer.every((cardId) => cardId === 'night_eyes')).toBe(true);
  });

  it('returns an empty offer when every card is maxed', () => {
    const loadout = allMaxedExcept([]);

    expect(buildOffer(CARDS, loadout, createRng(3))).toEqual([]);
  });

  it('guarantees a card matching an owned tag when one is valid', () => {
    const loadout = { sharpened_embers: 1, thicker_cloak: 1 };
    for (let seed = 1; seed <= 12; seed += 1) {
      const offer = buildOffer(CARDS, loadout, createRng(seed));
      const tags = offer.map((cardId) => cardById(cardId)?.tag);
      expect(tags.some((tag) => tag === 1 || tag === 3)).toBe(true);
    }
  });

  it('fills to three with duplicates when fewer than three cards are valid', () => {
    const small: readonly CardDefinition[] = [
      { id: 'a', tag: 1, maxStacks: 2, modifiers: {} },
      { id: 'b', tag: 2, maxStacks: 2, modifiers: {} },
    ];

    const offer = buildOffer(small, {}, createRng(4));

    expect(offer).toHaveLength(3);
    expect(offer.every((cardId) => cardId === 'a' || cardId === 'b')).toBe(true);
  });

  it('is deterministic for one random stream', () => {
    expect(buildOffer(CARDS, {}, createRng(9))).toEqual(buildOffer(CARDS, {}, createRng(9)));
  });

  it('never re-offers a picked weapon card, even after switching weapons', () => {
    const loadout = { w_scatter: 1, w_needle: 1 };

    for (let seed = 1; seed <= 20; seed += 1) {
      const offer = buildOffer(CARDS, loadout, createRng(seed));
      expect(offer).not.toContain('w_scatter');
      expect(offer).not.toContain('w_needle');
    }
  });

  it('never re-offers a picked flame wand or chain spark card', () => {
    const loadout = { w_flame: 1, w_spark: 1 };

    for (let seed = 1; seed <= 20; seed += 1) {
      const offer = buildOffer(CARDS, loadout, createRng(seed));
      expect(offer).not.toContain('w_flame');
      expect(offer).not.toContain('w_spark');
    }
  });

  it('keeps an unpicked weapon card eligible after one weapon is picked', () => {
    const loadout = { w_scatter: 1 };
    let needleOffered = false;

    for (let seed = 1; seed <= 20; seed += 1) {
      const offer = buildOffer(CARDS, loadout, createRng(seed));
      expect(offer).not.toContain('w_scatter');
      if (offer.includes('w_needle')) {
        needleOffered = true;
      }
    }
    expect(needleOffered).toBe(true);
  });

  it('allows picking an unpicked weapon card after another weapon was picked', () => {
    expect(pickFromOffer(CARDS, { w_scatter: 1 }, ['w_needle'], 'w_needle')).toEqual({
      ok: true,
      loadout: { w_scatter: 1, w_needle: 1 },
      tag: 2,
    });
  });

  it('does not treat a neutral tag as an owned synergy', () => {
    const small: readonly CardDefinition[] = [
      { id: 'neutral', tag: 0, maxStacks: 2, modifiers: {} },
      { id: 'fire', tag: 1, maxStacks: 2, modifiers: {} },
    ];

    // With tag 0 wrongly owned, `neutral` would outrank `fire` on synergy.
    expect(autoPickCard(small, { neutral: 1 }, ['fire', 'neutral'])).toBe('fire');
  });
});

describe('pickFromOffer', () => {
  const offer = ['sharpened_embers', 'quick_step', 'thicker_cloak'] as const;

  it('increments the stack and returns the card tag', () => {
    const result = pickFromOffer(CARDS, {}, offer, 'thicker_cloak');

    expect(result).toEqual({
      ok: true,
      loadout: { thicker_cloak: 1 },
      tag: 3,
    });
  });

  it('adds to an existing stack', () => {
    const result = pickFromOffer(CARDS, { sharpened_embers: 2 }, offer, 'sharpened_embers');

    expect(result).toEqual({
      ok: true,
      loadout: { sharpened_embers: 3 },
      tag: 1,
    });
  });

  it('rejects a card that is not offered', () => {
    expect(pickFromOffer(CARDS, {}, offer, 'night_eyes')).toEqual({
      ok: false,
      reason: 'not_offered',
    });
  });

  it('rejects an unknown card even when the offer names it', () => {
    expect(pickFromOffer(CARDS, {}, ['mystery_card'], 'mystery_card')).toEqual({
      ok: false,
      reason: 'unknown',
    });
  });

  it('rejects a card already at its maximum stacks', () => {
    expect(
      pickFromOffer(
        CARDS,
        { through_and_through: 2 },
        ['through_and_through', 'quick_step'],
        'through_and_through',
      ),
    ).toEqual({ ok: false, reason: 'maxed' });
  });

  it('returns a neutral tag without treating it as a synergy', () => {
    expect(pickFromOffer(CARDS, {}, ['w_scatter'], 'w_scatter')).toEqual({
      ok: true,
      loadout: { w_scatter: 1 },
      tag: 0,
    });
  });
});

describe('autoPickCard', () => {
  it('returns null only for an empty offer', () => {
    expect(autoPickCard(CARDS, {}, [])).toBeNull();
  });

  it('prefers the card whose tag the player already owns', () => {
    const loadout = { slow_warmth: 1 };

    expect(autoPickCard(CARDS, loadout, ['sharpened_embers', 'wider_hearth', 'quick_step'])).toBe(
      'wider_hearth',
    );
  });

  it('then prefers the highest owned stacks, then offer order', () => {
    const loadout = { sharpened_embers: 2, quick_hands: 0 };

    expect(autoPickCard(CARDS, loadout, ['quick_step', 'quick_hands', 'sharpened_embers'])).toBe(
      'sharpened_embers',
    );
    expect(autoPickCard(CARDS, {}, ['night_eyes', 'quick_step'])).toBe('night_eyes');
  });
});

describe('statsFor', () => {
  it('applies damage and max HP from the loadout', () => {
    const stats = statsFor({ sharpened_embers: 1, thicker_cloak: 1 }, CARDS);

    expect(stats.damage).toBeCloseTo(PISTOL.damage * 1.2);
    expect(stats.maxHp).toBe(120);
    expect(stats.moveSpeed).toBe(150);
    expect(stats.weaponId).toBe(DEFAULT_WEAPON_ID);
  });

  it('resolves the active weapon profile alongside passive stacks', () => {
    const scatter = statsFor({ sharpened_embers: 1 }, CARDS, SCATTER.id);
    const needle = statsFor({ through_and_through: 1 }, CARDS, NEEDLE.id);

    expect(scatter.weaponId).toBe(SCATTER.id);
    expect(scatter.weaponWireId).toBe(SCATTER.wireId);
    expect(scatter.damage).toBeCloseTo(SCATTER.damage * 1.2);
    expect(scatter.pellets).toBe(6);
    expect(scatter.range).toBe(SCATTER.range);
    expect(needle.weaponId).toBe(NEEDLE.id);
    expect(needle.damage).toBe(NEEDLE.damage);
    expect(needle.pierce).toBe(NEEDLE.basePierce + 1);
    expect(needle.range).toBe(NEEDLE.range);
  });

  it('keeps passive stacks intact when the weapon changes', () => {
    const picked = pickFromOffer(CARDS, { sharpened_embers: 2 }, ['w_needle'], 'w_needle');
    expect(picked.ok).toBe(true);
    if (!picked.ok) {
      return;
    }

    const stats = statsFor(picked.loadout, CARDS, NEEDLE.id);
    expect(picked.loadout.sharpened_embers).toBe(2);
    expect(stats.damage).toBeCloseTo(NEEDLE.damage * 1.4);
    expect(stats.weaponId).toBe(NEEDLE.id);
  });

  it('turns Night Eyes into the maximum accepted hit damage', () => {
    const world = createWorld(createRng(1));
    const shooter = ensurePlayer(world, 'p1');
    shooter.loadout = { night_eyes: 2 };
    const enemy: EnemyState = {
      id: 1,
      kind: SHADE.kind,
      x: 100,
      y: 300,
      hp: SHADE.hp,
      maxHp: SHADE.hp,
      behavior: SHADE.behavior,
      nextContactAtMs: 0,
      nextAttackAtMs: 0,
      fuseAtMs: 0,
      burn: null,
    };
    world.enemies = [enemy];

    const max =
      statsFor(shooter.loadout, CARDS).damage *
      statsFor(shooter.loadout, CARDS).outsideLightDamageMultiplier;

    expect(acceptHit(world, 'p1', 1, max + 0.5, { x: 100, y: 300 }, 0)).toMatchObject({
      accepted: false,
    });
    expect(acceptHit(world, 'p1', 1, max, { x: 100, y: 300 }, 0)).toMatchObject({
      accepted: true,
    });
  });
});

describe('loadoutCards', () => {
  it('lists only owned cards in stable insertion order', () => {
    expect(loadoutCards({ wider_hearth: 1, sharpened_embers: 2, night_eyes: 0 })).toEqual([
      { cardId: 'wider_hearth', stacks: 1 },
      { cardId: 'sharpened_embers', stacks: 2 },
    ]);
  });
});
