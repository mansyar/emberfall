/**
 * Stable player colors (GDD §17.6, D66). The hash uses the server-assigned id so
 * a player keeps their color for the whole room, independent of join order.
 */
import { PLAYER_COLORS } from './constants';

/** FNV-1a, 32-bit. Deterministic across sessions and browsers. */
export function playerColor(playerId: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < playerId.length; index += 1) {
    hash ^= playerId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  const slot = (hash >>> 0) % PLAYER_COLORS.length;
  return PLAYER_COLORS[slot] ?? PLAYER_COLORS[0];
}
