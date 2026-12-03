import { describe, expect, it } from 'vitest';

import { DEV_HISTORY_CAP, DevHistory } from '../../client/src/dev/history';

describe('DevHistory', () => {
  it('pushes trimmed commands and skips empty input', () => {
    const history = new DevHistory();
    history.push('  state ');
    history.push('   ');

    expect(history.entries()).toEqual(['state']);
  });

  it('collapses consecutive duplicates but keeps a repeat later', () => {
    const history = new DevHistory();
    history.push('state');
    history.push('state');
    history.push('night');
    history.push('state');

    expect(history.entries()).toEqual(['state', 'night', 'state']);
  });

  it('recalls older entries and restores the in-progress draft', () => {
    const history = new DevHistory();
    history.push('state');
    history.push('night 2');

    expect(history.up('draft')).toBe('night 2');
    expect(history.up('ignored')).toBe('state');
    expect(history.up('ignored')).toBe('state');
    expect(history.down()).toBe('night 2');
    expect(history.down()).toBe('draft');
    expect(history.down()).toBeNull();
  });

  it('returns null when there is nothing to recall', () => {
    const history = new DevHistory();

    expect(history.up('draft')).toBeNull();
    expect(history.down()).toBeNull();
  });

  it('keeps only the newest entries up to the cap', () => {
    const history = new DevHistory();
    for (let index = 0; index < DEV_HISTORY_CAP + 5; index += 1) {
      history.push(`state ${index}`);
    }

    const entries = history.entries();
    expect(entries).toHaveLength(DEV_HISTORY_CAP);
    expect(entries[0]).toBe('state 5');
    expect(entries.at(-1)).toBe(`state ${DEV_HISTORY_CAP + 4}`);
  });
});
