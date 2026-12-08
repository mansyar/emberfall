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
  readonly burnDamagePerSecond?: number;
  readonly burnDurationMs?: number;
  readonly burnSpreadCount?: number;
  /** Deep Pockets: fractional magazine growth per stack. */
  readonly magazinePct?: number;
  /** Split Shot: extra pellets, cone angle, or pulse radius growth per stack. */
  readonly extraProjectiles?: number;
  /** Ember Sight: additive crit chance and crit damage per stack. */
  readonly critChancePct?: number;
  readonly critDamagePct?: number;
  /** Kind Hands: revive speed and a temporary max-HP shield on the revived. */
  readonly reviveSpeedPct?: number;
  readonly reviveShieldPct?: number;
  readonly reviveShieldMs?: number;
  /** Shared Warmth: regeneration aura and self-healing outside the light. */
  readonly auraRegenPerSecond?: number;
  readonly auraRadiusPx?: number;
  readonly selfRegenAnywherePerSecond?: number;
  /** Second Dawn: extra cards in each dawn offer. */
  readonly extraDawnChoices?: number;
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
  /** How the weapon reaches its targets. Defaults to `'projectile'`. */
  readonly kind?: 'projectile' | 'cone' | 'chain' | 'pulse';
  /** Full cone angle in degrees, used only by cone weapons. */
  readonly coneAngleDeg?: number;
  /** Chains before card pierce is added, used only by chain weapons. */
  readonly baseChainCount?: number;
  /** Search radius in pixels for each chain hop. */
  readonly chainRangePx?: number;
  /** Damage per second applied by this weapon's burn. */
  readonly burnDamagePerSecond?: number;
  /** Base burn duration in milliseconds. */
  readonly burnDurationMs?: number;
  /** Projectile-only fields; cone weapons omit them and resolve to zero. */
  readonly projectileSpeed?: number;
  readonly projectileRadius?: number;
  readonly pellets?: number;
  readonly spreadDeg?: number;
  readonly basePierce?: number;
  /** Pulse-only fields; omitted by other kinds and resolved to zero. */
  readonly pulseRadiusPx?: number;
  readonly healAmount?: number;
  readonly slowPct?: number;
  readonly bossSlowPct?: number;
  readonly slowDurationMs?: number;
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
  /** Active weapon delivery: projectile, cone, chain, or pulse. */
  readonly weaponKind: 'projectile' | 'cone' | 'chain' | 'pulse';
  /** Full cone angle in degrees; zero for non-cone weapons. */
  readonly coneAngleDeg: number;
  /** Chain hops including pierce; zero for non-chain weapons. */
  readonly chainJumps: number;
  /** Chain search radius in pixels; zero for non-chain weapons. */
  readonly chainRangePx: number;
  /** Burn damage per second after card and damage bonuses. */
  readonly burnDamagePerSecond: number;
  /** Burn duration in milliseconds; zero when no burn source exists. */
  readonly burnDurationMs: number;
  /** Extra targets a burn spreads to. */
  readonly burnSpreadCount: number;
  readonly regenInsidePerSecond: number;
  readonly lightRadiusFlat: number;
  readonly dashCooldownMs: number;
  readonly outsideLightDamageMultiplier: number;
  readonly outsideLightSpeedMultiplier: number;
  /** Extra dawn card choices granted by Second Dawn. */
  readonly extraDawnChoices: number;
  /** Ember Sight crit chance (clamped to 1) and damage multiplier. */
  readonly critChance: number;
  readonly critMultiplier: number;
  /** Kind Hands revive channel speed and temporary revive overshield. */
  readonly reviveSpeedPct: number;
  readonly reviveShieldPct: number;
  readonly reviveShieldMs: number;
  /** Shared Warmth aura and self regeneration. */
  readonly auraRegenPerSecond: number;
  readonly auraRadiusPx: number;
  readonly selfRegenAnywherePerSecond: number;
  /** Pulse-only fields; zero for every other weapon kind. */
  readonly pulseRadiusPx: number;
  readonly healAmount: number;
  readonly slowPct: number;
  readonly bossSlowPct: number;
  readonly slowDurationMs: number;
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
  let cardBurnDps = 0;
  let cardBurnDurationMs = 0;
  let burnSpreadCount = 0;
  let magazinePct = 0;
  let extraProjectiles = 0;
  let critChancePct = 0;
  let critDamagePct = 0;
  let reviveSpeedPct = 0;
  let reviveShieldPct = 0;
  let reviveShieldMs = 0;
  let auraRegenPerSecond = 0;
  let auraRadiusPx = 0;
  let selfRegenAnywherePerSecond = 0;
  let extraDawnChoices = 0;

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
    cardBurnDps += (modifiers.burnDamagePerSecond ?? 0) * applied;
    burnSpreadCount += (modifiers.burnSpreadCount ?? 0) * applied;
    // Duration is a property of the effect, not its stacks: two Kindling
    // stacks raise DPS but must not double the three-second burn window.
    cardBurnDurationMs = Math.max(cardBurnDurationMs, modifiers.burnDurationMs ?? 0);

    magazinePct += (modifiers.magazinePct ?? 0) * applied;
    extraProjectiles += (modifiers.extraProjectiles ?? 0) * applied;
    critChancePct += (modifiers.critChancePct ?? 0) * applied;
    critDamagePct += (modifiers.critDamagePct ?? 0) * applied;
    reviveSpeedPct += (modifiers.reviveSpeedPct ?? 0) * applied;
    reviveShieldPct += (modifiers.reviveShieldPct ?? 0) * applied;
    // Duration and radius describe the effect, not its stacks.
    reviveShieldMs = Math.max(reviveShieldMs, modifiers.reviveShieldMs ?? 0);
    auraRegenPerSecond += (modifiers.auraRegenPerSecond ?? 0) * applied;
    auraRadiusPx = Math.max(auraRadiusPx, modifiers.auraRadiusPx ?? 0);
    selfRegenAnywherePerSecond += (modifiers.selfRegenAnywherePerSecond ?? 0) * applied;
    extraDawnChoices += (modifiers.extraDawnChoices ?? 0) * applied;
  }

  const weaponKind = weapon.kind ?? 'projectile';
  const weaponBurnDps = weapon.burnDamagePerSecond ?? 0;
  const hasBurn = weaponBurnDps > 0 || cardBurnDps > 0;
  const damageMultiplier = Math.max(0, 1 + damagePct);

  let pellets = weapon.pellets ?? 0;
  let spreadDeg = weapon.spreadDeg ?? 0;
  let coneAngleDeg = weaponKind === 'cone' ? (weapon.coneAngleDeg ?? 0) : 0;
  let pulseRadiusPx = weaponKind === 'pulse' ? (weapon.pulseRadiusPx ?? weapon.range) : 0;

  if (extraProjectiles > 0) {
    if (weaponKind === 'projectile' || weaponKind === 'chain') {
      pellets = (weapon.pellets ?? 1) + extraProjectiles;
      // A single-shot weapon would otherwise keep every new projectile on the
      // same path, so give the split a small spread.
      if ((weapon.spreadDeg ?? 0) === 0) {
        spreadDeg = 8 * extraProjectiles;
      }
    } else if (weaponKind === 'cone') {
      coneAngleDeg = (weapon.coneAngleDeg ?? 0) + 15 * extraProjectiles;
    } else if (weaponKind === 'pulse') {
      pulseRadiusPx = (weapon.pulseRadiusPx ?? weapon.range) * (1 + 0.2 * extraProjectiles);
    }
  }

  return {
    maxHp: Math.max(10, base.maxHp + maxHpFlat),
    moveSpeed: base.moveSpeed,
    weaponId: weapon.id ?? DEFAULT_WEAPON_PROFILE.id ?? 'ember_pistol',
    weaponWireId: weapon.wireId ?? DEFAULT_WEAPON_PROFILE.wireId ?? 1,
    damage: weapon.damage * damageMultiplier,
    fireRatePerSecond: weapon.fireRatePerSecond * (1 + fireRatePct),
    pierce: (weapon.basePierce ?? 0) + pierce,
    // Pulse weapons run on cooldown and never hold magazines.
    magazineSize:
      weaponKind === 'pulse' ? 0 : Math.max(1, Math.round(weapon.magazineSize * (1 + magazinePct))),
    reloadMs: weapon.reloadMs,
    pellets,
    spreadDeg,
    range: weapon.range,
    projectileSpeed: weapon.projectileSpeed ?? 0,
    projectileRadius: weapon.projectileRadius ?? 0,
    weaponKind,
    coneAngleDeg,
    chainJumps: weaponKind === 'chain' ? (weapon.baseChainCount ?? 0) + pierce : 0,
    chainRangePx: weaponKind === 'chain' ? (weapon.chainRangePx ?? 0) : 0,
    burnDamagePerSecond: (weaponBurnDps + cardBurnDps) * damageMultiplier,
    burnDurationMs: hasBurn ? Math.max(weapon.burnDurationMs ?? 0, cardBurnDurationMs) || 3000 : 0,
    burnSpreadCount,
    regenInsidePerSecond,
    lightRadiusFlat,
    dashCooldownMs: clampDashCooldown(BASE_DASH_COOLDOWN_MS * (1 + dashCooldownPct)),
    outsideLightDamageMultiplier: 1 + outsideLightDamagePct,
    outsideLightSpeedMultiplier: 1 + outsideLightSpeedPct,
    extraDawnChoices,
    critChance: Math.min(1, critChancePct),
    critMultiplier: 1 + critDamagePct,
    reviveSpeedPct,
    reviveShieldPct,
    reviveShieldMs,
    auraRegenPerSecond,
    auraRadiusPx,
    selfRegenAnywherePerSecond,
    pulseRadiusPx,
    healAmount: weaponKind === 'pulse' ? (weapon.healAmount ?? 0) : 0,
    slowPct: weaponKind === 'pulse' ? (weapon.slowPct ?? 0) : 0,
    bossSlowPct: weaponKind === 'pulse' ? (weapon.bossSlowPct ?? 0) : 0,
    slowDurationMs: weaponKind === 'pulse' ? (weapon.slowDurationMs ?? 0) : 0,
  };
}
