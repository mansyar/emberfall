/**
 * Unified audio facade. Composes the mixer, sample loader, ambience and music
 * beds, and exposes the small API consumed by gameplay (Phase 4) and the volume
 * UI (Phase 5). Every method is a safe no-op before unlock or in a headless
 * browser (FR-2, NFR-3, NFR-4).
 */
import { type AmbienceContextLike, type AmbienceNodeLike, AmbienceController } from './ambience';
import { resolvePingCue, resolveWeaponFireCue, type CueId } from './cues';
import { type AudioDecodeContext, AudioSampleLoader, type SampleFetch } from './loader';
import { type AudioManifest, loadAudioManifest, type ManifestFetch } from './manifest';
import { computeDynamicMix, createDynamicMixTargets, musicDuckFactor } from './mix';
import { AudioMixer, type MixerOptions } from './mixer';
import { type MusicContextLike, type MusicNodeLike, MusicController } from './music';
import type { AudioStorage } from './settings';
import { createSampleOrSynthRenderer } from './synth';
import type {
  AudioBusId,
  AudioContextLike,
  AudioSettings,
  DynamicMixInput,
  DynamicMixTargets,
  LifecycleTarget,
  MusicState,
  PlayCueOptions,
  VoiceHandle,
} from './types';

export const MAX_RECENT_CUES = 50;

const EMPTY_MANIFEST: AudioManifest = { version: 1, packs: [], assets: [] };

export interface RecentCue {
  readonly cueId: CueId;
  readonly atMs: number;
  readonly remote: boolean;
}

export interface AudioMixTelemetry {
  fireHpRatio: number;
  enemyCount: number;
  crackle: number;
  wind: number;
  nightPulse: number;
}

export interface AudioTelemetryState {
  unlocked: boolean;
  suspended: boolean;
  muted: boolean;
  volumes: Readonly<Record<AudioBusId, number>>;
  activeVoiceCount: number;
  ducking: boolean;
  musicState: MusicState;
  mix: AudioMixTelemetry;
  loadedSampleCount: number;
  failedSampleIds: readonly CueId[];
  recentCues: readonly RecentCue[];
}

export interface AudioEngineOptions {
  readonly storage?: AudioStorage | null;
  readonly createContext?: () => AudioContextLike | undefined;
  readonly now?: () => number;
  readonly fetchImpl?: SampleFetch;
  readonly manifestFetch?: ManifestFetch;
  readonly baseUrl?: string;
  /** Pre-supplied manifest skips the lazy fetch; useful for offline tests. */
  readonly manifest?: AudioManifest;
  readonly autoRestoreDuck?: boolean;
}

export class AudioEngine {
  private readonly now: () => number;
  private readonly manifest: AudioManifest | undefined;
  private readonly manifestFetch: ManifestFetch | undefined;
  private readonly baseUrl: string | undefined;
  private readonly fetchImpl: SampleFetch | undefined;

  private loader: AudioSampleLoader;
  private renderer: ReturnType<typeof createSampleOrSynthRenderer>;
  private readonly mixer: AudioMixer;
  private ambience: AmbienceController | undefined;
  private music: MusicController | undefined;

  private readonly targets: DynamicMixTargets = createDynamicMixTargets();
  private readonly mixState: AudioMixTelemetry = {
    fireHpRatio: 1,
    enemyCount: 0,
    crackle: 0,
    wind: 0,
    nightPulse: 0,
  };
  private readonly recentCues: RecentCue[] = [];
  private readonly listeners = new Set<() => void>();

  private musicState: MusicState = 'lobby';
  private manifestPromise: Promise<void> | undefined;
  private disposed = false;

  constructor(options: AudioEngineOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.manifest = options.manifest;
    this.manifestFetch = options.manifestFetch;
    this.baseUrl = options.baseUrl;
    this.fetchImpl = options.fetchImpl;

    this.loader = new AudioSampleLoader(this.manifest ?? EMPTY_MANIFEST, {
      baseUrl: this.baseUrl,
      fetchImpl: this.fetchImpl,
    });
    this.renderer = createSampleOrSynthRenderer(this.loader);

    const mixerOptions: MixerOptions = {
      storage: options.storage,
      createContext: options.createContext,
      now: this.now,
      autoRestoreDuck: options.autoRestoreDuck,
      // Stable wrapper: the renderer is swapped once the lazy manifest loads.
      renderVoice: (request) => this.renderer(request),
      onContextReady: (context) => this.onContextReady(context),
    };
    this.mixer = new AudioMixer(mixerOptions);
    computeDynamicMix(
      {
        fireHpRatio: 1,
        enemyCount: 0,
        nightNumber: 1,
        musicState: 'lobby',
      },
      this.targets,
    );
    this.copyMixScalars();
  }

  getSettings(): AudioSettings {
    return this.mixer.getSettings();
  }

  setVolume(bus: AudioBusId, volume: number): void {
    this.mixer.setVolume(bus, volume);
    this.notify();
  }

  setMuted(muted: boolean): void {
    this.mixer.setMuted(muted);
    this.notify();
  }

  toggleMute(): void {
    this.setMuted(!this.mixer.getSettings().muted);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  unlock(): void {
    this.mixer.unlock();
  }

  bindLifecycle(target?: LifecycleTarget): () => void {
    return this.mixer.bindLifecycle(target);
  }

  setHidden(hidden: boolean): void {
    this.mixer.setHidden(hidden);
    this.notify();
  }

  playCue(cueId: CueId, options: PlayCueOptions = {}): VoiceHandle | undefined {
    if (this.disposed) return undefined;
    const handle = this.mixer.playCue(cueId, options);
    if (handle === undefined) return undefined;
    if (this.recentCues.length >= MAX_RECENT_CUES) {
      this.recentCues.shift();
    }
    this.recentCues.push({ cueId, atMs: this.now(), remote: options.remote === true });
    return handle;
  }

  playWeaponFire(weaponId: string, options?: PlayCueOptions): VoiceHandle | undefined {
    return this.playCue(resolveWeaponFireCue(weaponId), options);
  }

  playPing(pingId: string, options?: PlayCueOptions): VoiceHandle | undefined {
    return this.playCue(resolvePingCue(pingId), options);
  }

  setMusicState(state: MusicState): void {
    if (this.disposed || this.musicState === state) return;
    this.transitionMusic(state);
    this.applyDuck();
    this.notify();
  }

  updateMix(input: DynamicMixInput): void {
    if (this.disposed) return;
    this.mixer.tick(this.now());
    if (this.musicState !== input.musicState) {
      this.transitionMusic(input.musicState);
    }
    computeDynamicMix(input, this.targets);
    this.mixState.fireHpRatio = input.fireHpRatio;
    this.mixState.enemyCount = input.enemyCount;
    this.copyMixScalars();
    this.ambience?.update(this.targets);
    this.music?.update(this.targets, input.fireHpRatio, musicDuckFactor(this.musicState));
  }

  /** Room leave / lobby return: calm bed, cozy baseline, no night pulse. */
  resetToLobby(): void {
    if (this.disposed) return;
    this.mixer.stopActiveVoices();
    this.setMusicState('lobby');
    this.updateMix({
      fireHpRatio: 1,
      enemyCount: 0,
      nightNumber: 1,
      musicState: 'lobby',
    });
  }

  /** Run restart: Night 1 bed with a fresh, undamaged campfire. */
  resetForRun(): void {
    if (this.disposed) return;
    this.mixer.stopActiveVoices();
    this.setMusicState('night');
    this.updateMix({
      fireHpRatio: 1,
      enemyCount: 0,
      nightNumber: 1,
      musicState: 'night',
    });
  }

  getAudioState(): AudioTelemetryState {
    const mixerState = this.mixer.getMixerState();
    const loaderState = this.loader.getAudioState();
    return {
      unlocked: mixerState.unlocked,
      suspended: mixerState.suspended,
      muted: mixerState.muted,
      volumes: { ...mixerState.volumes },
      activeVoiceCount: mixerState.activeVoiceCount,
      ducking: mixerState.ducking,
      musicState: this.musicState,
      mix: { ...this.mixState },
      loadedSampleCount: loaderState.loadedCount,
      failedSampleIds: [...loaderState.failedIds],
      recentCues: this.recentCues.slice(),
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ambience?.dispose();
    this.music?.dispose();
    this.loader.dispose();
    this.mixer.dispose();
    this.listeners.clear();
    this.recentCues.length = 0;
    this.ambience = undefined;
    this.music = undefined;
  }

  private onContextReady(context: AudioContextLike): void {
    if (this.disposed) return;
    // A real AudioContext has the full node factories; these casts narrow only
    // the structural surface each bed needs (no runtime behaviour is changed).
    const ambienceContext = context as unknown as AmbienceContextLike;
    const musicContext = context as unknown as MusicContextLike;
    const ambienceDestination = this.mixer.getBusNode('ambience') as unknown as
      AmbienceNodeLike | undefined;
    const musicDestination = this.mixer.getBusNode('music') as unknown as MusicNodeLike | undefined;

    this.ambience = new AmbienceController(ambienceContext, ambienceDestination);
    this.music = new MusicController(musicContext, musicDestination, {
      onJingle: (cueId) => {
        this.playCue(cueId);
      },
    });
    this.ambience.update(this.targets);
    this.music.setState(this.musicState);
    this.music.update(this.targets, this.mixState.fireHpRatio, musicDuckFactor(this.musicState));
    this.ambience.start();
    this.music.start();
    this.notify();
    void this.ensureManifestLoaded(context);
  }

  private ensureManifestLoaded(context: AudioContextLike): Promise<void> {
    if (this.manifestPromise) return this.manifestPromise;
    this.manifestPromise = (async () => {
      if (this.disposed) return;
      try {
        const manifest = this.manifest ?? (await loadAudioManifest(this.manifestFetch));
        if (this.disposed) return;
        const loader = new AudioSampleLoader(manifest, {
          baseUrl: this.baseUrl,
          fetchImpl: this.fetchImpl,
        });
        this.loader.dispose();
        this.loader = loader;
        this.renderer = createSampleOrSynthRenderer(loader);
        await loader.preload(context as unknown as AudioDecodeContext);
      } catch {
        // NFR-3: manifest/I/O failure keeps the procedural fallback active.
      }
    })();
    return this.manifestPromise;
  }

  /** Jingle transitions still happen headlessly, before any context exists. */
  private transitionMusic(state: MusicState): void {
    this.musicState = state;
    if (this.music) {
      this.music.setState(state);
      return;
    }
    switch (state) {
      case 'dawn':
        this.playCue('progression.dawn_jingle');
        break;
      case 'victory':
        this.playCue('progression.victory');
        break;
      case 'defeat':
        this.playCue('progression.defeat');
        break;
      default:
        break;
    }
  }

  private applyDuck(): void {
    this.music?.update(this.targets, this.mixState.fireHpRatio, musicDuckFactor(this.musicState));
  }

  private copyMixScalars(): void {
    this.mixState.crackle = this.targets.crackle;
    this.mixState.wind = this.targets.wind;
    this.mixState.nightPulse = this.targets.nightPulse;
  }

  private notify(): void {
    if (this.disposed) return;
    for (const listener of this.listeners) listener();
  }
}

export function createAudioEngine(options: AudioEngineOptions = {}): AudioEngine {
  return new AudioEngine(options);
}
