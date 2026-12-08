import { describe, expect, it } from 'vitest';

import {
  clearReconnectToken,
  readReconnectToken,
  storeReconnectToken,
  type TokenStorage,
  withAuthoritativeRoomCode,
} from '../../client/src/net/reconnect-token';
import { type HudRosterEntry, mergeAwayRoster } from '../../client/src/ui/hud';
import {
  formatReconnectCountdown,
  reconnectExpired,
  RECONNECT_WINDOW_MS,
} from '../../client/src/ui/reconnect';

function fakeStorage(): TokenStorage & { readonly values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

function seat(id: string, name: string, color = '#ffffff'): HudRosterEntry {
  return { id, name, hp: 100, downed: false, tag: 0, embers: 0, color };
}

describe('session-scoped reconnect token', () => {
  it('stores, reads, and clears the token from the supplied storage', () => {
    const storage = fakeStorage();
    expect(readReconnectToken(storage)).toBeNull();

    storeReconnectToken('opaque-token', storage);
    expect(readReconnectToken(storage)).toBe('opaque-token');
    expect([...storage.values.values()]).toEqual(['opaque-token']);

    clearReconnectToken(storage);
    expect(readReconnectToken(storage)).toBeNull();
    expect(storage.values.size).toBe(0);
  });

  it('treats an empty stored value as an absent token', () => {
    const storage = fakeStorage();
    storeReconnectToken('', storage);
    expect(storage.values.size).toBe(0);
    storage.setItem('emberfall.reconnect.v1', '');
    expect(readReconnectToken(storage)).toBeNull();
  });

  it('never throws when storage is blocked', () => {
    const blocked: TokenStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readReconnectToken(blocked)).toBeNull();
    expect(() => storeReconnectToken('token', blocked)).not.toThrow();
    expect(() => clearReconnectToken(blocked)).not.toThrow();
  });
});

describe('formatReconnectCountdown', () => {
  it('rounds up to whole seconds against the 60 s window', () => {
    expect(RECONNECT_WINDOW_MS).toBe(60_000);
    expect(formatReconnectCountdown(60_000)).toBe('Reconnecting… (60s)');
    expect(formatReconnectCountdown(12_400)).toBe('Reconnecting… (13s)');
    expect(formatReconnectCountdown(0)).toBe('Reconnecting… (0s)');
  });

  it('never shows a negative or out-of-window clock', () => {
    expect(formatReconnectCountdown(-500)).toBe('Reconnecting… (0s)');
    expect(formatReconnectCountdown(999_999)).toBe('Reconnecting… (60s)');
    expect(formatReconnectCountdown(Number.NaN)).toBe('Reconnecting… (0s)');
  });
});

describe('mergeAwayRoster', () => {
  const awaySeat = (id: string, name: string): HudRosterEntry => ({
    ...seat(id, name),
    hp: 0,
    away: true,
  });

  it('appends server-listed away seats with the text badge', () => {
    const merged = mergeAwayRoster([seat('a', 'Aria')], [awaySeat('b', 'Bram')]);
    expect(merged).toHaveLength(2);
    expect(merged[1]).toMatchObject({
      id: 'b',
      name: 'Bram',
      color: '#ffffff',
      hp: 0,
      downed: false,
      away: true,
    });
  });

  it('does not duplicate seats that are still in play', () => {
    const merged = mergeAwayRoster([seat('b', 'Bram'), seat('a', 'Aria')], [awaySeat('b', 'Bram')]);
    expect(merged.map((entry) => entry.id)).toEqual(['b', 'a']);
    expect(merged.every((entry) => entry.away !== true)).toBe(true);
  });

  it('drops a seat the tick the server stops listing it (forfeit)', () => {
    const active = [seat('a', 'Aria')];
    expect(mergeAwayRoster(active, [awaySeat('b', 'Bram')]).map((entry) => entry.id)).toEqual([
      'a',
      'b',
    ]);
    // No stale "Bram" marker once the server forfeits the seat.
    expect(mergeAwayRoster(active, [])).toHaveLength(1);
  });
});

describe('withAuthoritativeRoomCode', () => {
  it('replaces the lobby placeholder with the welcome room code', () => {
    expect(withAuthoritativeRoomCode({ displayName: 'Ada', roomCode: '' }, 'ABC123')).toEqual({
      displayName: 'Ada',
      roomCode: 'ABC123',
    });
  });
});

describe('reconnectExpired', () => {
  it('ends retrying only once the window has fully elapsed', () => {
    expect(reconnectExpired(1)).toBe(false);
    expect(reconnectExpired(0)).toBe(true);
    expect(reconnectExpired(-1)).toBe(true);
    expect(reconnectExpired(Number.NaN)).toBe(true);
  });
});
