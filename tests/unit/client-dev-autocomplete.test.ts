import { CARDS, WEAPONS } from '@emberfall/content';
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

  it('completes boss verbs and their exact argument sets', () => {
    expect(completeDevCommand('boss ')).toBe('boss warden');
    expect(completeDevCommand('boss wa')).toBe('boss warden');
    expect(completeDevCommand('boss p')).toBe('boss phase');
    expect(completeDevCommand('boss phase ')).toBe('boss phase 1');
    expect(completeDevCommand('boss phase 2')).toBe('boss phase 2');
    expect(completeDevCommand('boss a')).toBe('boss attack');
    expect(completeDevCommand('boss attack ')).toBe('boss attack bash');
    expect(completeDevCommand('boss attack s')).toBe('boss attack slam');
    expect(completeDevCommand('boss we')).toBe('boss weakpoint');
    expect(completeDevCommand('boss weakpoint ')).toBe('boss weakpoint on');
    expect(completeDevCommand('boss weakpoint of')).toBe('boss weakpoint off');
  });

  it('does not complete unsupported boss arguments', () => {
    expect(completeDevCommand('boss gaunt')).toBeNull();
    expect(completeDevCommand('boss hp ')).toBeNull();
    expect(completeDevCommand('boss phase 3')).toBeNull();
    expect(completeDevCommand('boss attack z')).toBeNull();
    expect(completeDevCommand('boss weakpoint maybe')).toBeNull();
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
    expect(DEV_VERBS).toContain('weapon');
    expect(new Set(DEV_VERBS).size).toBe(DEV_VERBS.length);
  });

  it('completes weapon ids after `weapon`', () => {
    expect(completeDevCommand('wea')).toBe('weapon');
    expect(completeDevCommand('weapon ')).toBe('weapon ember_pistol');
    expect(completeDevCommand('weapon n')).toBe('weapon needle');
    expect(completeDevCommand('weapon sc')).toBe('weapon scatter');
    expect(completeDevCommand('weapon zzz')).toBeNull();
  });

  // NFR-1 / AC-10: the completion list is read from content, not hardcoded.
  it('completes the flame wand and chain spark weapon ids after `weapon`', () => {
    expect(completeDevCommand('weapon f')).toBe('weapon flamewand');
    expect(completeDevCommand('weapon flame')).toBe('weapon flamewand');
    expect(completeDevCommand('weapon sp')).toBe('weapon spark');
    for (const id of ['flamewand', 'spark']) {
      expect(WEAPONS.map((weapon) => weapon.id)).toContain(id);
    }
  });

  it('completes the new burn and weapon card ids after `card`', () => {
    expect(completeDevCommand('card kind')).toBe('card kindling');
    expect(completeDevCommand('card wild')).toBe('card wildfire');
    expect(completeDevCommand('card w_fl')).toBe('card w_flame');
    expect(completeDevCommand('card w_sp')).toBe('card w_spark');
    for (const id of ['kindling', 'wildfire', 'w_flame', 'w_spark']) {
      expect(CARDS.map((card) => card.id)).toContain(id);
    }
  });
});
