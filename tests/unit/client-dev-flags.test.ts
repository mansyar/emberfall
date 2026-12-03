import { describe, expect, it } from 'vitest';

import { isDebugEnabled, isDevConsoleEnabled } from '../../client/src/debug';

describe('dev console flag', () => {
  it('enables only for ?dev=1', () => {
    expect(isDevConsoleEnabled('?dev=1')).toBe(true);
    expect(isDevConsoleEnabled('?dev=1&debug=1')).toBe(true);
  });

  it('does not follow the debug or other flags', () => {
    expect(isDevConsoleEnabled('')).toBe(false);
    expect(isDevConsoleEnabled('?dev=0')).toBe(false);
    expect(isDevConsoleEnabled('?dev')).toBe(false);
    expect(isDevConsoleEnabled('?debug=1')).toBe(false);
    expect(isDevConsoleEnabled('?other=1')).toBe(false);
  });

  it('leaves ?debug=1 exactly as the E2E needs it', () => {
    expect(isDebugEnabled('?debug=1')).toBe(true);
    expect(isDebugEnabled('?dev=1')).toBe(false);
    expect(isDebugEnabled('?dev=1&debug=1')).toBe(true);
    expect(isDebugEnabled('?debug=true')).toBe(false);
  });
});
