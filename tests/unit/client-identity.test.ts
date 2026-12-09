import { describe, expect, it } from 'vitest';

import type { TokenStorage } from '../../client/src/net/reconnect-token';
import {
  IDENTITY_STORAGE_KEY,
  loadOrMintIdentityToken,
  storeIdentityToken,
} from '../../client/src/settings/identity';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class FakeStorage implements TokenStorage {
  readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

class ThrowingStorage implements TokenStorage {
  getItem(): string | null {
    throw new Error('blocked');
  }

  setItem(): void {
    throw new Error('blocked');
  }

  removeItem(): void {
    throw new Error('blocked');
  }
}

describe('client identity (D103)', () => {
  it('mints a UUID, persists it under the versioned key, and reuses it verbatim', () => {
    const storage = new FakeStorage();

    const first = loadOrMintIdentityToken(storage);
    expect(first).toMatch(UUID_PATTERN);
    expect(storage.map.get(IDENTITY_STORAGE_KEY)).toBe(JSON.stringify({ token: first }));

    const second = loadOrMintIdentityToken(storage);
    expect(second).toBe(first);
  });

  it('heals corrupt or wrong-shape stored values to a fresh persisted UUID', () => {
    const corruptValues = [
      'not json',
      '{"token":42}',
      '{"other":"x"}',
      '[]',
      '"plain"',
      '{"token":""}',
      '{"token":"not-a-uuid"}',
    ];
    for (const raw of corruptValues) {
      const storage = new FakeStorage();
      storage.setItem(IDENTITY_STORAGE_KEY, raw);

      const token = loadOrMintIdentityToken(storage);
      expect(token).toMatch(UUID_PATTERN);
      expect(token).not.toBe(raw);
      expect(loadOrMintIdentityToken(storage)).toBe(token);
    }
  });

  it('never throws on blocked storage and still returns a token', () => {
    const token = loadOrMintIdentityToken(new ThrowingStorage());
    expect(token).toMatch(UUID_PATTERN);
  });

  it('returns a fresh token with no storage at all', () => {
    expect(loadOrMintIdentityToken(null)).toMatch(UUID_PATTERN);
  });

  it('uses the guarded browser default without throwing in a node environment', () => {
    expect(loadOrMintIdentityToken()).toMatch(UUID_PATTERN);
  });

  it('mints different tokens for different storages', () => {
    const a = loadOrMintIdentityToken(new FakeStorage());
    const b = loadOrMintIdentityToken(new FakeStorage());
    expect(a).not.toBe(b);
  });

  it('round-trips through storeIdentityToken and never writes an empty token', () => {
    const storage = new FakeStorage();
    const token = '123e4567-e89b-42d3-a456-426614174000';

    storeIdentityToken(token, storage);
    expect(loadOrMintIdentityToken(storage)).toBe(token);

    storeIdentityToken('', storage);
    expect(loadOrMintIdentityToken(storage)).toBe(token);
  });
});
