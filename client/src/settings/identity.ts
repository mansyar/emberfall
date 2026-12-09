import type { TokenStorage } from '../net/reconnect-token';

/**
 * The client's persistent D103 identity token. Unlike the session reconnect
 * token, this lives in localStorage so the same player accumulates one run
 * history across visits. Loaded (or minted) once at startup and sent as
 * `identityToken` on every join; the server snapshots it with the display
 * name into its `players` table.
 */
export const IDENTITY_STORAGE_KEY = 'emberfall.identity.v1';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function browserIdentityStorage(): TokenStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Mint a fresh UUID, preferring `crypto.randomUUID` when available. */
export function mintIdentityToken(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject != null && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  if (cryptoObject != null && typeof cryptoObject.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObject.getRandomValues(bytes);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0'));
    return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
  }
  return '';
}

function parseStoredIdentity(raw: string | null): string | null {
  if (raw == null || raw === '') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const token = (parsed as { token?: unknown }).token;
    return typeof token === 'string' && UUID_PATTERN.test(token) ? token : null;
  } catch {
    return null;
  }
}

/**
 * Persist an identity token best-effort. Empty tokens are never written;
 * blocked storage is swallowed — the token still works for this session,
 * its history just will not persist.
 */
export function storeIdentityToken(
  token: string,
  storage: TokenStorage | null = browserIdentityStorage(),
): void {
  if (token === '' || storage == null) {
    return;
  }
  try {
    storage.setItem(IDENTITY_STORAGE_KEY, JSON.stringify({ token }));
  } catch {
    // Blocked storage (private mode, quota) must never break startup.
  }
}

/**
 * Load the stored identity token, healing any missing/corrupt/wrong-shape
 * value by minting a fresh UUID and persisting it best-effort. Never throws.
 */
export function loadOrMintIdentityToken(
  storage: TokenStorage | null = browserIdentityStorage(),
): string {
  if (storage != null) {
    try {
      const stored = parseStoredIdentity(storage.getItem(IDENTITY_STORAGE_KEY));
      if (stored != null) {
        return stored;
      }
    } catch {
      // Fall through and mint; persistence below is best-effort too.
    }
  }
  const minted = mintIdentityToken();
  storeIdentityToken(minted, storage);
  return minted;
}
