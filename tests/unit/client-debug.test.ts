import { describe, expect, it } from 'vitest';

import { isDebugEnabled } from '../../client/src/debug';

describe('isDebugEnabled', () => {
  it('enables the hook only for the explicit flag', () => {
    expect(isDebugEnabled('?debug=1')).toBe(true);
  });

  it('leaves the hook off for a missing, off, or unrelated flag', () => {
    expect(isDebugEnabled('')).toBe(false);
    expect(isDebugEnabled('?debug=0')).toBe(false);
    expect(isDebugEnabled('?debug')).toBe(false);
    expect(isDebugEnabled('?other=1')).toBe(false);
  });
});
