import { afterEach, describe, expect, it, vi } from 'vitest';

import { CUE_IDS } from '../../client/src/audio/cues';
import {
  AudioSampleLoader,
  type AudioBufferLike,
  type AudioDecodeContext,
} from '../../client/src/audio/loader';
import { validateAudioManifest, type AudioManifest } from '../../client/src/audio/manifest';
import {
  createSampleOrSynthRenderer,
  playProceduralCue,
  type SynthContextLike,
} from '../../client/src/audio/synth';
import type { VoiceRenderRequest } from '../../client/src/audio/types';

const PACK = {
  id: 'interface-sounds',
  name: 'Kenney Interface Sounds',
  author: 'Kenney',
  license: 'CC0-1.0' as const,
  url: 'https://example.test/kenney_interfaceSounds.zip',
  archive: 'kenney_interfaceSounds.zip',
  archiveSha256: 'a'.repeat(64),
};

const manifest: AudioManifest = validateAudioManifest({
  version: 1,
  packs: [PACK],
  assets: [
    {
      id: 'combat.hit',
      file: 'interface-sounds/hit.ogg',
      kind: 'sfx',
      pack: 'interface-sounds',
      source: 'Audio/click_003.ogg',
      bytes: 4,
      sha256: 'b'.repeat(64),
    },
    {
      id: 'progression.dawn_jingle',
      file: 'music-jingles/dawn.ogg',
      kind: 'jingle',
      pack: 'interface-sounds',
      source: 'OGG/jingles_PIZZA/jingles_PIZZA00.ogg',
      bytes: 4,
      sha256: 'c'.repeat(64),
    },
  ],
});

const decodedBuffer: AudioBufferLike = {
  duration: 0.5,
  getChannelData: () => new Float32Array(4),
};

function param(onLinearRamp?: (value: number) => void) {
  return {
    value: 0,
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn((value: number) => {
      onLinearRamp?.(value);
    }),
    exponentialRampToValueAtTime: vi.fn(),
  };
}

function createContextStub(): {
  context: SynthContextLike & AudioDecodeContext;
  counts: {
    oscillators: number;
    bufferSources: number;
    starts: number;
    stops: number;
    disconnects: number;
    decodes: number;
  };
  /** Every started source, so tests can simulate Web Audio's onended callback. */
  sources: Array<{ onended?: (() => void) | null }>;
} {
  const counts = {
    oscillators: 0,
    bufferSources: 0,
    starts: 0,
    stops: 0,
    disconnects: 0,
    decodes: 0,
  };
  const sources: Array<{ onended?: (() => void) | null }> = [];
  const node = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(() => {
      counts.disconnects += 1;
    }),
  });

  const context: SynthContextLike & AudioDecodeContext = {
    currentTime: 0,
    sampleRate: 48000,
    state: 'running',
    destination: node(),
    createGain: () => ({ ...node(), gain: param() }),
    createOscillator: () => {
      counts.oscillators += 1;
      const oscillator = {
        ...node(),
        onended: null as (() => void) | null,
        type: 'sine',
        frequency: param(),
        start: vi.fn(() => {
          counts.starts += 1;
        }),
        stop: vi.fn(() => {
          counts.stops += 1;
        }),
      };
      sources.push(oscillator);
      return oscillator;
    },
    createBufferSource: () => {
      counts.bufferSources += 1;
      const source = {
        ...node(),
        onended: null as (() => void) | null,
        buffer: null,
        start: vi.fn(() => {
          counts.starts += 1;
        }),
        stop: vi.fn(() => {
          counts.stops += 1;
        }),
      };
      sources.push(source);
      return source;
    },
    createBiquadFilter: () => ({
      ...node(),
      type: 'bandpass',
      frequency: param(),
      Q: param(),
    }),
    createBuffer: (_channels: number, length: number, rate: number) => ({
      duration: length / rate,
      getChannelData: () => new Float32Array(length),
    }),
    resume: async () => {},
    suspend: async () => {},
    decodeAudioData: async () => {
      counts.decodes += 1;
      return decodedBuffer;
    },
  };
  return { context, counts, sources };
}

function response(ok: boolean, bytes = new ArrayBuffer(4)) {
  return { ok, arrayBuffer: async () => bytes };
}

function request(
  cueId: string,
  context: SynthContextLike & AudioDecodeContext,
): VoiceRenderRequest {
  const { context: audioContext } = createContextStub();
  return {
    cueId,
    gainNode: audioContext.createGain(),
    gain: 0.8,
    remote: false,
    context,
    onEnded: () => {},
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AudioSampleLoader', () => {
  it('decodes each file once and shares concurrent requests', async () => {
    const fetchImpl = vi.fn(async () => response(true));
    const { context, counts } = createContextStub();
    const loader = new AudioSampleLoader(manifest, { fetchImpl });

    const [first, second] = await Promise.all([
      loader.load('combat.hit', context),
      loader.load('combat.hit', context),
    ]);

    expect(first).toBe(decodedBuffer);
    expect(second).toBe(decodedBuffer);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(counts.decodes).toBe(1);
    expect(await loader.load('combat.hit', context)).toBe(decodedBuffer);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(loader.getAudioState().loadedCount).toBe(1);
  });

  it('caches failures and never logs console errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline');
    });
    const { context } = createContextStub();
    const loader = new AudioSampleLoader(manifest, { fetchImpl });

    expect(await loader.load('combat.hit', context)).toBeNull();
    expect(await loader.load('combat.hit', context)).toBeNull();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(loader.getAudioState().failedIds).toEqual(['combat.hit']);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('returns null cleanly on HTTP errors, decode errors, missing context and unknown cues', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { context } = createContextStub();
    const httpLoader = new AudioSampleLoader(manifest, {
      fetchImpl: async () => response(false),
    });
    const decodeContext = {
      ...context,
      decodeAudioData: async () => {
        throw new Error('bad vorbis');
      },
    };
    const decodeLoader = new AudioSampleLoader(manifest, {
      fetchImpl: async () => response(true),
    });

    expect(await httpLoader.load('combat.hit', context)).toBeNull();
    expect(await decodeLoader.load('combat.hit', decodeContext)).toBeNull();
    expect(await decodeLoader.load('combat.hit', undefined)).toBeNull();
    expect(await decodeLoader.load('not.a.cue' as never, context)).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('preloads every cue and reports loaded telemetry', async () => {
    const fetchImpl = vi.fn(async () => response(true));
    const { context } = createContextStub();
    const loader = new AudioSampleLoader(manifest, { fetchImpl });

    await loader.preload(context);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(loader.get('combat.hit')).toBe(decodedBuffer);
    expect(loader.get('progression.dawn_jingle')).toBe(decodedBuffer);
    expect(loader.getAudioState()).toEqual({ loadedCount: 2, failedIds: [] });
    loader.dispose();
    expect(loader.get('combat.hit')).toBeNull();
  });

  it('bounds preload decode concurrency to avoid CPU spikes on room join', async () => {
    const sixAssets = CUE_IDS.slice(0, 6).map((id, index) => ({
      id,
      file: `interface-sounds/sample_${index}.ogg`,
      kind: 'sfx' as const,
      pack: 'interface-sounds',
      source: `Audio/sample_${index}.ogg`,
      bytes: 4,
      sha256: `${index}`.repeat(64),
    }));
    const bigManifest = validateAudioManifest({ version: 1, packs: [PACK], assets: sixAssets });
    let active = 0;
    let peak = 0;
    const { context } = createContextStub();
    const slowContext: AudioDecodeContext = {
      ...context,
      decodeAudioData: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await Promise.resolve();
        active -= 1;
        return decodedBuffer;
      },
    };
    const loader = new AudioSampleLoader(bigManifest, {
      fetchImpl: async () => response(true),
    });

    await loader.preload(slowContext);

    expect(loader.getAudioState().loadedCount).toBe(6);
    expect(peak).toBeLessThanOrEqual(2);
  });
});

describe('createSampleOrSynthRenderer', () => {
  it('plays a cached sample and releases it on end', async () => {
    const { context, counts } = createContextStub();
    const loader = new AudioSampleLoader(manifest, { fetchImpl: async () => response(true) });
    await loader.load('combat.hit', context);
    const render = createSampleOrSynthRenderer(loader);

    const handle = render(request('combat.hit', context));

    expect(handle).toBeDefined();
    expect(counts.bufferSources).toBe(1);
    expect(counts.oscillators).toBe(0);
    expect(counts.starts).toBe(1);
    handle?.end();
    handle?.end();
    expect(counts.stops).toBe(1);
  });

  it('falls back to a procedural voice when no sample is cached', () => {
    const { context, counts } = createContextStub();
    const loader = new AudioSampleLoader(manifest, { fetchImpl: async () => response(false) });

    const handle = createSampleOrSynthRenderer(loader)(request('combat.hit', context));

    expect(handle?.cueId).toBe('combat.hit');
    expect(counts.oscillators).toBeGreaterThan(0);
    expect(counts.starts).toBeGreaterThan(0);
    handle?.end();
    expect(counts.stops).toBeGreaterThan(0);
  });
});

describe('playProceduralCue', () => {
  it('produces a distinct, stoppable voice for every committed cue', () => {
    for (const cueId of CUE_IDS) {
      const { context, counts } = createContextStub();
      const handle = playProceduralCue(context, cueId, context.destination, 0.7);

      expect(handle.cueId, cueId).toBe(cueId);
      expect(counts.oscillators + counts.bufferSources, cueId).toBeGreaterThan(0);
      expect(counts.starts, cueId).toBeGreaterThan(0);
      handle.end();
      handle.end();
      expect(counts.stops, cueId).toBeGreaterThan(0);
    }
  });

  it('supports an unknown cue without throwing', () => {
    const { context } = createContextStub();
    expect(() => playProceduralCue(context, 'unknown.cue', context.destination, 1)).not.toThrow();
  });
});

describe('renderer completion callbacks', () => {
  it('notifies once when a cached sample finishes and ignores a later manual stop', async () => {
    const { context, sources } = createContextStub();
    const loader = new AudioSampleLoader(manifest, { fetchImpl: async () => response(true) });
    await loader.load('combat.hit', context);
    let ended = 0;
    const handle = createSampleOrSynthRenderer(loader)({
      ...request('combat.hit', context),
      onEnded: () => {
        ended += 1;
      },
    });

    expect(handle).toBeDefined();
    expect(sources).toHaveLength(1);
    expect(sources[0]?.onended).toBeTypeOf('function');
    sources[0]?.onended?.();
    expect(ended).toBe(1);
    handle?.end();
    expect(ended).toBe(1);
  });

  it('completes a procedural voice only when its last source ends', () => {
    const { context, sources } = createContextStub();
    const loader = new AudioSampleLoader(manifest, { fetchImpl: async () => response(false) });
    let ended = 0;
    const handle = createSampleOrSynthRenderer(loader)({
      ...request('combat.hit', context),
      onEnded: () => {
        ended += 1;
      },
    });

    expect(handle).toBeDefined();
    expect(sources.length).toBeGreaterThan(1);
    for (const source of sources.slice(0, -1)) {
      source.onended?.();
      expect(ended).toBe(0);
    }
    sources.at(-1)?.onended?.();
    expect(ended).toBe(1);
    sources.at(-1)?.onended?.();
    expect(ended).toBe(1);
    handle?.end();
    expect(ended).toBe(1);
  });

  it('applies request.gain exactly once in the procedural fallback', () => {
    const { context } = createContextStub();
    const peaks: number[] = [];
    context.createGain = () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: param((value) => peaks.push(value)),
    });
    const { context: gainContext } = createContextStub();
    const loader = new AudioSampleLoader(manifest, { fetchImpl: async () => response(false) });
    const handle = createSampleOrSynthRenderer(loader)({
      cueId: 'combat.hit',
      gainNode: gainContext.createGain(),
      gain: 0.45,
      remote: false,
      context,
      onEnded: () => {},
    });

    expect(peaks[0]).toBeCloseTo(0.34, 6);
    expect(peaks[0]).not.toBeCloseTo(0.34 * 0.45, 6);
    expect(peaks[1]).toBeCloseTo(0.16, 6);
    handle?.end();
  });

  it('releases partial nodes and notifies onEnded when a procedural recipe throws', () => {
    const { context } = createContextStub();
    let created = 0;
    const stopSpy = vi.fn();
    const realCreateOscillator = context.createOscillator.bind(context);
    context.createOscillator = () => {
      created += 1;
      if (created > 1) {
        throw new Error('node factory failed');
      }
      const osc = realCreateOscillator();
      osc.stop = stopSpy;
      return osc;
    };

    let ended = 0;
    const handle = playProceduralCue(
      context,
      'progression.dawn_jingle',
      context.createGain(),
      1,
      () => {
        ended += 1;
      },
    );

    expect(handle).toBeDefined();
    expect(stopSpy).toHaveBeenCalled();
    expect(ended).toBe(1);
  });
});
