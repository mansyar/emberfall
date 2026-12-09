import { describe, expect, it } from 'vitest';

import {
  buildRosterSignature,
  detectHostChange,
  mergeAwayRoster,
  type HudRosterEntry,
} from '../../client/src/ui/hud';

function seat(id: string, name: string, isHost?: boolean): HudRosterEntry {
  return { id, name, hp: 100, downed: false, tag: 0, embers: 0, color: '#ffffff', isHost };
}

describe('host badge roster signature', () => {
  it('changes when the host flag appears or disappears', () => {
    const withoutHost = [seat('a', 'Aria'), seat('b', 'Bram')];
    const withHost = [seat('a', 'Aria', true), seat('b', 'Bram', false)];
    expect(buildRosterSignature(withHost)).not.toBe(buildRosterSignature(withoutHost));
    // And it is stable while the host flag is unchanged (the dedupe path).
    expect(buildRosterSignature(withHost)).toBe(buildRosterSignature(withHost));
    expect(buildRosterSignature(withoutHost)).toBe(
      buildRosterSignature(withHost.map((e) => ({ ...e, isHost: false }))),
    );
  });

  it('distinguishes an away host from an away non-host in the signature', () => {
    const hostAway = { ...seat('a', 'Aria', true), hp: 0, away: true };
    const plainAway = { ...seat('a', 'Aria', false), hp: 0, away: true };
    expect(buildRosterSignature([hostAway])).not.toBe(buildRosterSignature([plainAway]));
    expect(buildRosterSignature([hostAway])).toBe(buildRosterSignature([hostAway]));
  });

  it('keeps the host flag on the active entry through the away merge, never on away seats', () => {
    const merged = mergeAwayRoster(
      [seat('a', 'Aria', true)],
      [{ ...seat('b', 'Bram'), hp: 0, away: true }],
    );
    expect(merged.find((entry) => entry.id === 'a')?.isHost).toBe(true);
    expect(merged.find((entry) => entry.id === 'b')?.isHost).not.toBe(true);
    expect(merged.filter((entry) => entry.isHost === true)).toHaveLength(1);
  });
});

describe('detectHostChange', () => {
  const aria = { id: 'a', name: 'Aria' };
  const bram = { id: 'b', name: 'Bram' };

  it('records the first host seen without toasting (late joiner / creator)', () => {
    expect(detectHostChange(null, [{ ...aria, isHost: true }, bram])).toEqual({
      hostId: 'a',
      toast: null,
    });
  });

  it('toasts exactly once naming the new host on an A -> B change', () => {
    const changed = detectHostChange('a', [aria, { ...bram, isHost: true }]);
    expect(changed).toEqual({ hostId: 'b', toast: 'Bram is now the host' });
    // The next snapshot with the same host stays silent.
    expect(detectHostChange(changed.hostId, [aria, { ...bram, isHost: true }]).toast).toBeNull();
  });

  it('stays silent while the host is absent and when the same host returns', () => {
    const absent = detectHostChange('a', [bram]);
    expect(absent).toEqual({ hostId: 'a', toast: null });
    expect(detectHostChange(absent.hostId, [{ ...aria, isHost: true }, bram]).toast).toBeNull();
  });

  it('toasts when the local player is promoted to host', () => {
    // Local player is Bram ('b'); promotion names them like any other change.
    expect(detectHostChange('a', [aria, { ...bram, isHost: true }]).toast).toBe(
      'Bram is now the host',
    );
  });

  it('keeps the tracker at null while no host is present', () => {
    expect(detectHostChange(null, [aria, bram])).toEqual({ hostId: null, toast: null });
  });

  it('toasts when promotion lands on an away seat-holder, naming the away holder', () => {
    expect(detectHostChange('a', [aria], [{ ...bram, isHost: true }])).toEqual({
      hostId: 'b',
      toast: 'Bram is now the host',
    });
  });

  it('stays silent while the flagged away host is the same host', () => {
    expect(detectHostChange('b', [aria], [{ ...bram, isHost: true }])).toEqual({
      hostId: 'b',
      toast: null,
    });
  });

  it('stays silent when the away host returns to active play', () => {
    const away = detectHostChange('b', [aria], [{ ...bram, isHost: true }]);
    expect(detectHostChange(away.hostId, [aria, { ...bram, isHost: true }], []).toast).toBeNull();
  });

  it('never toasts or clears the tracker when no entry anywhere is flagged host', () => {
    expect(detectHostChange('a', [bram], [{ ...aria, isHost: false }])).toEqual({
      hostId: 'a',
      toast: null,
    });
  });
});
