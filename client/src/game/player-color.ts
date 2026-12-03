/**
 * Stable player colors (GDD §17.6, D66). Seats are assigned in roster order so a
 * full room always shows four distinct colors; the hash is only a fallback for a
 * player that is not in the roster yet.
 */
import { PLAYER_COLORS } from './constants';

/** FNV-1a, 32-bit. Deterministic across sessions and browsers. */
function playerColorHash(playerId: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < playerId.length; index += 1) {
    hash ^= playerId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Returns the palette entry for a roster seat, wrapping if a seat is unknown. */
export function playerColorForSlot(slot: number): string {
  if (!Number.isInteger(slot) || slot < 0) {
    return PLAYER_COLORS[0];
  }
  return PLAYER_COLORS[slot % PLAYER_COLORS.length] ?? PLAYER_COLORS[0];
}

/** Deterministic fallback color for a player with no roster seat yet. */
export function playerColor(playerId: string, slot?: number): string {
  if (slot !== undefined) {
    return playerColorForSlot(slot);
  }
  return playerColorForSlot(playerColorHash(playerId));
}

export interface PlayerColors {
  /**
   * Color for a player. The first call fixes the assignment for that id; later
   * seat changes return the same color. New ids take their seat color when it
   * is free, otherwise the next free palette entry.
   */
  colorFor(playerId: string, seat?: number): string;
  /** The color already assigned to an id, or `undefined` before its first call. */
  get(playerId: string): string | undefined;
  /** Forget a departed player so the palette entry can be reused. */
  remove(playerId: string): void;
}

/**
 * One registry shared by the HUD and the playfield so a player keeps the same
 * color in both, even as seats shift when the roster changes (AC-8).
 */
export function createPlayerColors(): PlayerColors {
  const assigned = new Map<string, string>();
  const taken = new Set<string>();

  const reclaim = (playerId: string): void => {
    const color = assigned.get(playerId);
    if (color !== undefined) {
      assigned.delete(playerId);
      if (![...assigned.values()].includes(color)) {
        taken.delete(color);
      }
    }
  };

  return {
    colorFor(playerId: string, seat?: number): string {
      const existing = assigned.get(playerId);
      if (existing !== undefined) {
        return existing;
      }
      const preferred = seat !== undefined ? seat : playerColorHash(playerId);
      let color = playerColorForSlot(preferred);
      if (taken.has(color)) {
        for (let offset = 1; offset < PLAYER_COLORS.length; offset += 1) {
          const candidate = playerColorForSlot(preferred + offset);
          if (!taken.has(candidate)) {
            color = candidate;
            break;
          }
        }
      }
      assigned.set(playerId, color);
      taken.add(color);
      return color;
    },
    get(playerId: string): string | undefined {
      return assigned.get(playerId);
    },
    remove(playerId: string): void {
      reclaim(playerId);
    },
  };
}
