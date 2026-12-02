import { describe, expect, it } from 'vitest';

import { enemyBarRatio } from '../../client/src/render/combat.ts';

describe('enemy HP bar ratio (F4)', () => {
  it('renders a 60/120 scaled enemy at 50%', () => {
    expect(enemyBarRatio(60, 120)).toBe(0.5);
  });

  it('hides the bar at full HP, at zero, and for malformed input', () => {
    expect(enemyBarRatio(24, 24)).toBeNull();
    expect(enemyBarRatio(0, 24)).toBeNull();
    expect(enemyBarRatio(-1, 24)).toBeNull();
    expect(enemyBarRatio(12, 0)).toBeNull();
    expect(enemyBarRatio(Number.NaN, 24)).toBeNull();
    expect(enemyBarRatio(12, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('clamps the fill to one for an over-healed enemy', () => {
    expect(enemyBarRatio(30, 20)).toBeNull();
    expect(enemyBarRatio(19, 20)).toBeCloseTo(0.95);
  });
});
