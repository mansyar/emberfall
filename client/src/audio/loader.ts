import type { CueId } from './cues';
import { audioFileUrl, type AudioAsset, type AudioManifest } from './manifest';
import type { AudioContextLike } from './types';

/** Small surface of AudioBuffer needed by the sample and synth renderers. */
export interface AudioBufferLike {
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

/** A real AudioContext satisfies this; it is deliberately easy to stub in tests. */
export interface AudioDecodeContext extends AudioContextLike {
  decodeAudioData(data: ArrayBuffer): AudioBufferLike | Promise<AudioBufferLike>;
}

export interface SampleFetchResponse {
  readonly ok: boolean;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type SampleFetch = (url: string) => Promise<SampleFetchResponse>;

export interface AudioLoaderOptions {
  readonly baseUrl?: string;
  readonly fetchImpl?: SampleFetch;
}

export interface AudioLoaderState {
  readonly loadedCount: number;
  readonly failedIds: readonly CueId[];
}

const PRELOAD_CONCURRENCY = 2;

/**
 * Decode-once cache for committed CC0 samples. Missing or undecodable samples are
 * cached as failures and reported to telemetry so the mixer can fall back to the
 * procedural synth instead of retrying a broken fetch on every shot (NFR-3).
 */
export class AudioSampleLoader {
  private readonly assets = new Map<CueId, AudioAsset>();
  private readonly buffers = new Map<string, AudioBufferLike>();
  private readonly inflight = new Map<string, Promise<AudioBufferLike | null>>();
  private readonly failedUrls = new Set<string>();
  private readonly failedCues = new Set<CueId>();
  private readonly baseUrl: string;
  private readonly fetchImpl: SampleFetch;

  constructor(manifest: AudioManifest, options: AudioLoaderOptions = {}) {
    for (const asset of manifest.assets) this.assets.set(asset.id, asset);
    this.baseUrl = options.baseUrl ?? '/audio/';
    this.fetchImpl = options.fetchImpl ?? ((url) => fetch(url));
  }

  /** Returns an already-decoded buffer without triggering any I/O. */
  get(cueId: CueId): AudioBufferLike | null {
    const asset = this.assets.get(cueId);
    if (!asset) return null;
    return this.buffers.get(audioFileUrl(asset.file, this.baseUrl)) ?? null;
  }

  /** Loads and decodes one cue, sharing in-flight work across identical files. */
  async load(
    cueId: CueId,
    context: AudioDecodeContext | undefined,
  ): Promise<AudioBufferLike | null> {
    const asset = this.assets.get(cueId);
    if (!asset || !context) return null;
    return this.loadFile(asset, context, cueId);
  }

  /** Warms the cache with bounded concurrency so room join is not CPU-starved. */
  async preload(context: AudioDecodeContext | undefined): Promise<void> {
    if (!context) return;
    const queue = [...this.assets.values()];
    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < queue.length) {
        const asset = queue[cursor];
        cursor += 1;
        if (!asset) continue;
        await this.loadFile(asset, context, asset.id);
      }
    };
    const workerCount = Math.min(PRELOAD_CONCURRENCY, queue.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }

  getAudioState(): AudioLoaderState {
    return {
      loadedCount: this.buffers.size,
      failedIds: [...this.failedCues].sort(),
    };
  }

  dispose(): void {
    this.buffers.clear();
    this.inflight.clear();
    this.failedUrls.clear();
    this.failedCues.clear();
  }

  private async loadFile(
    asset: AudioAsset,
    context: AudioDecodeContext,
    cueId: CueId,
  ): Promise<AudioBufferLike | null> {
    const url = audioFileUrl(asset.file, this.baseUrl);
    const cached = this.buffers.get(url);
    if (cached) return cached;
    if (this.failedUrls.has(url)) {
      this.failedCues.add(cueId);
      return null;
    }
    const pending = this.inflight.get(url);
    if (pending) {
      const shared = await pending;
      if (!shared) this.failedCues.add(cueId);
      return shared;
    }

    const task = (async (): Promise<AudioBufferLike | null> => {
      try {
        const response = await this.fetchImpl(url);
        if (!response.ok) return null;
        const bytes = await response.arrayBuffer();
        const decoded = await context.decodeAudioData(bytes);
        if (!decoded) return null;
        this.buffers.set(url, decoded);
        return decoded;
      } catch {
        // NFR-3: a failed sample must be silent here; synth.ts owns the fallback.
        return null;
      }
    })().finally(() => {
      this.inflight.delete(url);
    });
    this.inflight.set(url, task);

    const buffer = await task;
    if (!buffer) {
      this.failedUrls.add(url);
      this.failedCues.add(cueId);
    }
    return buffer;
  }
}
