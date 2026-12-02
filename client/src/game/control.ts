/**
 * The single gate for local agency: a player may move, fire, and dash only
 * while standing and while the room is still running (GDD §16). Rendering and
 * input polling keep running so the HUD stays live.
 */
export interface ControlState {
  readonly downed: boolean;
  readonly ended: boolean;
}

export function canPlayerAct(state: ControlState): boolean {
  return !state.downed && !state.ended;
}
