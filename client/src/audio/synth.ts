/**
 * Procedural Web Audio fallback voices. Every committed cue has a distinct
 * envelope so a missing or undecodable sample degrades gracefully instead of
 * going silent (NFR-3). All node factories are structural interfaces, so tests
 * can drive this module without a browser AudioContext.
 */
import { isCueId, type CueId } from './cues';
import type { AudioBufferLike, AudioSampleLoader } from './loader';
import type { AudioNodeLike, AudioParamLike, VoiceHandle, VoiceRenderer } from './types';

export interface SynthAudioParam extends AudioParamLike {
  setValueAtTime(value: number, startTime: number): void;
  linearRampToValueAtTime(value: number, endTime: number): void;
  exponentialRampToValueAtTime(value: number, endTime: number): void;
}

export interface SynthOscillator extends AudioNodeLike {
  type: string;
  frequency: SynthAudioParam;
  onended?: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface SynthBufferSource extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  onended?: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface SynthFilter extends AudioNodeLike {
  type: string;
  frequency: SynthAudioParam;
  Q: SynthAudioParam;
}

export interface SynthGain extends AudioNodeLike {
  gain: SynthAudioParam;
}

export interface SynthContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  createGain(): SynthGain;
  createOscillator(): SynthOscillator;
  createBufferSource(): SynthBufferSource;
  createBiquadFilter(): SynthFilter;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
}

const SILENCE = 0.0001;
const noiseCache = new WeakMap<SynthContextLike, AudioBufferLike>();

class VoiceBuilder {
  private ended = false;
  private remainingSources = 0;
  private readonly sources: Array<SynthOscillator | SynthBufferSource> = [];
  private readonly nodes: AudioNodeLike[] = [];

  constructor(
    private readonly cueId: string,
    private onEnded?: () => void,
  ) {}

  addNode<T extends AudioNodeLike>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  addSource(source: SynthOscillator | SynthBufferSource): void {
    this.sources.push(source);
    this.remainingSources += 1;
    source.onended = () => {
      this.remainingSources -= 1;
      if (this.remainingSources <= 0) {
        this.end();
      }
    };
  }

  handle(): VoiceHandle {
    return { cueId: this.cueId, end: () => this.end() };
  }

  end(): void {
    if (this.ended) return;
    this.ended = true;
    for (const source of this.sources) {
      try {
        source.onended = null;
        source.stop();
      } catch {
        // Source already stopped; idempotent cleanup is intentional.
      }
    }
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        // Node already disconnected; nothing left to release.
      }
    }
    const callback = this.onEnded;
    this.onEnded = undefined;
    callback?.();
  }
}

function noiseBuffer(context: SynthContextLike): AudioBufferLike {
  const cached = noiseCache.get(context);
  if (cached) return cached;
  const length = Math.max(1, Math.ceil(context.sampleRate * 0.5));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let index = 0; index < channel.length; index += 1) {
    channel[index] = Math.random() * 2 - 1;
  }
  noiseCache.set(context, buffer);
  return buffer;
}

interface ToneOptions {
  readonly from: number;
  readonly to: number;
  readonly duration: number;
  readonly peak: number;
  readonly type: string;
  readonly delay?: number;
  readonly cutoff?: number;
}

function tone(
  context: SynthContextLike,
  voice: VoiceBuilder,
  destination: AudioNodeLike,
  level: number,
  options: ToneOptions,
): void {
  const at = context.currentTime + (options.delay ?? 0);
  const end = at + options.duration;
  const oscillator = voice.addNode(context.createOscillator());
  oscillator.type = options.type;
  oscillator.frequency.setValueAtTime(Math.max(1, options.from), at);
  if (options.to !== options.from) {
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, options.to), end);
  }

  const amplitude = voice.addNode(context.createGain());
  const peak = Math.max(SILENCE, options.peak * level);
  amplitude.gain.setValueAtTime(SILENCE, at);
  amplitude.gain.linearRampToValueAtTime(peak, at + Math.min(0.02, options.duration / 4));
  amplitude.gain.exponentialRampToValueAtTime(SILENCE, end);

  let tail: AudioNodeLike = amplitude;
  oscillator.connect(amplitude);
  if (options.cutoff !== undefined) {
    const filter = voice.addNode(context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(options.cutoff, at);
    filter.Q.setValueAtTime(0.8, at);
    amplitude.connect(filter);
    tail = filter;
  }
  tail.connect(destination);
  voice.addSource(oscillator);
  oscillator.start(at);
  oscillator.stop(end + 0.02);
}

interface NoiseOptions {
  readonly duration: number;
  readonly frequency: number;
  readonly peak: number;
  readonly filterType?: string;
  readonly delay?: number;
}

function noise(
  context: SynthContextLike,
  voice: VoiceBuilder,
  destination: AudioNodeLike,
  level: number,
  options: NoiseOptions,
): void {
  const at = context.currentTime + (options.delay ?? 0);
  const end = at + options.duration;
  const source = voice.addNode(context.createBufferSource());
  source.buffer = noiseBuffer(context);

  const filter = voice.addNode(context.createBiquadFilter());
  filter.type = options.filterType ?? 'bandpass';
  filter.frequency.setValueAtTime(options.frequency, at);
  filter.Q.setValueAtTime(0.9, at);

  const amplitude = voice.addNode(context.createGain());
  amplitude.gain.setValueAtTime(SILENCE, at);
  amplitude.gain.linearRampToValueAtTime(
    Math.max(SILENCE, options.peak * level),
    at + Math.min(0.015, options.duration / 4),
  );
  amplitude.gain.exponentialRampToValueAtTime(SILENCE, end);

  source.connect(filter);
  filter.connect(amplitude);
  amplitude.connect(destination);
  voice.addSource(source);
  source.start(at);
  source.stop(end + 0.02);
}

type VoiceRecipe = (
  context: SynthContextLike,
  voice: VoiceBuilder,
  destination: AudioNodeLike,
  level: number,
) => void;

function blip(
  context: SynthContextLike,
  voice: VoiceBuilder,
  destination: AudioNodeLike,
  level: number,
  from: number,
  to: number,
  duration: number,
  type: string,
  peak: number,
  delay = 0,
): void {
  tone(context, voice, destination, level, { from, to, duration, type, peak, delay });
}

function burst(
  context: SynthContextLike,
  voice: VoiceBuilder,
  destination: AudioNodeLike,
  level: number,
  duration: number,
  frequency: number,
  peak: number,
  filterType = 'bandpass',
  delay = 0,
): void {
  noise(context, voice, destination, level, {
    duration,
    frequency,
    peak,
    filterType,
    delay,
  });
}

const RECIPES: Record<CueId, VoiceRecipe> = {
  'weapon.fire.ember_pistol': (c, v, d, l) => {
    blip(c, v, d, l, 620, 140, 0.14, 'sawtooth', 0.32);
    burst(c, v, d, l, 0.08, 1800, 0.18, 'highpass');
  },
  'weapon.fire.scatter': (c, v, d, l) => {
    // Low-mid blast with a short top-end crack: a six-pellet boom, not a click.
    blip(c, v, d, l, 220, 70, 0.26, 'sawtooth', 0.4);
    burst(c, v, d, l, 0.22, 480, 0.32, 'lowpass');
    burst(c, v, d, l, 0.07, 1600, 0.14, 'highpass');
  },
  'weapon.fire.needle': (c, v, d, l) => {
    // Crisp high-velocity snap rising into a short bowstring twang.
    burst(c, v, d, l, 0.06, 3200, 0.26, 'highpass');
    blip(c, v, d, l, 980, 1600, 0.1, 'triangle', 0.2, 0.01);
  },
  'weapon.fire.flamewand': (c, v, d, l) => {
    // Warm low whoosh under a soft crackle: a sustained breath of flame.
    burst(c, v, d, l, 0.18, 620, 0.24, 'lowpass');
    burst(c, v, d, l, 0.12, 1500, 0.14, 'bandpass', 0.02);
    blip(c, v, d, l, 260, 120, 0.16, 'sawtooth', 0.1);
  },
  'weapon.fire.spark': (c, v, d, l) => {
    // Crisp electric snap with a short high tail — not the pistol's low pop.
    burst(c, v, d, l, 0.05, 4200, 0.3, 'highpass');
    blip(c, v, d, l, 1450, 2400, 0.09, 'square', 0.16, 0.008);
  },
  'weapon.fire.bell': (c, v, d, l) => {
    // Struck-bell partials: a low fundamental and two inharmonic overtones with
    // a long tail, so the cooldown weapon reads without any sample assets.
    blip(c, v, d, l, 660, 655, 0.9, 'sine', 0.16);
    blip(c, v, d, l, 990, 982, 0.72, 'sine', 0.1, 0.01);
    blip(c, v, d, l, 1320, 1308, 0.5, 'triangle', 0.07, 0.02);
    burst(c, v, d, l, 0.07, 2600, 0.12, 'highpass');
  },
  'combat.hit': (c, v, d, l) => {
    blip(c, v, d, l, 320, 110, 0.11, 'triangle', 0.34);
    burst(c, v, d, l, 0.05, 900, 0.16);
  },
  'combat.crit': (c, v, d, l) => {
    // Bright two-note accent layered over the normal hit, never a louder hit.
    blip(c, v, d, l, 1320, 1760, 0.12, 'triangle', 0.16);
    blip(c, v, d, l, 1980, 2640, 0.09, 'sine', 0.08, 0.02);
  },
  'combat.enemy_death': (c, v, d, l) => {
    blip(c, v, d, l, 240, 60, 0.34, 'sawtooth', 0.26);
    burst(c, v, d, l, 0.22, 500, 0.17, 'lowpass');
  },
  'combat.dash': (c, v, d, l) => {
    blip(c, v, d, l, 180, 520, 0.16, 'sine', 0.14);
    burst(c, v, d, l, 0.18, 1100, 0.2, 'highpass');
  },
  'combat.reload': (c, v, d, l) => {
    blip(c, v, d, l, 700, 700, 0.05, 'square', 0.18);
    blip(c, v, d, l, 420, 300, 0.07, 'triangle', 0.2, 0.08);
  },
  'player.hurt': (c, v, d, l) => {
    blip(c, v, d, l, 190, 80, 0.22, 'sawtooth', 0.3);
    burst(c, v, d, l, 0.16, 700, 0.18);
  },
  'player.downed': (c, v, d, l) => {
    blip(c, v, d, l, 160, 42, 0.7, 'sine', 0.34);
    blip(c, v, d, l, 96, 50, 0.9, 'triangle', 0.16, 0.08);
  },
  'player.revive_tick': (c, v, d, l) => {
    blip(c, v, d, l, 880, 880, 0.05, 'sine', 0.18);
  },
  'player.revive_complete': (c, v, d, l) => {
    blip(c, v, d, l, 440, 660, 0.32, 'sine', 0.3);
    blip(c, v, d, l, 660, 880, 0.4, 'triangle', 0.2, 0.1);
  },
  'ping.help': (c, v, d, l) => {
    blip(c, v, d, l, 1200, 1200, 0.06, 'sine', 0.15);
    blip(c, v, d, l, 1200, 1200, 0.06, 'sine', 0.15, 0.12);
  },
  'player.last_ember': (c, v, d, l) => {
    blip(c, v, d, l, 300, 120, 0.9, 'sine', 0.28);
    burst(c, v, d, l, 0.5, 320, 0.12, 'lowpass');
  },
  'campfire.stoke_tick': (c, v, d, l) => {
    burst(c, v, d, l, 0.09, 1300, 0.16, 'highpass');
  },
  'campfire.stoke_complete': (c, v, d, l) => {
    blip(c, v, d, l, 330, 495, 0.26, 'triangle', 0.26);
  },
  'campfire.hit': (c, v, d, l) => {
    burst(c, v, d, l, 0.11, 700, 0.24);
    blip(c, v, d, l, 140, 90, 0.13, 'sine', 0.18);
  },
  'flare.trigger': (c, v, d, l) => {
    blip(c, v, d, l, 220, 1320, 0.42, 'sawtooth', 0.28);
    burst(c, v, d, l, 0.3, 2200, 0.2, 'highpass');
  },
  'progression.night_start': (c, v, d, l) => {
    blip(c, v, d, l, 110, 82, 1.2, 'sine', 0.26);
    blip(c, v, d, l, 165, 110, 1.1, 'triangle', 0.12, 0.18);
  },
  'progression.dawn_jingle': (c, v, d, l) => {
    blip(c, v, d, l, 392, 392, 0.3, 'triangle', 0.22);
    blip(c, v, d, l, 523, 523, 0.3, 'triangle', 0.22, 0.12);
    blip(c, v, d, l, 659, 659, 0.42, 'triangle', 0.26, 0.24);
  },
  'progression.card_pick': (c, v, d, l) => {
    blip(c, v, d, l, 523, 784, 0.18, 'sine', 0.22);
  },
  'progression.victory': (c, v, d, l) => {
    blip(c, v, d, l, 392, 392, 0.5, 'triangle', 0.24);
    blip(c, v, d, l, 523, 523, 0.5, 'triangle', 0.22, 0.12);
    blip(c, v, d, l, 659, 659, 0.5, 'triangle', 0.22, 0.24);
    blip(c, v, d, l, 784, 784, 0.7, 'sine', 0.26, 0.36);
  },
  'progression.defeat': (c, v, d, l) => {
    blip(c, v, d, l, 330, 247, 0.6, 'triangle', 0.26);
    blip(c, v, d, l, 220, 165, 0.9, 'sine', 0.24, 0.22);
  },
  'boss.warden_intro': (c, v, d, l) => {
    blip(c, v, d, l, 74, 74, 1.4, 'sine', 0.34);
    blip(c, v, d, l, 110, 98, 1.3, 'triangle', 0.16, 0.2);
    burst(c, v, d, l, 0.8, 240, 0.12, 'lowpass');
  },
  'boss.telegraph': (c, v, d, l) => {
    blip(c, v, d, l, 220, 330, 0.5, 'sawtooth', 0.24);
    burst(c, v, d, l, 0.4, 900, 0.12, 'bandpass', 0.1);
  },
  'boss.impact': (c, v, d, l) => {
    blip(c, v, d, l, 90, 35, 0.4, 'square', 0.3);
    burst(c, v, d, l, 0.3, 400, 0.26, 'lowpass');
  },
  'boss.weakpoint_break': (c, v, d, l) => {
    blip(c, v, d, l, 1200, 180, 0.3, 'square', 0.26);
    burst(c, v, d, l, 0.24, 2400, 0.2, 'highpass');
  },
  'boss.enrage': (c, v, d, l) => {
    blip(c, v, d, l, 130, 520, 0.6, 'sawtooth', 0.28);
    blip(c, v, d, l, 260, 780, 0.5, 'triangle', 0.16, 0.18);
  },
  'boss.defeat': (c, v, d, l) => {
    blip(c, v, d, l, 330, 220, 0.8, 'triangle', 0.28);
    blip(c, v, d, l, 220, 165, 0.9, 'sine', 0.24, 0.24);
    blip(c, v, d, l, 110, 82, 1.2, 'sine', 0.3, 0.48);
  },
};

const FALLBACK_VOICE: VoiceRecipe = (c, v, d, l) => {
  blip(c, v, d, l, 440, 330, 0.14, 'triangle', 0.22);
};

/** Plays a procedural cue; never throws, even if a node factory misbehaves. */
export function playProceduralCue(
  context: SynthContextLike,
  cueId: CueId | string,
  destination: AudioNodeLike,
  gain: number,
  onEnded?: () => void,
): VoiceHandle {
  const voice = new VoiceBuilder(cueId, onEnded);
  const level = Number.isFinite(gain) ? Math.max(0, Math.min(1, gain)) : 0;
  try {
    const recipe = isCueId(cueId) ? RECIPES[cueId] : FALLBACK_VOICE;
    recipe(context, voice, destination, level);
  } catch {
    // NFR-3: keep the mixer alive; a partially built voice is still released.
    voice.end();
  }
  return voice.handle();
}

/** Mixer voice hook: use the cached sample, otherwise play a procedural voice. */
export function createSampleOrSynthRenderer(loader: AudioSampleLoader): VoiceRenderer {
  return (request) => {
    const cueId = request.cueId;
    const context = request.context as unknown as SynthContextLike;
    if (isCueId(cueId)) {
      const buffer = loader.get(cueId);
      if (buffer) {
        try {
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.connect(request.gainNode);
          let ended = false;
          source.onended = () => {
            request.onEnded();
          };
          source.start(context.currentTime);
          return {
            cueId,
            end: () => {
              if (ended) return;
              ended = true;
              source.onended = null;
              try {
                source.stop();
              } catch {
                // Source already finished; cleanup stays idempotent.
              }
              try {
                source.disconnect();
              } catch {
                // Node already disconnected.
              }
            },
          };
        } catch {
          // Fall through to the procedural voice below.
        }
      }
    }
    return playProceduralCue(context, cueId, request.gainNode, 1, request.onEnded);
  };
}
