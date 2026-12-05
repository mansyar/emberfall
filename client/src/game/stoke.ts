/**
 * Pure hold-E channel for the dawn flare (GDD §16). No DOM, no Pixi: the frame
 * loop feeds conditions in and gets an edge-triggered wire intent back. Revive
 * always owns E when a downed ally is in range, so stoking can never shadow it.
 */
import { STOKE } from '@emberfall/content';
import { NIGHT_PHASE } from '@emberfall/shared';

/** An open channel is armed at `startedAtMs` with the gauge at that moment. */
export interface StokeState {
  readonly charging: boolean;
  readonly startedAtMs: number;
  readonly chargeAtStart: number;
}

/** The frame's gates. `reviveTargetId` is the exact id the revive step used. */
export interface StokeConditions {
  readonly held: boolean;
  readonly reviveTargetId: string | null;
  readonly downed: boolean;
  readonly ended: boolean;
  readonly phase: number;
  readonly atFire: boolean;
  readonly fireAlive: boolean;
  readonly damaged: boolean;
}

export interface StokeStep {
  readonly state: StokeState;
  readonly charging: boolean;
  /** Only set on a start/stop edge; null on every other frame. */
  readonly send: { readonly phase: 'start' | 'stop'; readonly charge: number } | null;
}

/** The shared idle value; safe to reuse because stepStoke never mutates it. */
export const IDLE_STOKE: StokeState = { charging: false, startedAtMs: 0, chargeAtStart: 0 };

function clampCharge(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(STOKE.maxCharge, Math.floor(value)));
}

/**
 * Integer gauge 0..`STOKE.maxCharge`. Truncating (rather than rounding) keeps
 * 500 ms at 16 and 1 s at 33. Idle states report the gauge at their last close.
 */
export function stokeChargeAt(nowMs: number, state: StokeState): number {
  const start = clampCharge(state.chargeAtStart);
  if (!state.charging) {
    return start;
  }
  const elapsedMs = Math.max(0, nowMs - state.startedAtMs);
  return clampCharge(start + (elapsedMs / STOKE.chargeMs) * STOKE.maxCharge);
}

/** Every gate except the key itself: the fire is interactable right now. */
export function isStokeAvailable(conditions: StokeConditions): boolean {
  return (
    !conditions.downed &&
    !conditions.ended &&
    conditions.phase === NIGHT_PHASE.night &&
    conditions.atFire &&
    conditions.fireAlive &&
    conditions.reviveTargetId === null
  );
}

/** The exact gate for opening a channel: availability plus a held key. */
export function canStartStoke(conditions: StokeConditions): boolean {
  return conditions.held && isStokeAvailable(conditions);
}

function mustClose(conditions: StokeConditions): boolean {
  return (
    !conditions.held ||
    conditions.damaged ||
    conditions.downed ||
    conditions.ended ||
    conditions.phase !== NIGHT_PHASE.night ||
    !conditions.atFire ||
    !conditions.fireAlive ||
    conditions.reviveTargetId !== null
  );
}

/**
 * Advances the channel one frame. Returns the previous state object unchanged
 * when nothing happens, so a held key or a duplicate stop never allocates or
 * spams the socket.
 */
export function stepStoke(
  state: StokeState,
  conditions: StokeConditions,
  nowMs: number,
): StokeStep {
  if (!state.charging) {
    if (!canStartStoke(conditions)) {
      return { state, charging: false, send: null };
    }
    const charge = stokeChargeAt(nowMs, state);
    return {
      state: { charging: true, startedAtMs: nowMs, chargeAtStart: charge },
      charging: true,
      send: { phase: 'start', charge },
    };
  }

  const charge = stokeChargeAt(nowMs, state);
  if (!mustClose(conditions)) {
    return { state, charging: true, send: null };
  }
  return {
    state: { charging: false, startedAtMs: nowMs, chargeAtStart: charge },
    charging: false,
    send: { phase: 'stop', charge },
  };
}
