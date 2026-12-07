import type { Card } from './schemas.ts';

/**
 * The ten dawn cards. Tag 0 is neutral, then 1 fire, 2 pierce, 3 support,
 * 4 greed; the server only ever tells other players the tag of a pick, never
 * the card.
 */
export const CARDS_DATA: readonly Card[] = [
  {
    id: 'sharpened_embers',
    name: 'Sharpened Embers',
    description: 'Rounds carry more of the fire. +20% damage per stack.',
    tag: 1,
    maxStacks: 3,
    modifiers: { damagePct: 0.2 },
  },
  {
    id: 'quick_hands',
    name: 'Quick Hands',
    description: 'Faster cycling. +15% fire rate per stack.',
    tag: 1,
    maxStacks: 3,
    modifiers: { fireRatePct: 0.15 },
  },
  {
    id: 'thicker_cloak',
    name: 'Thicker Cloak',
    description: 'More between you and the dark. +20 max HP per stack.',
    tag: 3,
    maxStacks: 3,
    modifiers: { maxHpFlat: 20 },
  },
  {
    id: 'through_and_through',
    name: 'Through and Through',
    description: 'Rounds punch through one more body per stack.',
    tag: 2,
    maxStacks: 2,
    modifiers: { pierceFlat: 1 },
  },
  {
    id: 'slow_warmth',
    name: 'Slow Warmth',
    description: 'The fire mends you. +1 HP/s inside the light per stack.',
    tag: 3,
    maxStacks: 2,
    modifiers: { regenInsidePerSecond: 1 },
  },
  {
    id: 'wider_hearth',
    name: 'Wider Hearth',
    description: 'The fire reaches further. +18 px light and +1 HP/s per stack.',
    tag: 3,
    maxStacks: 2,
    modifiers: { lightRadiusFlat: 18, regenInsidePerSecond: 1 },
  },
  {
    id: 'quick_step',
    name: 'Quick Step',
    description: 'Dash sooner. -30% dash cooldown per stack.',
    tag: 4,
    maxStacks: 2,
    modifiers: { dashCooldownPct: -0.3 },
  },
  {
    id: 'night_eyes',
    name: 'Night Eyes',
    description: 'The dark sharpens you. +10% damage and +5% speed outside the light.',
    tag: 4,
    maxStacks: 2,
    modifiers: { outsideLightDamagePct: 0.1, outsideLightSpeedPct: 0.05 },
  },
  {
    id: 'w_scatter',
    name: 'Scattergun',
    description: 'Six pellets in a close cone. Equips the Scattergun.',
    tag: 0,
    maxStacks: 1,
    replacesWeaponId: 'scatter',
    modifiers: {},
  },
  {
    id: 'w_needle',
    name: 'Needle Bow',
    description: 'A fast bolt that pierces two more bodies. Equips the Needle Bow.',
    tag: 2,
    maxStacks: 1,
    replacesWeaponId: 'needle',
    modifiers: {},
  },
];
