/**
 * Seeded pseudo-random numbers for the simulation.
 *
 * Mulberry32 is a small 32-bit generator: the same seed produces the same
 * sequence on every machine, so a room can be replayed and debugged. Simulation
 * code takes its random source from here instead of `Math.random`
 * (TypeScript style guide §4).
 */

const UINT32_MAX = 0xffffffff;
const UINT32_SPAN = UINT32_MAX + 1;
const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** Creates a Mulberry32 generator over a uint32 seed; returns floats in [0, 1). */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32_SPAN;
  };
}

/** FNV-1a 32-bit hash of a string, used to derive a stable seed from a room code. */
export function seedFromString(value: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}
