import { describe, expect, it } from 'vitest';

import { completeDevCommand, DEV_VERBS } from '../../client/src/dev/autocomplete';

describe('completeDevCommand', () => {
  it('completes a first token from the verb table', () => {
    expect(completeDevCommand('sta')).toBe('state');
    expect(completeDevCommand('spawnA')).toBe('spawnAt');
    expect(completeDevCommand('clearC')).toBe('clearCards');
  });

  it('completes card ids after `card`', () => {
    expect(completeDevCommand('card ')).toBe('card sharpened_embers');
    expect(completeDevCommand('card quick_')).toBe('card quick_hands');
  });

  it('completes enemy ids after `spawn` and `spawnAt`', () => {
    expect(completeDevCommand('spawn sh')).toBe('spawn shade');
    expect(completeDevCommand('spawn ')).toBe('spawn shade');
    expect(completeDevCommand('spawnAt c')).toBe('spawnAt cinder');
  });

  it('returns null when nothing matches', () => {
    expect(completeDevCommand('')).toBeNull();
    expect(completeDevCommand('   ')).toBeNull();
    expect(completeDevCommand('zzz')).toBeNull();
    expect(completeDevCommand('card zzz')).toBeNull();
    expect(completeDevCommand('state ')).toBeNull();
  });

  it('suggests only verbs the server documents', () => {
    expect(DEV_VERBS).toContain('invuln');
    expect(DEV_VERBS).toContain('spawnAt');
    expect(new Set(DEV_VERBS).size).toBe(DEV_VERBS.length);
  });
});
