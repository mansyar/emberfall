/**
 * Four-bus Web Audio mixer with autoplay unlock, tab lifecycle, and a bounded
 * co-op SFX voice scheduler. Every path degrades to a safe no-op when there is
 * no AudioContext (headless CI) — FR-1, FR-2, FR-6, NFR-1, NFR-3.
 */
import { getCue, type CueDefinition, type CueId, type DuckSettings } from './cues';
import {
  browserAudioStorage,
  clampVolume,
  loadAudioSettings,
  saveAudioSettings,
  type AudioStorage,
} from './settings';
import type {
  AudioBusId,
  AudioContextLike,
  AudioSettings,
  CueBusId,
  CuePriority,
  GainNodeLike,
  LifecycleEventType,
  LifecycleTarget,
  MixerState,
  PlayCueOptions,
  VoiceHandle,
  VoiceRenderer,
} from './types';

export const REMOTE_PLAYER_GAIN = 0.45;
export const MAX_NORMAL_SFX_VOICES = 16;

const RAMP_SECONDS = 0.02;
const BUS_IDS: readonly AudioBusId[] = ['master', 'sfx', 'ambience', 'music'];
type DuckBusId = 'music' | 'ambience';
const DUCK_BUSES: readonly DuckBusId[] = ['music', 'ambience'];

export interface MixerOptions {
  storage?: AudioStorage | null;
  createContext?: () => AudioContextLike | undefined;
  now?: () => number;
  renderVoice?: VoiceRenderer;
  /** Tests drive recovery with `tick()` instead of a real timer when false. */
  autoRestoreDuck?: boolean;
  /** Notified once the context and buses exist so continuous beds can attach. */
  onContextReady?: (context: AudioContextLike) => void;
}

function defaultCreateContext(): AudioContextLike | undefined {
  const ContextConstructor = globalThis.AudioContext;
  if (typeof ContextConstructor !== 'function') {
    return undefined;
  }
  try {
    return new ContextConstructor({ latencyHint: 'playback' });
  } catch {
    try {
      return new ContextConstructor();
    } catch {
      // Autoplay policy or a stubbed browser: stay locked and silent.
      return undefined;
    }
  }
}

function defaultLifecycleTarget(): LifecycleTarget | undefined {
  const view = globalThis.window;
  const page = globalThis.document;
  if (!view || !page) {
    return undefined;
  }
  return {
    get hidden() {
      return page.hidden === true;
    },
    addEventListener(type: LifecycleEventType, listener: () => void): void {
      if (type === 'visibilitychange') {
        page.addEventListener('visibilitychange', listener);
      } else if (type === 'pointerdown') {
        view.addEventListener('pointerdown', listener);
      } else {
        view.addEventListener('keydown', listener);
      }
    },
    removeEventListener(type: LifecycleEventType, listener: () => void): void {
      if (type === 'visibilitychange') {
        page.removeEventListener('visibilitychange', listener);
      } else if (type === 'pointerdown') {
        view.removeEventListener('pointerdown', listener);
      } else {
        view.removeEventListener('keydown', listener);
      }
    },
  };
}

export class AudioMixer {
  private readonly storage: AudioStorage | undefined;
  private readonly createContext: () => AudioContextLike | undefined;
  private readonly now: () => number;
  private readonly renderVoice: VoiceRenderer | undefined;
  private readonly autoRestoreDuck: boolean;
  private readonly onContextReady: ((context: AudioContextLike) => void) | undefined;
  private readonly buses = new Map<AudioBusId, GainNodeLike>();
  private readonly duckGains = new Map<DuckBusId, GainNodeLike>();
  private readonly lastCueAtMs = new Map<CueId, number>();
  private readonly voices = new Map<VoiceHandle, CuePriority>();

  private settings: AudioSettings;
  private context: AudioContextLike | undefined;
  private unlocked = false;
  private suspended = true;
  private hidden = false;
  private duckUntilMs = 0;
  private duckTimer: ReturnType<typeof setTimeout> | undefined;
  private lifecycleDispose: (() => void) | undefined;
  private disposed = false;

  constructor(options: MixerOptions = {}) {
    this.storage =
      options.storage === undefined ? browserAudioStorage() : (options.storage ?? undefined);
    this.createContext = options.createContext ?? defaultCreateContext;
    this.now = options.now ?? (() => Date.now());
    this.renderVoice = options.renderVoice;
    this.autoRestoreDuck = options.autoRestoreDuck !== false;
    this.onContextReady = options.onContextReady;
    this.settings = loadAudioSettings(this.storage);
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  /** Read-only accessors for Phase 3's continuous ambience and music beds. */
  getContext(): AudioContextLike | undefined {
    return this.context;
  }

  getBusNode(bus: CueBusId): GainNodeLike | undefined {
    return this.buses.get(bus);
  }

  setVolume(bus: AudioBusId, volume: number): void {
    if (this.disposed) {
      return;
    }
    const value = clampVolume(volume, this.settings[bus]);
    if (value === this.settings[bus]) {
      return;
    }
    this.settings = { ...this.settings, [bus]: value };
    this.persist();
    this.applyGains(false);
  }

  setMuted(muted: boolean): void {
    if (this.disposed || this.settings.muted === muted) {
      return;
    }
    this.settings = { ...this.settings, muted };
    this.persist();
    this.applyGains(false);
    if (!muted && this.unlocked && !this.hidden) {
      void this.resumeContext();
    }
  }

  /** Called by the first gesture or directly by the M shortcut. */
  unlock(): void {
    if (this.disposed) {
      return;
    }
    if (this.unlocked) {
      // Autoplay can reject the first gesture. A later gesture retries the
      // resume without recreating the context or its buses.
      if (this.context?.state === 'suspended' && !this.hidden && !this.settings.muted) {
        void this.resumeContext();
      }
      return;
    }
    this.unlocked = true;
    const context = this.ensureContext();
    if (!context) {
      this.suspended = true;
      return;
    }
    if (context.state === 'suspended' && !this.hidden) {
      void this.resumeContext();
    }
    this.syncSuspended();
  }

  setHidden(hidden: boolean): void {
    if (this.disposed) {
      return;
    }
    this.hidden = hidden;
    if (!this.context) {
      this.suspended = true;
      return;
    }
    if (hidden) {
      try {
        void this.context.suspend().then(
          () => this.syncSuspended(),
          () => this.syncSuspended(),
        );
      } catch {
        this.syncSuspended();
      }
      this.suspended = true;
      return;
    }
    if (this.unlocked && !this.settings.muted) {
      void this.resumeContext();
    }
  }

  /** Attaches gesture unlock and visibility handlers; the returned fn tears them down. */
  bindLifecycle(target?: LifecycleTarget): () => void {
    if (this.disposed) {
      return () => {};
    }
    this.lifecycleDispose?.();
    const bound = target ?? defaultLifecycleTarget();
    if (!bound) {
      return () => {};
    }

    const onGesture = (): void => this.unlock();
    const onVisibility = (): void => this.setHidden(bound.hidden);
    bound.addEventListener('pointerdown', onGesture);
    bound.addEventListener('keydown', onGesture);
    bound.addEventListener('visibilitychange', onVisibility);

    const dispose = (): void => {
      bound.removeEventListener('pointerdown', onGesture);
      bound.removeEventListener('keydown', onGesture);
      bound.removeEventListener('visibilitychange', onVisibility);
      if (this.lifecycleDispose === dispose) {
        this.lifecycleDispose = undefined;
      }
    };
    this.lifecycleDispose = dispose;
    return dispose;
  }

  /**
   * Schedules one SFX voice. Returns undefined when throttled or at the cap;
   * callers must call `end()` on a returned handle when its source finishes.
   */
  playCue(cueId: CueId, options: PlayCueOptions = {}): VoiceHandle | undefined {
    if (this.disposed) {
      return undefined;
    }
    const nowMs = this.now();
    this.tick(nowMs);
    const cue: CueDefinition = getCue(cueId);
    const lastAtMs = this.lastCueAtMs.get(cueId);
    if (lastAtMs !== undefined && nowMs - lastAtMs < cue.cooldownMs) {
      return undefined;
    }
    if (cue.priority === 'normal' && this.countVoices('normal') >= MAX_NORMAL_SFX_VOICES) {
      return undefined;
    }

    this.lastCueAtMs.set(cueId, nowMs);
    const gain = cue.baseGain * (options.remote === true ? REMOTE_PLAYER_GAIN : 1);
    const voiceGain = this.makeVoiceGain(cue.bus, gain);
    let rendered: VoiceHandle | undefined;
    let ended = false;
    const handle: VoiceHandle = {
      cueId,
      end: () => {
        // Strictly idempotent: a source's onended and a manual stop may race.
        if (ended) return;
        ended = true;
        this.voices.delete(handle);
        voiceGain?.disconnect();
        rendered?.end();
      },
    };

    const context = this.context;
    if (context && voiceGain) {
      rendered = this.renderVoice?.({
        cueId,
        gainNode: voiceGain,
        gain,
        remote: options.remote === true,
        context,
        onEnded: () => handle.end(),
      });
    }
    // A renderer can only signal completion when it returns a live handle and
    // has not already ended synchronously. Headless tests with no renderer
    // still track handles so they can exercise manual end().
    if (!ended && (this.renderVoice === undefined || rendered !== undefined)) {
      this.voices.set(handle, cue.priority);
    } else if (!ended) {
      voiceGain?.disconnect();
    }

    if (cue.duck) {
      this.beginDuck(cue.duck);
    }
    return handle;
  }

  /** Expires a pending duck; the Phase 3/4 update loop may call this per frame. */
  tick(nowMs: number): void {
    if (this.duckUntilMs > 0 && nowMs >= this.duckUntilMs) {
      this.restoreDuck();
    }
  }

  getMixerState(): MixerState {
    const nowMs = this.now();
    this.tick(nowMs);
    return {
      unlocked: this.unlocked,
      suspended: this.suspended,
      muted: this.settings.muted,
      volumes: {
        master: this.settings.master,
        sfx: this.settings.sfx,
        ambience: this.settings.ambience,
        music: this.settings.music,
      },
      activeVoiceCount: this.voices.size,
      ducking: this.duckUntilMs > nowMs,
    };
  }

  /** Frees every live voice slot, e.g. on a room leave or run restart. */
  stopActiveVoices(): void {
    for (const handle of Array.from(this.voices.keys())) {
      handle.end();
    }
    this.voices.clear();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.lifecycleDispose?.();
    this.lifecycleDispose = undefined;
    if (this.duckTimer !== undefined) {
      clearTimeout(this.duckTimer);
      this.duckTimer = undefined;
    }
    this.stopActiveVoices();
    const context = this.context;
    this.buses.clear();
    this.duckGains.clear();
    this.context = undefined;
    this.suspended = true;
    if (context && context.state !== 'closed') {
      try {
        void Promise.resolve(context.close?.()).catch(() => {});
      } catch {
        // Closing an already-tearing-down context must stay silent (NFR-3).
      }
    }
  }

  private persist(): void {
    saveAudioSettings(this.settings, this.storage);
  }

  private effectiveGain(bus: AudioBusId): number {
    return this.settings.muted ? 0 : this.settings[bus];
  }

  private applyGains(initial: boolean): void {
    const context = this.context;
    if (!context) {
      return;
    }
    for (const bus of BUS_IDS) {
      const node = this.buses.get(bus);
      if (!node) {
        continue;
      }
      const value = this.effectiveGain(bus);
      if (initial) {
        node.gain.value = value;
      } else {
        node.gain.setTargetAtTime(value, context.currentTime, RAMP_SECONDS);
      }
    }
  }

  private ensureContext(): AudioContextLike | undefined {
    if (this.context) {
      return this.context;
    }
    if (!this.unlocked || this.disposed) {
      return undefined;
    }

    let context: AudioContextLike | undefined;
    try {
      context = this.createContext();
    } catch {
      return undefined;
    }
    if (!context) {
      return undefined;
    }

    try {
      const master = context.createGain();
      master.connect(context.destination);
      master.gain.value = this.effectiveGain('master');
      this.buses.set('master', master);

      const ambienceDuck = context.createGain();
      ambienceDuck.gain.value = 1;
      ambienceDuck.connect(master);
      this.duckGains.set('ambience', ambienceDuck);

      const musicDuck = context.createGain();
      musicDuck.gain.value = 1;
      musicDuck.connect(master);
      this.duckGains.set('music', musicDuck);

      const sfx = context.createGain();
      sfx.gain.value = this.effectiveGain('sfx');
      sfx.connect(master);
      this.buses.set('sfx', sfx);

      const ambience = context.createGain();
      ambience.gain.value = this.effectiveGain('ambience');
      ambience.connect(ambienceDuck);
      this.buses.set('ambience', ambience);

      const music = context.createGain();
      music.gain.value = this.effectiveGain('music');
      music.connect(musicDuck);
      this.buses.set('music', music);
    } catch {
      this.buses.clear();
      this.duckGains.clear();
      return undefined;
    }

    this.context = context;
    this.syncSuspended();
    try {
      this.onContextReady?.(context);
    } catch {
      // Phase 3 bed setup must never prevent the mixer from working.
    }
    return context;
  }

  private makeVoiceGain(bus: CueDefinition['bus'], gain: number): GainNodeLike | undefined {
    const context = this.context;
    if (!context) {
      return undefined;
    }
    try {
      const node = context.createGain();
      node.gain.value = gain;
      const destination = this.buses.get(bus);
      if (destination) {
        node.connect(destination);
      }
      return node;
    } catch {
      return undefined;
    }
  }

  private countVoices(priority: CuePriority): number {
    let count = 0;
    for (const active of this.voices.values()) {
      if (active === priority) {
        count += 1;
      }
    }
    return count;
  }

  private beginDuck(duck: DuckSettings): void {
    if (this.duckTimer !== undefined) {
      clearTimeout(this.duckTimer);
      this.duckTimer = undefined;
    }
    this.duckUntilMs = this.now() + duck.durationMs;
    this.setDuckGain(duck.targetGain, duck.rampSeconds);
    if (this.autoRestoreDuck) {
      this.duckTimer = setTimeout(() => this.restoreDuck(), duck.durationMs);
    }
  }

  private restoreDuck(): void {
    if (this.duckTimer !== undefined) {
      clearTimeout(this.duckTimer);
      this.duckTimer = undefined;
    }
    this.duckUntilMs = 0;
    this.setDuckGain(1, RAMP_SECONDS);
  }

  private setDuckGain(target: number, rampSeconds: number): void {
    const context = this.context;
    if (!context) {
      return;
    }
    for (const bus of DUCK_BUSES) {
      const node = this.duckGains.get(bus);
      if (node) {
        node.gain.setTargetAtTime(target, context.currentTime, rampSeconds);
      }
    }
  }

  private syncSuspended(): void {
    this.suspended = this.context === undefined || this.context.state !== 'running';
  }

  private resumeContext(): Promise<void> | undefined {
    const context = this.context;
    if (!context || context.state === 'running') {
      this.syncSuspended();
      return undefined;
    }
    try {
      const pending = context.resume();
      this.suspended = false;
      void pending.then(
        () => this.syncSuspended(),
        () => this.syncSuspended(), // Rejected autoplay must not become an unhandled rejection.
      );
      return pending;
    } catch {
      this.syncSuspended();
      return undefined;
    }
  }
}
