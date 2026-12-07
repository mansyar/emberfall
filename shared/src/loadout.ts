/**
 * Loadout stat resolution. Cards are content, but `shared` owns the shape and
 * the arithmetic: stacks of one card add up within a stat, and the summed
 * percentages multiply that stat's base once.
 *
 * Content values never live here; callers pass the weapon and card definitions
 * in. The one exception is the pistol fallback below, which keeps callers that
 * resolve no weapon ergonomic without giving `shared` a dependency on content.
 */

/** A player's owned cards: card id to stack count. */
export type Loadout = Readonly<Record<string, number>>;

/** The declarative modifiers a card may carry. All values are finite numbers. */
export interface CardModifiers {
  readonly damagePct?: number;
  readonly fireRatePct?: number;
  readonly maxHpFlat?: number;
  readonly pierceFlat?: number;
  readonly regenInsidePerSecond?: number;
  readonly lightRadiusFlat?: number;
  readonly dashCooldownPct?: number;
  readonly outsideLightDamagePct?: number;
  readonly outsideLightSpeedPct?: number;
}

/** The structural card shape `computeStats` needs; content provides the values. */
export interface CardDefinition {
  readonly id: string;
  readonly tag: number;
  readonly maxStacks: number;
  readonly modifiers: CardModifiers;
  /** Weapon id this card swaps in, when it is a weapon card. */
  readonly replacesWeaponId?: string;
}

/** The structural weapon shape `computeStats` needs; content provides the values. */
export interface WeaponProfile {
  /** Content weapon id, when the caller has one. */
  readonly id?: string;
  /** One-byte wire id, when the caller has one. */
  readonly wireId?: number;
  readonly damage: number;
  readonly fireRatePerSecond: number;
  readonly range: number;
  readonly magazineSize: number;
  readonly reloadMs: number;
  /** Projectile-only fields; cone weapons omit them and resolve to zero. */
  readonly projectileSpeed?: number;
  readonly projectileRadius?: number;
  readonly pellets?: number;
  readonly spreadDeg?: number;
  readonly basePierce?: number;
}

/** The unmodified player baseline for one run. */
export interface StatBase {
  readonly maxHp: number;
  readonly moveSpeed: number;
  /** Active weapon; falls back to the Ember Pistol when omitted. */
  readonly weapon?: WeaponProfile;
}

/** Resolved player stats after the active weapon and every owned card are applied. */
export interface PlayerStats {
  readonly maxHp: number;
  readonly moveSpeed: number;
  readonly weaponId: string;
  readonly weaponWireId: number;
  readonly damage: number;
  readonly fireRatePerSecond: number;
  readonly pierce: number;
  readonly magazineSize: number;
  readonly reloadMs: number;
  readonly pellets: number;
  readonly spreadDeg: number;
  readonly range: number;
  readonly projectileSpeed: number;
  readonly projectileRadius: number;
  readonly regenInsidePerSecond: number;
  readonly lightRadiusFlat: number;
  readonly dashCooldownMs: number;
  readonly outsideLightDamageMultiplier: number;
  readonly outsideLightSpeedMultiplier: number;
}

/** Mirrors `EMBER_PISTOL` so `shared` never imports content. */
export const DEFAULT_WEAPON_PROFILE: WeaponProfile = {
  id: 'ember_pistol',
  wireId: 1,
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
};

/** Dash cooldown before any card, in milliseconds. */
export const BASE_DASH_COOLDOWN_MS = 1400;

/** A card can never push the dash cooldown below this, in milliseconds. */
export const MIN_DASH_COOLDOWN_MS = 300;

function clampDashCooldown(value: number): number {
  return Math.min(BASE_DASH_COOLDOWN_MS, Math.max(MIN_DASH_COOLDOWN_MS, value));
}

/**
 * Resolves a weapon and loadout into final stats. Unknown card ids are ignored,
 * and stacks are clamped to each card's `maxStacks` so a bad client cannot
 * over-stack. Passive modifiers apply to whichever weapon is active; swapping
 * weapons therefore keeps every owned card stack.
 */
export function computeStats(
  base: StatBase,
  loadout: Loadout,
  cards: readonly CardDefinition[],
): PlayerStats {
  const weapon = base.weapon ?? DEFAULT_WEAPON_PROFILE;
  const cardsById = new Map(cards.map((card) => [card.id, card]));

  let damagePct = 0;
  let fireRatePct = 0;
  let maxHpFlat = 0;
  let pierce = 0;
  let regenInsidePerSecond = 0;
  let lightRadiusFlat = 0;
  let dashCooldownPct = 0;
  let outsideLightDamagePct = 0;
  let outsideLightSpeedPct = 0;

  for (const [cardId, stacks] of Object.entries(loadout)) {
    const card = cardsById.get(cardId);
    if (card === undefined || stacks <= 0) {
      continue;
    }

    const applied = Math.min(stacks, card.maxStacks);
    const modifiers = card.modifiers;

    damagePct += (modifiers.damagePct ?? 0) * applied;
    fireRatePct += (modifiers.fireRatePct ?? 0) * applied;
    maxHpFlat += (modifiers.maxHpFlat ?? 0) * applied;
    pierce += (modifiers.pierceFlat ?? 0) * applied;
    regenInsidePerSecond += (modifiers.regenInsidePerSecond ?? 0) * applied;
    lightRadiusFlat += (modifiers.lightRadiusFlat ?? 0) * applied;
    dashCooldownPct += (modifiers.dashCooldownPct ?? 0) * applied;
    outsideLightDamagePct += (modifiers.outsideLightDamagePct ?? 0) * applied;
    outsideLightSpeedPct += (modifiers.outsideLightSpeedPct ?? 0) * applied;
  }

  return {
    maxHp: base.maxHp + maxHpFlat,
    moveSpeed: base.moveSpeed,
    weaponId: weapon.id ?? DEFAULT_WEAPON_PROFILE.id ?? 'ember_pistol',
    weaponWireId: weapon.wireId ?? DEFAULT_WEAPON_PROFILE.wireId ?? 1,
    damage: weapon.damage * (1 + damagePct),
    fireRatePerSecond: weapon.fireRatePerSecond * (1 + fireRatePct),
    pierce: (weapon.basePierce ?? 0) + pierce,
    magazineSize: weapon.magazineSize,
    reloadMs: weapon.reloadMs,
    pellets: weapon.pellets ?? 0,
    spreadDeg: weapon.spreadDeg ?? 0,
    range: weapon.range,
    projectileSpeed: weapon.projectileSpeed ?? 0,
    projectileRadius: weapon.projectileRadius ?? 0,
    regenInsidePerSecond,
    lightRadiusFlat,
    dashCooldownMs: clampDashCooldown(BASE_DASH_COOLDOWN_MS * (1 + dashCooldownPct)),
    outsideLightDamageMultiplier: 1 + outsideLightDamagePct,
    outsideLightSpeedMultiplier: 1 + outsideLightSpeedPct,
  };
}
