/**
 * Session-scoped reconnect token storage (FR-6, NFR-1, NFR-3).
 *
 * The token lives only in `sessionStorage`: it survives a refresh, dies with the
 * tab, and is never written to `localStorage`, logged, or persisted elsewhere.
 * The client never decides expiry — the server accepts or rejects the token —
 * so these helpers only read, write, and clear the value the server issued.
 */
export interface TokenStorage {
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
  readonly removeItem: (key: string) => void;
}

const TOKEN_KEY = 'emberfall.reconnect.v1';

/** `sessionStorage` is absent in the node-only unit environment. */
function browserStorage(): TokenStorage | null {
  return typeof sessionStorage === 'undefined' ? null : sessionStorage;
}

/** Returns null for an absent or empty token; never throws on blocked storage. */
export function readReconnectToken(storage: TokenStorage | null = browserStorage()): string | null {
  if (storage === null) {
    return null;
  }
  try {
    const value = storage.getItem(TOKEN_KEY);
    return value === null || value === '' ? null : value;
  } catch {
    return null;
  }
}

/** Stores the raw token verbatim; an empty token is never written. */
export function storeReconnectToken(
  token: string,
  storage: TokenStorage | null = browserStorage(),
): void {
  if (storage === null || token === '') {
    return;
  }
  try {
    storage.setItem(TOKEN_KEY, token);
  } catch {
    // Blocked storage (private mode) simply disables reconnect.
  }
}

/**
 * The join request to keep for a later rejoin: the server's room code wins,
 * because a created room's code is only known once the welcome arrives.
 */
export function withAuthoritativeRoomCode(
  request: { readonly displayName: string; readonly roomCode: string },
  roomCode: string,
): { readonly displayName: string; readonly roomCode: string } {
  return { displayName: request.displayName, roomCode };
}

/** Forgets the token on run end, forfeit, or a new-run join. */
export function clearReconnectToken(storage: TokenStorage | null = browserStorage()): void {
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
