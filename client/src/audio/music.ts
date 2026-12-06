/**
 * Procedural adaptive music bed. Six states share one fixed set of oscillators
 * that are retuned on transitions, so state changes crossfade without leaking
 * nodes. `update()` only writes AudioParams, keeping the hot path allocation
 * free (FR-4, NFR-1, NFR-4, AC-4).
 */
import type { CueId } from './cues';
import { clamp01 } from './mix';
import type { DynamicMixTargets, MusicState } from './types';

export interface MusicParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): void;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): void;
}

export interface MusicNodeLike {
  connect(destination: MusicNodeLike | MusicParamLike): void;
  disconnect(): void;
}

export interface MusicGainLike extends MusicNodeLike {
  gain: MusicParamLike;
}

export interface MusicOscillatorLike extends MusicNodeLike {
  type: string;
  frequency: MusicParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface MusicFilterLike extends MusicNodeLike {
  type: string;
  frequency: MusicParamLike;
  Q: MusicParamLike;
}

/** A real AudioContext satisfies this structural surface. */
export interface MusicContextLike {
  readonly currentTime: number;
  createGain(): MusicGainLike;
  createOscillator(): MusicOscillatorLike;
  createBiquadFilter(): MusicFilterLike;
}

interface Palette {
  readonly frequencies: readonly [number, number, number, number];
  readonly types: readonly [string, string, string, string];
  readonly levels: readonly [number, number, number, number];
  readonly cutoff: number;
  readonly pulseRate: number;
}

const PALETTES: Readonly<Record<MusicState, Palette>> = {
  lobby: {
    frequencies: [130.81, 196.0, 261.63, 329.63],
    types: ['sine', 'triangle', 'sine', 'triangle'],
    levels: [0.12, 0.08, 0.05, 0.02],
    cutoff: 900,
    pulseRate: 0.6,
  },
  night: {
    frequencies: [65.41, 98.0, 130.81, 196.0],
    types: ['triangle', 'sawtooth', 'triangle', 'sine'],
    levels: [0.14, 0.07, 0.06, 0.02],
    cutoff: 420,
    pulseRate: 2.2,
  },
  dawn: {
    frequencies: [174.61, 261.63, 349.23, 440.0],
    types: ['triangle', 'sine', 'triangle', 'sine'],
    levels: [0.12, 0.09, 0.06, 0.02],
    cutoff: 1300,
    pulseRate: 0.5,
  },
  night10: {
    frequencies: [146.83, 220.0, 293.66, 440.0],
    types: ['triangle', 'triangle', 'sine', 'triangle'],
    levels: [0.12, 0.09, 0.07, 0.04],
    cutoff: 1800,
    pulseRate: 1.4,
  },
  victory: {
    frequencies: [196.0, 293.66, 392.0, 493.88],
    types: ['triangle', 'triangle', 'sine', 'triangle'],
    levels: [0.13, 0.1, 0.08, 0.04],
    cutoff: 2100,
    pulseRate: 0.8,
  },
  defeat: {
    frequencies: [73.42, 110.0, 146.83, 220.0],
    types: ['sine', 'triangle', 'sine', 'sine'],
    levels: [0.12, 0.07, 0.04, 0.01],
    cutoff: 300,
    pulseRate: 0.4,
  },
};

const RAMP_SECONDS = 0.1;
const TARGET_EPSILON = 1e-4;

export interface MusicControllerOptions {
  /** Called once on entering a state with an accompanying progression jingle. */
  readonly onJingle?: (cueId: CueId) => void;
}

function isUsable(context: MusicContextLike | undefined): context is MusicContextLike {
  return (
    typeof context === 'object' &&
    context !== undefined &&
    typeof context.createGain === 'function' &&
    typeof context.createOscillator === 'function' &&
    typeof context.createBiquadFilter === 'function'
  );
}

function writeParam(param: MusicParamLike, value: number, at: number, immediate: boolean): void {
  if (immediate) {
    param.value = value;
  } else {
    param.setTargetAtTime(value, at, RAMP_SECONDS);
  }
}

/** Idempotent music controller with no timers and one reusable oscillator set. */
export class MusicController {
  private readonly context: MusicContextLike | undefined;
  private readonly destination: MusicNodeLike | undefined;
  private readonly onJingle: ((cueId: CueId) => void) | undefined;

  private state: MusicState = 'lobby';
  private pulse = 0;
  private warmth = 1;
  private duck = 1;

  private oscillators: MusicOscillatorLike[] = [];
  private voiceGains: MusicGainLike[] = [];
  private filter: MusicFilterLike | undefined;
  private bedGain: MusicGainLike | undefined;
  private lfo: MusicOscillatorLike | undefined;
  private lfoDepth: MusicGainLike | undefined;

  private running = false;
  private disposed = false;
  private appliedState: MusicState | undefined;
  private appliedPulse = Number.NaN;
  private appliedWarmth = Number.NaN;
  private appliedDuck = Number.NaN;

  constructor(
    context: MusicContextLike | undefined,
    destination: MusicNodeLike | undefined,
    options: MusicControllerOptions = {},
  ) {
    this.context = isUsable(context) ? context : undefined;
    this.destination = destination;
    this.onJingle = options.onJingle;
  }

  getState(): MusicState {
    return this.state;
  }

  isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.disposed || this.running || !this.context || !this.destination) return;
    const context = this.context;
    try {
      const bedGain = context.createGain();
      bedGain.connect(this.destination);
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.7;
      filter.connect(bedGain);

      const oscillators: MusicOscillatorLike[] = [];
      const voiceGains: MusicGainLike[] = [];
      for (let index = 0; index < 4; index += 1) {
        const oscillator = context.createOscillator();
        const voiceGain = context.createGain();
        oscillator.connect(voiceGain);
        voiceGain.connect(filter);
        oscillators.push(oscillator);
        voiceGains.push(voiceGain);
      }

      const lfo = context.createOscillator();
      lfo.type = 'sine';
      const lfoDepth = context.createGain();
      lfo.connect(lfoDepth);
      lfoDepth.connect(bedGain.gain);

      this.bedGain = bedGain;
      this.filter = filter;
      this.oscillators = oscillators;
      this.voiceGains = voiceGains;
      this.lfo = lfo;
      this.lfoDepth = lfoDepth;
      this.running = true;
      this.apply(true);
      const at = context.currentTime;
      for (const oscillator of oscillators) oscillator.start(at);
      lfo.start(at);
    } catch {
      // NFR-3: never leave a half-built bed running on a broken context.
      this.stop();
    }
  }

  setState(state: MusicState): void {
    if (this.disposed || this.state === state) return;
    this.state = state;
    this.apply(false);
    if (state === 'dawn') this.onJingle?.('progression.dawn_jingle');
    if (state === 'victory') this.onJingle?.('progression.victory');
    if (state === 'defeat') this.onJingle?.('progression.defeat');
  }

  /** Applies enemy-count pulse, campfire warmth and the dawn duck factor. */
  update(targets: DynamicMixTargets, fireHpRatio: number, duckFactor: number): void {
    this.pulse = clamp01(targets.nightPulse);
    this.warmth = clamp01(fireHpRatio);
    this.duck = clamp01(duckFactor);
    this.apply(false);
  }

  reset(): void {
    if (this.disposed) return;
    this.state = 'lobby';
    this.pulse = 0;
    this.warmth = 1;
    this.duck = 1;
    this.apply(false);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    for (const oscillator of this.oscillators) {
      try {
        oscillator.stop();
      } catch {
        // Source already stopped; idempotent cleanup is intentional.
      }
    }
    if (this.lfo) {
      try {
        this.lfo.stop();
      } catch {
        // LFO already stopped.
      }
    }
    for (const node of [
      ...this.oscillators,
      ...this.voiceGains,
      this.filter,
      this.bedGain,
      this.lfo,
      this.lfoDepth,
    ]) {
      try {
        node?.disconnect();
      } catch {
        // Node already disconnected; nothing left to release.
      }
    }
    this.oscillators = [];
    this.voiceGains = [];
    this.filter = undefined;
    this.bedGain = undefined;
    this.lfo = undefined;
    this.lfoDepth = undefined;
    this.appliedState = undefined;
    this.appliedPulse = Number.NaN;
    this.appliedWarmth = Number.NaN;
    this.appliedDuck = Number.NaN;
  }

  dispose(): void {
    this.stop();
    this.disposed = true;
  }

  private apply(immediate: boolean): void {
    const context = this.context;
    if (!context || !this.running || !this.bedGain || !this.filter || !this.lfo || !this.lfoDepth) {
      return;
    }
    const stateChanged = immediate || this.appliedState !== this.state;
    const mixChanged =
      Math.abs(this.pulse - this.appliedPulse) >= TARGET_EPSILON ||
      Math.abs(this.warmth - this.appliedWarmth) >= TARGET_EPSILON ||
      Math.abs(this.duck - this.appliedDuck) >= TARGET_EPSILON;
    if (!stateChanged && !mixChanged) {
      return;
    }
    this.appliedState = this.state;
    this.appliedPulse = this.pulse;
    this.appliedWarmth = this.warmth;
    this.appliedDuck = this.duck;

    const at = context.currentTime;
    const palette = PALETTES[this.state];
    const cutoff = palette.cutoff * (0.7 + 0.5 * this.warmth);
    const pulsing = this.state === 'night' || this.state === 'night10';

    writeParam(this.bedGain.gain, 0.55 * this.duck, at, immediate);
    writeParam(this.filter.frequency, cutoff + (pulsing ? 600 * this.pulse : 0), at, immediate);
    if (stateChanged) {
      writeParam(this.lfo.frequency, palette.pulseRate, at, immediate);
    }
    writeParam(this.lfoDepth.gain, pulsing ? 0.28 * this.pulse : 0, at, immediate);

    for (let index = 0; index < this.oscillators.length; index += 1) {
      const oscillator = this.oscillators[index];
      const voiceGain = this.voiceGains[index];
      if (!oscillator || !voiceGain) continue;
      if (stateChanged) {
        oscillator.type = palette.types[index] ?? 'sine';
        const frequency = palette.frequencies[index] ?? 220;
        writeParam(oscillator.frequency, frequency, at, immediate);
      }
      writeParam(
        voiceGain.gain,
        (palette.levels[index] ?? 0.05) * (0.75 + 0.25 * this.warmth),
        at,
        immediate,
      );
    }
  }
}
