/**
 * Procedural campfire crackle and night wind. Two looping noise buffers are
 * shaped by BiquadFilters and GainNodes and routed through the mixer's ambience
 * bus. `update()` only calls `setTargetAtTime`, so continuous mix changes are
 * smooth and allocation-free (FR-4, NFR-1, NFR-4).
 */
import type { AudioBufferLike } from './loader';
import { clamp01 } from './mix';
import type { DynamicMixTargets } from './types';

export interface AmbienceParamLike {
  value: number;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): void;
}

export interface AmbienceNodeLike {
  connect(destination: AmbienceNodeLike): void;
  disconnect(): void;
}

export interface AmbienceGainLike extends AmbienceNodeLike {
  gain: AmbienceParamLike;
}

export interface AmbienceSourceLike extends AmbienceNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface AmbienceFilterLike extends AmbienceNodeLike {
  type: string;
  frequency: AmbienceParamLike;
  Q: AmbienceParamLike;
}

/** A real AudioContext satisfies this structural surface. */
export interface AmbienceContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  createGain(): AmbienceGainLike;
  createBufferSource(): AmbienceSourceLike;
  createBiquadFilter(): AmbienceFilterLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
}

interface AmbienceTextures {
  readonly crackle: AudioBufferLike;
  readonly wind: AudioBufferLike;
}

const RAMP_SECONDS = 0.12;
const TARGET_EPSILON = 1e-4;
const texturesByContext = new WeakMap<AmbienceContextLike, AmbienceTextures>();

function makeNoise(context: AmbienceContextLike, kind: 'crackle' | 'wind'): AudioBufferLike {
  const length = Math.max(1, Math.ceil(context.sampleRate * 2));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);

  if (kind === 'wind') {
    // Integrated white noise: a soft low rumble for the lowpass wind swell.
    let last = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[index] = last * 3.5;
    }
    return buffer;
  }

  // Quiet hiss with sparse decaying pops: the looping campfire crackle texture.
  for (let index = 0; index < length; index += 1) {
    data[index] = (Math.random() * 2 - 1) * 0.08;
  }
  for (let pop = 0; pop < 110; pop += 1) {
    const start = Math.floor(Math.random() * (length - 1));
    const amplitude = 0.35 + Math.random() * 0.65;
    const decay = 0.9 + Math.random() * 0.02;
    const count = Math.min(200, length - start);
    for (let index = 0; index < count; index += 1) {
      const position = start + index;
      data[position] =
        (data[position] ?? 0) + (Math.random() * 2 - 1) * amplitude * Math.pow(decay, index);
    }
  }
  return buffer;
}

function textures(context: AmbienceContextLike): AmbienceTextures {
  const cached = texturesByContext.get(context);
  if (cached) return cached;
  const created = {
    crackle: makeNoise(context, 'crackle'),
    wind: makeNoise(context, 'wind'),
  };
  texturesByContext.set(context, created);
  return created;
}

function isUsable(context: AmbienceContextLike | undefined): context is AmbienceContextLike {
  return (
    typeof context === 'object' &&
    context !== undefined &&
    typeof context.createGain === 'function' &&
    typeof context.createBufferSource === 'function' &&
    typeof context.createBiquadFilter === 'function' &&
    typeof context.createBuffer === 'function'
  );
}

/** Idempotent controller: `start()`, `update()`, `stop()` and `dispose()` never leak nodes. */
export class AmbienceController {
  private readonly context: AmbienceContextLike | undefined;
  private readonly destination: AmbienceNodeLike | undefined;
  private readonly targets: DynamicMixTargets = { crackle: 0, wind: 0, nightPulse: 0 };

  private crackleSource: AmbienceSourceLike | undefined;
  private windSource: AmbienceSourceLike | undefined;
  private crackleBand: AmbienceFilterLike | undefined;
  private crackleHigh: AmbienceFilterLike | undefined;
  private crackleGain: AmbienceGainLike | undefined;
  private windLow: AmbienceFilterLike | undefined;
  private windGain: AmbienceGainLike | undefined;

  private running = false;
  private disposed = false;
  private appliedCrackle = Number.NaN;
  private appliedWind = Number.NaN;

  constructor(context: AmbienceContextLike | undefined, destination: AmbienceNodeLike | undefined) {
    this.context = isUsable(context) ? context : undefined;
    this.destination = destination;
  }

  isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.disposed || this.running || !this.context || !this.destination) return;
    const context = this.context;
    try {
      const buffers = textures(context);
      const crackleSource = context.createBufferSource();
      crackleSource.buffer = buffers.crackle;
      crackleSource.loop = true;

      const crackleBand = context.createBiquadFilter();
      crackleBand.type = 'bandpass';
      crackleBand.Q.value = 0.8;
      const crackleHigh = context.createBiquadFilter();
      crackleHigh.type = 'highpass';
      crackleHigh.frequency.value = 650;
      const crackleGain = context.createGain();

      const windSource = context.createBufferSource();
      windSource.buffer = buffers.wind;
      windSource.loop = true;
      const windLow = context.createBiquadFilter();
      windLow.type = 'lowpass';
      windLow.Q.value = 0.7;
      const windGain = context.createGain();

      crackleSource.connect(crackleBand);
      crackleBand.connect(crackleHigh);
      crackleHigh.connect(crackleGain);
      crackleGain.connect(this.destination);
      windSource.connect(windLow);
      windLow.connect(windGain);
      windGain.connect(this.destination);

      this.crackleSource = crackleSource;
      this.windSource = windSource;
      this.crackleBand = crackleBand;
      this.crackleHigh = crackleHigh;
      this.crackleGain = crackleGain;
      this.windLow = windLow;
      this.windGain = windGain;

      const at = context.currentTime;
      crackleGain.gain.value = 0.02;
      windGain.gain.value = 0.02;
      crackleBand.frequency.value = 1400;
      windLow.frequency.value = 500;
      // Mark running before the first start() so a failure in the second one
      // still reaches stop() and releases the partially created bed.
      this.running = true;
      crackleSource.start(at);
      windSource.start(at);
      this.applyTargets();
    } catch {
      // NFR-3: a broken node factory must not break gameplay or leave partial nodes.
      this.stop();
    }
  }

  /** Copies scalars into the cached targets and ramps gains/cutoffs smoothly. */
  update(targets: DynamicMixTargets): void {
    this.targets.crackle = clamp01(targets.crackle);
    this.targets.wind = clamp01(targets.wind);
    this.targets.nightPulse = clamp01(targets.nightPulse);
    this.applyTargets();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    for (const source of [this.crackleSource, this.windSource]) {
      try {
        source?.stop();
      } catch {
        // Source already stopped; idempotent cleanup is intentional.
      }
    }
    for (const node of [
      this.crackleSource,
      this.crackleBand,
      this.crackleHigh,
      this.crackleGain,
      this.windSource,
      this.windLow,
      this.windGain,
    ]) {
      try {
        node?.disconnect();
      } catch {
        // Node already disconnected; nothing left to release.
      }
    }
    this.crackleSource = undefined;
    this.windSource = undefined;
    this.crackleBand = undefined;
    this.crackleHigh = undefined;
    this.crackleGain = undefined;
    this.windLow = undefined;
    this.windGain = undefined;
    this.appliedCrackle = Number.NaN;
    this.appliedWind = Number.NaN;
  }

  dispose(): void {
    this.stop();
    this.disposed = true;
  }

  private applyTargets(): void {
    const context = this.context;
    if (!context || !this.running || !this.crackleGain || !this.windGain) return;
    const crackle = this.targets.crackle;
    const wind = this.targets.wind;
    if (
      Math.abs(crackle - this.appliedCrackle) < TARGET_EPSILON &&
      Math.abs(wind - this.appliedWind) < TARGET_EPSILON
    ) {
      return;
    }
    this.appliedCrackle = crackle;
    this.appliedWind = wind;
    const at = context.currentTime;
    this.crackleGain.gain.setTargetAtTime(0.02 + 0.3 * crackle, at, RAMP_SECONDS);
    this.windGain.gain.setTargetAtTime(0.02 + 0.22 * wind, at, RAMP_SECONDS);
    this.crackleBand?.frequency.setTargetAtTime(1200 + 1600 * crackle, at, RAMP_SECONDS);
    this.crackleHigh?.frequency.setTargetAtTime(600 + 500 * crackle, at, RAMP_SECONDS);
    this.windLow?.frequency.setTargetAtTime(260 + 700 * (1 - wind), at, RAMP_SECONDS);
  }
}
