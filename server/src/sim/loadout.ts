/**
 * Dawn offers, picks, and loadout resolution for the server.
 *
 * Offers are built from the declarative card bundle and validated again on pick,
 * so a client can never fabricate a card or exceed its maximum stacks. All
 * randomness comes from the caller, keeping a seeded run reproducible.
 */
import { DEFAULT_WEAPON_ID, PISTOL, weaponById } from '@emberfall/content';
import {
  computeStats,
  type CardDefinition,
  type Loadout,
  type LoadoutCard,
  type PlayerStats,
} from '@emberfall/shared';

/** How many catch-up picks a late joiner can bank. */
export const CATCH_UP_PICKS_CAP = 3;

/** Player baseline before any card; the wire cap may be higher for stacked HP. */
export const BASE_PLAYER_MAX_HP = 100;

/** Player baseline move speed, in pixels per second. */
export const BASE_PLAYER_MOVE_SPEED = 150;

/** How many cards one dawn offer carries. */
export const OFFER_SIZE = 3;

/** An offer or pick is always one of these three outcomes. */
export type PickResult =
  | { readonly ok: true; readonly loadout: Loadout; readonly tag: number }
  | { readonly ok: false; readonly reason: 'not_offered' | 'maxed' | 'unknown' };

function randomIndex(length: number, random: () => number): number {
  return Math.min(length - 1, Math.max(0, Math.floor(random() * length)));
}

function stacksOf(loadout: Loadout, cardId: string): number {
  return loadout[cardId] ?? 0;
}

/** Tags the player already owns, in card order, without duplicates. */
function ownedTags(cards: readonly CardDefinition[], loadout: Loadout): number[] {
  const tags: number[] = [];
  for (const card of cards) {
    // Tag 0 means "no badge"; owning a neutral card must not bias future offers.
    if (card.tag !== 0 && stacksOf(loadout, card.id) > 0 && !tags.includes(card.tag)) {
      tags.push(card.tag);
    }
  }
  return tags;
}

/**
 * Builds one private offer: three cards the player can still take, never a
 * maxed card, with one card matching an owned tag when one is valid. Fewer than
 * three valid cards fall back to duplicates of valid ones.
 */
export function buildOffer(
  cards: readonly CardDefinition[],
  loadout: Loadout,
  random: () => number,
): readonly string[] {
  // A weapon is a permanent run choice: once one weapon card is recorded, no
  // weapon-replacing card may ever appear in a later offer.
  const weaponPicked = cards.some(
    (card) => card.replacesWeaponId !== undefined && stacksOf(loadout, card.id) > 0,
  );
  const valid = cards.filter(
    (card) =>
      stacksOf(loadout, card.id) < card.maxStacks &&
      !(weaponPicked && card.replacesWeaponId !== undefined),
  );
  if (valid.length === 0) {
    return [];
  }

  const tags = ownedTags(cards, loadout);
  const guaranteedTag = tags.length > 0 ? (tags[randomIndex(tags.length, random)] ?? null) : null;
  const guaranteed =
    guaranteedTag === null ? undefined : valid.find((card) => card.tag === guaranteedTag);

  const choice: string[] = [];
  if (guaranteed !== undefined) {
    choice.push(guaranteed.id);
  }

  if (valid.length >= OFFER_SIZE) {
    const remaining = valid.filter((card) => card.id !== guaranteed?.id);
    while (choice.length < OFFER_SIZE) {
      const pick = remaining[randomIndex(remaining.length, random)];
      if (pick === undefined) {
        break;
      }
      choice.push(pick.id);
      remaining.splice(remaining.indexOf(pick), 1);
    }
    return choice;
  }

  while (choice.length < OFFER_SIZE) {
    const pick = valid[randomIndex(valid.length, random)];
    if (pick === undefined) {
      break;
    }
    choice.push(pick.id);
  }
  return choice;
}

/** A card can only be taken from the offer and only below its maximum stacks. */
export function pickFromOffer(
  cards: readonly CardDefinition[],
  loadout: Loadout,
  offer: readonly string[],
  cardId: string,
): PickResult {
  if (!offer.includes(cardId)) {
    return { ok: false, reason: 'not_offered' };
  }

  const card = cards.find((entry) => entry.id === cardId);
  if (card === undefined) {
    return { ok: false, reason: 'unknown' };
  }

  const stacks = stacksOf(loadout, cardId);
  if (stacks >= card.maxStacks) {
    return { ok: false, reason: 'maxed' };
  }

  return {
    ok: true,
    loadout: { ...loadout, [cardId]: stacks + 1 },
    tag: card.tag,
  };
}

/**
 * The timeout pick: the offered card whose tag the player has most invested in,
 * then the highest card stack, then offer order. Deterministic and non-null
 * whenever the offer is non-empty.
 */
export function autoPickCard(
  cards: readonly CardDefinition[],
  loadout: Loadout,
  offer: readonly string[],
): string | null {
  if (offer.length === 0) {
    return null;
  }

  const cardsById = new Map(cards.map((card) => [card.id, card]));
  const tagStacks = (tag: number | undefined): number => {
    if (tag === undefined || tag === 0) {
      return 0;
    }
    let total = 0;
    for (const card of cards) {
      if (card.tag === tag) {
        total += stacksOf(loadout, card.id);
      }
    }
    return total;
  };

  let best: string | null = null;
  let bestTag = 0;
  let bestStacks = 0;
  for (const cardId of offer) {
    const card = cardsById.get(cardId);
    // Tag 0 is "no badge", not a synergy: never let it win a tie by stack count.
    const tag = card?.tag === 0 || card?.tag === undefined ? -1 : tagStacks(card.tag);
    const stacks = stacksOf(loadout, cardId);
    if (best === null || tag > bestTag || (tag === bestTag && stacks > bestStacks)) {
      best = cardId;
      bestTag = tag;
      bestStacks = stacks;
    }
  }
  return best;
}

/**
 * Resolves a loadout into the server's damage, HP, and speed ceilings. The
 * active weapon is a separate piece of run state from the owned card stacks, so
 * swaps keep every passive card while changing the weapon profile.
 */
export function statsFor(
  loadout: Loadout,
  cards: readonly CardDefinition[],
  weaponId: string = DEFAULT_WEAPON_ID,
): PlayerStats {
  return computeStats(
    {
      maxHp: BASE_PLAYER_MAX_HP,
      moveSpeed: BASE_PLAYER_MOVE_SPEED,
      weapon: weaponById(weaponId) ?? PISTOL,
    },
    loadout,
    cards,
  );
}

/** The owned cards in loadout order, ready for a private loadout message. */
export function loadoutCards(loadout: Loadout): LoadoutCard[] {
  const result: LoadoutCard[] = [];
  for (const [cardId, stacks] of Object.entries(loadout)) {
    if (stacks > 0) {
      result.push({ cardId, stacks });
    }
  }
  return result;
}
