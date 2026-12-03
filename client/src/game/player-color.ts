/**
 * Stable player colors (GDD §17.6, D66). Seats are assigned in roster order so a
 * full room always shows four distinct colors; the hash is only a fallback for a
 * player that is not in the roster yet.
 */
import { PLAYER_COLORS } from './constants';

/** Returns the palette entry for a roster seat, wrapping if a seat is unknown. */
export function playerColorForSlot(slot: number): string {
  if (!Number.isInteger(slot) || slot < 0) {
    return PLAYER_COLORS[0];
  }
  return PLAYER_COLORS[slot % PLAYER_COLORS.length] ?? PLAYER_COLORS[0];
}

/** FNV-1a, 32-bit. Deterministic across sessions and browsers. */
export function playerColor(playerId: string, slot?: number): string {
  if (slot !== undefined) {
    return playerColorForSlot(slot);
  }

  let hash = 0x811c9dc5;
  for (let index = 0; index < playerId.length; index += 1) {
    hash ^= playerId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return playerColorForSlot(hash >>> 0);
}
