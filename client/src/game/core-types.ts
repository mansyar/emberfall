/**
 * Core (simulation/protocol) types for the client game, split out of the
 * former `game-types.ts` hub (RM-26). These shapes carry gameplay state and
 * wire data only: no render visuals, no Pixi objects. Presentation-facing
 * types live in `visuals-types.ts`, which depends on this module — never the
 * reverse — so a render change cannot touch simulation types.
 */
import type { ArenaId, BossAttackMessage, HitMessage, ShotMessage } from '@emberfall/shared';
import type { CueId } from '../audio/cues';
import type { PlayCueOptions } from '../audio/types';
import type { CameraMode } from '../render/camera';
import type { KeyBindings } from '../settings/settings';

import type { PlayerColors } from './player-color';
import type { Projectile } from './projectiles';

export interface LocalState {
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  readonly vx: number;
  readonly vy: number;
}

/** A shot without the player id, which `main` fills from the welcome message. */
export type ShotUpload = Omit<ShotMessage, 'type' | 'playerId'>;
export type HitUpload = Omit<HitMessage, 'type' | 'playerId'>;

export interface GameCallbacks {
  readonly sendShot: (shot: ShotUpload) => void;
  readonly sendHit: (hit: HitUpload) => void;
  /** Phase 4 wires this to the `revive` message; absent leaves the channel local. */
  readonly sendRevive?: (targetId: string) => void;
  /** Phase 4 wires this to the `helpPing` message. */
  readonly sendHelpPing?: () => void;
  /** Edge-triggered dawn-flare channel: one start and one stop per hold. */
  readonly sendStoke?: (phase: 'start' | 'stop', charge: number) => void;
  /** Esc pressed: the app toggles its menu (and solo pause intent). */
  readonly onEscape?: () => void;
  /** The tab/window became hidden: the app auto-pauses a solo run. */
  readonly onHidden?: () => void;
}

/** Narrow audio surface the game needs; `AudioEngine` satisfies it structurally. */
export interface GameAudio {
  playCue(cueId: CueId, options?: PlayCueOptions): void;
  playWeaponFire(weaponId: string, options?: PlayCueOptions): void;
  playPing(pingId: string, options?: PlayCueOptions): void;
}

export interface GameOptions {
  /** Shared with the HUD so a player's color matches in both places. */
  readonly playerColors?: PlayerColors;
  /** `?camera=fixed` restores the shipped static view; the default is follow. */
  readonly cameraMode?: CameraMode;
  /** Optional so headless unit callers can construct a `Game` without audio. */
  readonly audio?: GameAudio;
  /** Shake intensity 0..1 from settings; defaults to full shake. */
  readonly shakeScale?: number;
  /** High-contrast enemy outlines from settings; defaults off. */
  readonly highContrastOutlines?: boolean;
  /** Remappable keyboard bindings from settings; defaults to WASD/arrows etc. */
  readonly keyBindings?: KeyBindings;
  /** The room's locked arena from the welcome; absent means the campsite. */
  readonly arenaId?: ArenaId;
}

export interface PendingBossAttack {
  readonly message: BossAttackMessage;
  readonly localReceivedAtMs: number;
}

/** One confirmed Dawn Bell pulse, queued for the Phase 5 ring/chime renderer. */
export interface BellPulseEvent {
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly healAmount: number;
  readonly localReceivedAtMs: number;
}

export interface LocalShot {
  /** Carries its own damage and pierce, fixed at fire time and never re-read. */
  readonly projectile: Projectile;
}

export interface DebugState {
  night: number;
  phase: number;
  remainingMs: number;
  lightRadiusPx: number;
  ammoRounds: number;
  ammoMagazineSize: number;
  insideLight: boolean;
  particles: number;
  bleedoutMs: number;
  spectating: boolean;
  reviveTargetId: string | null;
  reviveProgressMs: number;
  reviveDurationMs: number;
  downed: boolean;
  flareCharge: number;
  stoking: boolean;
  /** Temporary overshield and Shared Warmth aura, for visual E2E checks. */
  shield?: number;
  aura?: boolean;
  camera: {
    mode: CameraMode;
    zoom: number;
    x: number;
    y: number;
  };
}

export interface DebugPlayer {
  id: string;
  name: string;
  x: number;
  y: number;
  downed: boolean;
  self: boolean;
  bleedoutMs: number;
}

export interface DebugEnemy {
  id: number;
  x: number;
  y: number;
  hp: number;
  slowed?: boolean;
}
