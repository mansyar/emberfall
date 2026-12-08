import {
  CAMPSITE,
  CARDS,
  CONTENT,
  CHAIN_SPARK,
  DAWN_BELL,
  FLAME_WAND,
  PISTOL,
  SHADE,
  WEAPONS,
} from '@emberfall/content';

export const MIN_SPAWN_FIRE_DISTANCE_PX = 220;

export function weaponWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, weapons: [{ ...PISTOL, ...overrides }] };
}

export function coneWeaponWith(overrides: Record<string, unknown>): unknown {
  const weapons = WEAPONS.map((weapon) =>
    weapon.id === FLAME_WAND.id ? { ...weapon, ...overrides } : weapon,
  );
  return { ...CONTENT, weapons };
}

export function chainWeaponWith(overrides: Record<string, unknown>): unknown {
  const weapons = WEAPONS.map((weapon) =>
    weapon.id === CHAIN_SPARK.id ? { ...weapon, ...overrides } : weapon,
  );
  return { ...CONTENT, weapons };
}

export function pulseWeaponWith(overrides: Record<string, unknown>): unknown {
  const weapons = WEAPONS.map((weapon) =>
    weapon.id === DAWN_BELL.id ? { ...weapon, ...overrides } : weapon,
  );
  return { ...CONTENT, weapons };
}

export function enemyWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, enemies: [{ ...SHADE, ...overrides }] };
}

export function arenaWith(overrides: Record<string, unknown>): unknown {
  return { ...CONTENT, arena: { ...CAMPSITE, ...overrides } };
}

export function nightsWith(nights: readonly unknown[]): unknown {
  return { ...CONTENT, nights };
}

export function bossesWith(bosses: readonly unknown[]): unknown {
  return { ...CONTENT, bosses };
}

export function cardsWith(cards: readonly unknown[]): unknown {
  return { ...CONTENT, cards };
}

export function cardAt(index: number) {
  const card = CARDS[index];
  if (card === undefined) {
    throw new Error(`The shipped bundle has no card at index ${index}.`);
  }
  return card;
}
