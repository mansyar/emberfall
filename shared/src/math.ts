/**
 * Shared numeric helpers. Pure and framework-free so both packages compute the
 * same bounds and interpolation on every platform.
 */

/**
 * Constrains `value` to `[min, max]`.
 *
 * An inverted range (`min > max`) is a caller error, not a meaningful interval.
 * The shared helper returns `min` in that case rather than letting the answer
 * depend on `Math.min`/`Math.max` argument order; callers needing another rule
 * must guard the range before calling. `NaN` passes through unchanged.
 */
export function clamp(value: number, min: number, max: number): number {
  if (min > max) {
    return min;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/**
 * Linear interpolation from `from` to `to` by `alpha`: 0 returns `from`, 1
 * returns `to`, and values outside that interval extrapolate. A reversed range
 * (`from > to`) simply interpolates the other direction.
 */
export function lerp(from: number, to: number, alpha: number): number {
  return from + (to - from) * alpha;
}
