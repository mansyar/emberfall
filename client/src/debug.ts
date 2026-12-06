/**
 * Test/dev bridge for the browser. It exposes the live game on
 * `window.__emberfallDebug` while a room is joined with `?debug=1` or `?dev=1`
 * and removes it on disconnect. Nothing here changes authority: shots and hits
 * still go through the server, which validates sequence, range, and damage.
 */
import type { AudioTelemetryState } from './audio';
import type { DevResultFrame } from './dev/frames';
import type { Game } from './game/game';
import type { CameraMode } from './render/camera';

/** True only when the page URL explicitly opts in with `?debug=1`. */
export function isDebugEnabled(search: string): boolean {
  return new URLSearchParams(search).get('debug') === '1';
}

/** True only when the page URL opts into the dev console with `?dev=1`. */
export function isDevConsoleEnabled(search: string): boolean {
  return new URLSearchParams(search).get('dev') === '1';
}

export interface EmberfallDebugPlayer {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly downed: boolean;
  readonly self: boolean;
  readonly bleedoutMs: number;
}

export interface EmberfallDebugEnemy {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
}

export interface EmberfallDebugState {
  readonly night: number;
  readonly phase: number;
  readonly remainingMs: number;
  readonly lightRadiusPx: number;
  readonly ammoRounds: number;
  readonly ammoMagazineSize: number;
  readonly insideLight: boolean;
  readonly bleedoutMs: number;
  readonly spectating: boolean;
  readonly reviveTargetId: string | null;
  readonly reviveProgressMs: number;
  readonly reviveDurationMs: number;
  readonly downed: boolean;
  /** Snapshot flare charge, clamped to 0..100. */
  readonly flareCharge: number;
  /** Whether the local hold-E flare channel is open. */
  readonly stoking: boolean;
  readonly camera: {
    readonly mode: CameraMode;
    readonly zoom: number;
    /** World coordinate of the visible rect's top-left corner. */
    readonly x: number;
    readonly y: number;
  };
}

export interface EmberfallDebug {
  /** Every player in the latest snapshot, remote ones interpolated, plus us. */
  players(): EmberfallDebugPlayer[];
  /** The latest server snapshot's Shades. */
  enemies(): EmberfallDebugEnemy[];
  /** Read-only night, light, and ammo telemetry for the E2E. */
  getDebugState(): EmberfallDebugState;
  /** Read-only audio mixer/music/cue telemetry (FR-8, AC-8). */
  getAudioState(): AudioTelemetryState;
  /** Fires one validated shot from the local muzzle; the caller spaces calls. */
  attackEnemy(enemyId: number): boolean;
  /** Takes the local avatar down without ending a teammate's room. */
  down(): void;
  /** Ignores contact damage for the rest of the run (E2E only). */
  invulnerable(): void;
  /** Restarts the finished run in place; a no-op before join or mid-run. */
  restartRun(): void;
  /** Leaves the room for the lobby; a no-op before join. */
  leaveRoom(): void;
  /**
   * Runs one dev verb through the console (`?dev=1` only). Absent for the E2E's
   * `?debug=1` surface, so that hook keeps its original members.
   */
  dev?(command: string): Promise<DevResultFrame>;
}

declare global {
  interface Window {
    __emberfallDebug?: EmberfallDebug;
  }
}

/** Safe fallback so callers that install the hook without an engine still work. */
export const FALLBACK_AUDIO_STATE: AudioTelemetryState = {
  unlocked: false,
  suspended: true,
  muted: false,
  volumes: { master: 0.8, music: 0.55, sfx: 0.85, ambience: 0.65 },
  activeVoiceCount: 0,
  ducking: false,
  musicState: 'lobby',
  mix: { fireHpRatio: 1, enemyCount: 0, crackle: 0, wind: 0, nightPulse: 0 },
  loadedSampleCount: 0,
  failedSampleIds: [],
  recentCues: [],
};

export function installDebugHook(
  game: Game,
  devRunner?: (command: string) => Promise<DevResultFrame>,
  actions: { readonly restartRun: () => void; readonly leaveRoom: () => void } = {
    restartRun: () => undefined,
    leaveRoom: () => undefined,
  },
  getAudioState: () => AudioTelemetryState = () => FALLBACK_AUDIO_STATE,
): void {
  window.__emberfallDebug = {
    players: () => game.debugPlayers(),
    enemies: () => game.debugEnemies(),
    getDebugState: () => game.getDebugState(),
    getAudioState,
    attackEnemy: (enemyId) => game.debugAttackEnemy(enemyId),
    down: () => game.debugDown(),
    invulnerable: () => game.debugInvulnerableOn(),
    restartRun: () => actions.restartRun(),
    leaveRoom: () => actions.leaveRoom(),
    ...(devRunner === undefined ? {} : { dev: devRunner }),
  };
}

export function removeDebugHook(): void {
  delete window.__emberfallDebug;
}
