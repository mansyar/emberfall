/**
 * Shared audio vocabulary. This module stays DOM-free so the settings and cue
 * logic can be unit-tested in Node (AC-1, AC-5, AC-6).
 */

export type AudioBusId = 'master' | 'sfx' | 'ambience' | 'music';
export type CueBusId = Exclude<AudioBusId, 'master'>;
export type CuePriority = 'normal' | 'priority';
export type MusicState = 'lobby' | 'night' | 'dawn' | 'night10' | 'victory' | 'defeat';
export type LifecycleEventType = 'pointerdown' | 'keydown' | 'visibilitychange';

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  muted: boolean;
}

/** Pure inputs the Phase 3 engine feeds into the adaptive mix curves. */
export interface DynamicMixInput {
  fireHpRatio: number;
  enemyCount: number;
  nightNumber: number;
  musicState: MusicState;
}

export interface DynamicMixTargets {
  crackle: number;
  wind: number;
  nightPulse: number;
}

export interface MixerState {
  unlocked: boolean;
  suspended: boolean;
  muted: boolean;
  volumes: Readonly<Record<AudioBusId, number>>;
  activeVoiceCount: number;
  ducking: boolean;
}

export interface PlayCueOptions {
  /** Remote-player cues are attenuated so four players stay legible on voice chat. */
  remote?: boolean;
}

export interface VoiceHandle {
  readonly cueId: string;
  /** Called once when the source finishes, freeing its slot in the voice cap. */
  end(): void;
}

/** Minimal Web Audio surface used by the mixer; a real AudioContext satisfies it. */
export interface AudioNodeLike {
  connect(destination: AudioNodeLike): void;
  disconnect(): void;
}

export interface AudioParamLike {
  value: number;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly destination: AudioNodeLike;
  readonly state: 'suspended' | 'running' | 'closed' | 'interrupted';
  createGain(): GainNodeLike;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close?(): Promise<void> | void;
}

export interface VoiceRenderRequest {
  readonly cueId: string;
  readonly gainNode: GainNodeLike;
  readonly gain: number;
  readonly remote: boolean;
  readonly context: AudioContextLike;
  /** Notified once by the renderer when its last source finishes. */
  readonly onEnded: () => void;
}

/** Phase 2 supplies the sample/procedural source; it must call `end()` on finish. */
export type VoiceRenderer = (request: VoiceRenderRequest) => VoiceHandle | undefined;

export interface LifecycleTarget {
  readonly hidden: boolean;
  addEventListener(type: LifecycleEventType, listener: () => void): void;
  removeEventListener(type: LifecycleEventType, listener: () => void): void;
}
