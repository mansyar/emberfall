/**
 * Revive channel math (FR-3, FR-5). Pure: the game feeds the held key, damage
 * events, and the nearest target in; the server still validates and grants the
 * revive (GDD §16). Progress decays instead of resetting, and completion emits
 * exactly one intent for the caller to send.
 */
import { REVIVE } from '@emberfall/content';

export interface ReviveState {
  readonly targetId: string | null;
  readonly progressMs: number;
  readonly durationMs: number;
  readonly locked: boolean;
}

export const IDLE_REVIVE: ReviveState = Object.freeze({
  targetId: null,
  progressMs: 0,
  durationMs: REVIVE.channelMsByParty.two,
  locked: false,
});

/** Kind Hands and Last Ember add together, matching the server (D38). */
export function reviveSpeedMultiplier(reviveSpeedPct = 0, lastEmber = false): number {
  return 1 + Math.max(0, reviveSpeedPct) + (lastEmber ? REVIVE.lastEmberSpeedPct : 0);
}

/**
 * 2 / 3 / 4+ players channel for 1,500 / 1,250 / 1,000 ms, faster with cards.
 * The preset rate multiplies the whole channel rate (Ember ×1.2), matching the
 * server's `reviveSpeedMultiplier`.
 */
export function channelDurationMs(
  partySize: number,
  reviveSpeedPct = 0,
  lastEmber = false,
  presetReviveRateMultiplier = 1,
): number {
  const base =
    partySize >= 4
      ? REVIVE.channelMsByParty.four
      : partySize === 3
        ? REVIVE.channelMsByParty.three
        : REVIVE.channelMsByParty.two;
  const presetRate = Number.isFinite(presetReviveRateMultiplier)
    ? Math.max(0, presetReviveRateMultiplier)
    : 1;
  return base / (reviveSpeedMultiplier(reviveSpeedPct, lastEmber) * presetRate);
}

/**
 * The nearest downed ally inside the 24 px reach, excluding self. The server's
 * +8 px tolerance absorbs 20 Hz jitter; the extra slack is not client authority.
 */
export function findReviveTarget(
  self: { x: number; y: number },
  players: readonly {
    id: string;
    x: number;
    y: number;
    downed: boolean;
    bleedoutMs: number;
  }[],
  selfId: string,
): { id: string; x: number; y: number } | null {
  let nearest: { id: string; x: number; y: number } | null = null;
  let nearestDistance = REVIVE.rangePx;

  for (const player of players) {
    if (player.id === selfId || !player.downed || player.bleedoutMs <= 0) {
      continue;
    }
    const distance = Math.hypot(player.x - self.x, player.y - self.y);
    if (distance > nearestDistance) {
      continue;
    }
    nearest = { id: player.id, x: player.x, y: player.y };
    nearestDistance = distance;
  }

  return nearest;
}

export interface ReviveTick {
  readonly held: boolean;
  readonly damaged: boolean;
  readonly target: { id: string; x: number; y: number } | null;
  readonly partySize: number;
  readonly lastEmber: boolean;
  /** Kind Hands' additive channel-speed bonus; absent means no bonus. */
  readonly reviveSpeedPct?: number;
  /** Locked preset's revive rate (Ember 1.2); absent means Blaze's 1.0. */
  readonly presetReviveRateMultiplier?: number;
}

/**
 * Advances the channel one frame. A new target starts at zero, holding
 * accumulates in real milliseconds, and every non-accumulating frame decays
 * by 75% of the channel's duration per second. Damage locks the channel until
 * release.
 */
export function stepRevive(
  state: ReviveState,
  tick: ReviveTick,
  dtMs: number,
): { readonly state: ReviveState; readonly targetId: string | null } {
  const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
  const selectedId = tick.target?.id ?? null;

  let current = state;
  if (selectedId !== null && selectedId !== state.targetId) {
    current = {
      targetId: selectedId,
      progressMs: 0,
      durationMs: channelDurationMs(
        tick.partySize,
        tick.reviveSpeedPct ?? 0,
        tick.lastEmber,
        tick.presetReviveRateMultiplier ?? 1,
      ),
      locked: state.locked,
    };
  }

  let locked = tick.damaged || current.locked;
  if (!tick.held) {
    locked = false;
  }

  if (tick.held && !locked && selectedId !== null) {
    // The channel's duration already carries the speed bonuses, matching the
    // server's validation; progress itself stays in real milliseconds.
    const progressMs = current.progressMs + dt;
    if (progressMs >= current.durationMs) {
      return {
        state: {
          targetId: null,
          progressMs: 0,
          durationMs: current.durationMs,
          locked: true,
        },
        targetId: selectedId,
      };
    }
    return { state: { ...current, progressMs, locked: false }, targetId: null };
  }

  const decayPerMs = REVIVE.releaseDecayPerSecond * (current.durationMs / 1000);
  const progressMs = Math.max(0, current.progressMs - dt * decayPerMs);
  return { state: { ...current, progressMs, locked }, targetId: null };
}

/** Counts the local player via `selfDowned`, so snapshot lag cannot undercount. */
export function countDowned(
  players: readonly { id: string; downed: boolean }[],
  selfId: string,
  selfDowned: boolean,
): number {
  let count = selfDowned ? 1 : 0;
  for (const player of players) {
    if (player.id !== selfId && player.downed) {
      count += 1;
    }
  }
  return count;
}

/** Last Ember: survivors deal +25% damage while two or more players are down. */
export function lastEmberDamageMultiplier(active: boolean): number {
  return active ? 1 + REVIVE.lastEmberDamagePct : 1;
}

/** Last Ember: survivors revive 50% faster while two or more players are down. */
export function lastEmberSpeedMultiplier(active: boolean): number {
  return active ? 1 + REVIVE.lastEmberSpeedPct : 1;
}

/**
 * Milliseconds left on a Help marker. Zero means it has expired, so the caller
 * clears it instead of rendering a negative sweep.
 */
export function helpPingRemainingMs(untilMs: number, nowMs: number): number {
  return Math.max(0, untilMs - nowMs);
}

/**
 * A lethal contact that takes the local avatar from alive to downed arms the
 * optimistic bleedout clock. Returns the ms to assign, or null when the
 * transition did not happen (already down, or still alive); without this the
 * wisp would read `{ downed: true, bleedoutMs: 0 }` until the next snapshot.
 */
export function bleedoutOnDown(
  wasDowned: boolean,
  downed: boolean,
  bleedoutMs: number,
): number | null {
  return !wasDowned && downed ? bleedoutMs : null;
}
