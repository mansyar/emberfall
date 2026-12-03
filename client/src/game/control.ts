/**
 * The gates for local agency: a player may fire, reload, and dash only while
 * standing, and may move as a wisp until bleedout reaches zero, when they
 * spectate until dawn (GDD §16, FR-1, FR-6). Rendering and input polling keep
 * running so the HUD stays live.
 */
import { REVIVE } from '@emberfall/content';

export interface ControlState {
  readonly downed: boolean;
  readonly ended: boolean;
}

export interface ReviveControlState extends ControlState {
  readonly bleedoutMs: number;
}

export function canPlayerAct(state: ControlState): boolean {
  return !state.downed && !state.ended;
}

/** A downed player with no bleedout left only watches until dawn. */
export function isSpectating(state: { downed: boolean; bleedoutMs: number }): boolean {
  return state.downed && state.bleedoutMs <= 0;
}

/** A wisp still drifts; a spectator is frozen; an ended room freezes everyone. */
export function canPlayerMove(state: ReviveControlState): boolean {
  return !state.ended && !isSpectating(state);
}

/** A wisp moves at 40% speed; everyone else keeps the light-adjusted speed. */
export function moveSpeedFor(basePxPerSec: number, downed: boolean): number {
  return downed ? basePxPerSec * REVIVE.wispSpeedPct : basePxPerSec;
}
