/**
 * Seeded derivation. Room codes, nights, and player ids are hashed together into
 * a stable seed so the same room replays the same offers and spawn picks.
 */

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * Derives a 32-bit seed from a base seed and ordered parts. FNV-1a hashes the
 * parts joined with `:` starting from the base seed, then a final avalanche mix
 * spreads the bits so nearby inputs diverge.
 */
export function deriveSeed(seed: number, ...parts: readonly (string | number)[]): number {
  let hash = (seed >>> 0) ^ FNV_OFFSET_BASIS;
  const label = parts.join(':');

  for (let index = 0; index < label.length; index += 1) {
    hash ^= label.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }

  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;

  return hash >>> 0;
}

/** Picks an index in `[0, length)`; an empty collection returns -1. */
export function pickIndex(random: () => number, length: number): number {
  if (!Number.isInteger(length) || length <= 0) {
    return -1;
  }

  const rolled = Math.floor(random() * length);
  return Math.min(length - 1, Math.max(0, rolled));
}

/** Returns a shuffled copy (Fisher-Yates) driven by the given random source. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];

  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = pickIndex(random, index + 1);
    const current = result[index];
    const other = result[swap];

    if (current === undefined || other === undefined) {
      continue;
    }

    result[index] = other;
    result[swap] = current;
  }

  return result;
}
