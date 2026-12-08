/**
 * Text-only reconnect presentation (FR-6, NFR-4).
 *
 * The countdown is display-only: the 60 s window is owned by the server clock,
 * so the client keeps asking and lets the server decide when the seat is gone.
 */

/** Matches the server's away-window duration; used as the display ceiling. */
export const RECONNECT_WINDOW_MS = 60_000;

/** True once the display window has fully elapsed; retrying stops there. */
export function reconnectExpired(remainingMs: number): boolean {
  return !Number.isFinite(remainingMs) || remainingMs <= 0;
}

/** `Reconnecting… (Ns)` — a text countdown, never colour alone. */
export function formatReconnectCountdown(remainingMs: number): string {
  const bounded = Number.isFinite(remainingMs)
    ? Math.max(0, Math.min(RECONNECT_WINDOW_MS, remainingMs))
    : 0;
  return `Reconnecting… (${Math.ceil(bounded / 1000)}s)`;
}
