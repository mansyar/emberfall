import { describe, expect, it } from 'vitest';

import type { AmbienceNodeLike } from '../../client/src/audio/ambience';
import type { CueId } from '../../client/src/audio/cues';
import { createAudioEngine, MAX_RECENT_CUES } from '../../client/src/audio/index';
import type { AudioBufferLike } from '../../client/src/audio/loader';
import {
  computeDynamicMix,
  createDynamicMixTargets,
  DAWN_DUCK_GAIN,
  musicDuckFactor,
  resolveMusicState,
} from '../../client/src/audio/mix';
import type {
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  DynamicMixInput,
  GainNodeLike,
  MusicState,
} from '../../client/src/audio/types';

function input(overrides: Partial<DynamicMixInput> = {}): DynamicMixInput {
  return {
    fireHpRatio: 1,
    enemyCount: 0,
    nightNumber: 1,
    musicState: 'night',
    ...overrides,
  };
}

class FakeParam implements AudioParamLike {
  value = 0;
  readonly targets: Array<{ target: number; at: number; ramp: number }> = [];

  setValueAtTime(value: number): void {
    this.value = value;
  }

  linearRampToValueAtTime(value: number): void {
    this.value = value;
  }

  exponentialRampToValueAtTime(value: number): void {
    this.value = value;
  }

  setTargetAtTime(target: number, at: number, ramp: number): void {
    this.value = target;
    this.targets.push({ target, at, ramp });
  }
}

class FakeNode {
  readonly connections: unknown[] = [];

  connect(destination: AmbienceNodeLike | AudioNodeLike | AudioParamLike): void {
    this.connections.push(destination);
  }

  disconnect(): void {
    this.connections.length = 0;
  }
}

class FakeGain extends FakeNode implements GainNodeLike {
  readonly gain = new FakeParam();
}

class FakeBufferSource extends FakeNode {
  buffer: AudioBufferLike | null = null;
  loop = false;
  onended?: (() => void) | null;
  startCount = 0;
  stopCount = 0;

  start(): void {
    this.startCount += 1;
  }

  stop(): void {
    this.stopCount += 1;
  }
}

class FakeOscillator extends FakeNode {
  type = 'sine';
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
  onended?: (() => void) | null;
  startCount = 0;
  stopCount = 0;

  start(): void {
    this.startCount += 1;
  }

  stop(): void {
    this.stopCount += 1;
  }
}

class FakeFilter extends FakeNode {
  type = 'lowpass';
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
}

class FakeBuffer implements AudioBufferLike {
  readonly data: Float32Array;
  readonly duration: number;

  constructor(length: number, sampleRate = 48000) {
    this.data = new Float32Array(length);
    this.duration = length / sampleRate;
  }

  getChannelData(): Float32Array {
    return this.data;
  }
}

class FakeContext implements AudioContextLike {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  readonly currentTime = 0;
  readonly sampleRate = 48000;
  readonly destination: AudioNodeLike = new FakeGain();
  readonly gains: FakeGain[] = [];
  readonly sources: FakeBufferSource[] = [];
  readonly oscillators: FakeOscillator[] = [];

  createGain(): FakeGain {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }

  createBufferSource(): FakeBufferSource {
    const node = new FakeBufferSource();
    this.sources.push(node);
    return node;
  }

  createBiquadFilter(): FakeFilter {
    return new FakeFilter();
  }

  createOscillator(): FakeOscillator {
    const node = new FakeOscillator();
    this.oscillators.push(node);
    return node;
  }

  createBuffer(channels: number, length: number): FakeBuffer {
    return new FakeBuffer(length, this.sampleRate);
  }

  decodeAudioData(): Promise<FakeBuffer> {
    return Promise.resolve(new FakeBuffer(8, this.sampleRate));
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }
}

function withContext(): { engine: ReturnType<typeof createAudioEngine>; context: FakeContext } {
  const context = new FakeContext();
  const engine = createAudioEngine({
    createContext: () => context,
    manifest: { version: 1, packs: [], assets: [] },
    now: () => 0,
  });
  return { engine, context };
}

describe('dynamic mix curves', () => {
  it('writes into a supplied targets object without allocating', () => {
    const out = createDynamicMixTargets();
    const first = computeDynamicMix(input(), out);
    expect(first).toBe(out);
    const before = out.crackle;
    computeDynamicMix(input({ fireHpRatio: 0 }), out);
    expect(out.crackle).toBeLessThan(before);
  });

  it('scales crackle up and wind down as campfire HP rises', () => {
    const low = computeDynamicMix(input({ fireHpRatio: 0.1 }));
    const high = computeDynamicMix(input({ fireHpRatio: 1 }));
    expect(high.crackle).toBeGreaterThan(low.crackle);
    expect(high.wind).toBeLessThan(low.wind);
    expect(low.crackle).toBeGreaterThanOrEqual(0);
    expect(high.wind).toBeLessThanOrEqual(1);
  });

  it('raises the night pulse with enemy count and clamps at the enemy cap', () => {
    const none = computeDynamicMix(input({ enemyCount: 0 }));
    const some = computeDynamicMix(input({ enemyCount: 12 }));
    const capped = computeDynamicMix(input({ enemyCount: 40 }));
    const beyond = computeDynamicMix(input({ enemyCount: 500 }));
    expect(some.nightPulse).toBeGreaterThan(none.nightPulse);
    expect(capped.nightPulse).toBeGreaterThan(some.nightPulse);
    expect(beyond.nightPulse).toBe(capped.nightPulse);
  });

  it('keeps the pulse near zero outside night states', () => {
    const states: MusicState[] = ['lobby', 'dawn', 'victory', 'defeat'];
    for (const state of states) {
      const targets = computeDynamicMix(input({ musicState: state, enemyCount: 40 }));
      expect(targets.nightPulse).toBe(0);
    }
  });

  it('gives Night 10 a warmer pulse floor than a normal night', () => {
    const night = computeDynamicMix(input({ musicState: 'night', enemyCount: 0 }));
    const sunrise = computeDynamicMix(input({ musicState: 'night10', enemyCount: 0 }));
    expect(sunrise.nightPulse).toBeGreaterThan(night.nightPulse);
    expect(sunrise.crackle).toBeGreaterThan(night.crackle);
  });

  it('clamps non-finite and out-of-range inputs safely', () => {
    const targets = computeDynamicMix(
      input({ fireHpRatio: -4, enemyCount: Number.NaN, nightNumber: -1 }),
    );
    expect(Number.isFinite(targets.crackle)).toBe(true);
    expect(Number.isFinite(targets.wind)).toBe(true);
    expect(targets.nightPulse).toBeGreaterThanOrEqual(0);
  });
});

describe('music state and dawn ducking', () => {
  it('resolves Night 10 to the sunrise theme', () => {
    expect(resolveMusicState(10, 'night')).toBe('night10');
    expect(resolveMusicState(11, 'night')).toBe('night10');
    expect(resolveMusicState(9, 'night')).toBe('night');
    expect(resolveMusicState(10, 'dawn')).toBe('dawn');
  });

  it('ducks only the dawn bed', () => {
    expect(musicDuckFactor('dawn')).toBe(DAWN_DUCK_GAIN);
    for (const state of ['lobby', 'night', 'night10', 'victory', 'defeat'] as MusicState[]) {
      expect(musicDuckFactor(state)).toBe(1);
    }
  });
});

describe('AudioEngine facade', () => {
  it('stays safe and inert with no AudioContext', () => {
    const engine = createAudioEngine({ createContext: () => undefined, now: () => 1 });
    expect(() => {
      engine.unlock();
      engine.playCue('combat.hit');
      engine.updateMix(input({ musicState: 'night10', nightNumber: 10, enemyCount: 20 }));
      engine.setMusicState('dawn');
      engine.resetForRun();
      engine.resetToLobby();
    }).not.toThrow();
    const state = engine.getAudioState();
    expect(state.unlocked).toBe(true);
    expect(state.suspended).toBe(true);
    expect(state.musicState).toBe('lobby');
    expect(state.mix.enemyCount).toBe(0);
    engine.dispose();
  });

  it('starts continuous beds on unlock and tracks telemetry', () => {
    const { engine, context } = withContext();
    engine.unlock();
    expect(context.sources).toHaveLength(2);
    expect(context.sources.every((source) => source.startCount === 1)).toBe(true);
    expect(context.oscillators.length).toBe(5);
    expect(engine.getAudioState().unlocked).toBe(true);

    engine.updateMix(input({ fireHpRatio: 0.25, enemyCount: 20, nightNumber: 4 }));
    const state = engine.getAudioState();
    expect(state.mix.fireHpRatio).toBe(0.25);
    expect(state.mix.enemyCount).toBe(20);
    expect(state.mix.nightPulse).toBeGreaterThan(0.4);
    expect(state.musicState).toBe('night');
    engine.dispose();
    expect(context.oscillators.every((oscillator) => oscillator.stopCount === 1)).toBe(true);
  });

  it('records cues in a bounded 50-entry ring buffer', () => {
    let nowMs = 0;
    const engine = createAudioEngine({ createContext: () => undefined, now: () => nowMs });
    for (let index = 0; index < MAX_RECENT_CUES + 5; index += 1) {
      nowMs = index * 1000;
      engine.playCue('combat.hit', { remote: index % 2 === 0 });
    }
    const recent = engine.getAudioState().recentCues;
    expect(recent).toHaveLength(MAX_RECENT_CUES);
    expect(recent[0]?.atMs).toBe(5000);
    expect(recent[MAX_RECENT_CUES - 1]?.atMs).toBe(54000);
    expect(recent[0]?.remote).toBe(false);
    engine.dispose();
  });

  it('triggers the dawn jingle and switches to the sunrise theme', () => {
    let nowMs = 0;
    const engine = createAudioEngine({ createContext: () => undefined, now: () => nowMs });
    engine.setMusicState('dawn');
    engine.updateMix(input({ musicState: 'dawn', nightNumber: 6 }));
    expect(engine.getAudioState().musicState).toBe('dawn');
    expect(engine.getAudioState().recentCues.map((cue) => cue.cueId)).toContain(
      'progression.dawn_jingle',
    );

    engine.updateMix(input({ musicState: 'night10', nightNumber: 10, enemyCount: 10 }));
    expect(engine.getAudioState().musicState).toBe('night10');
    expect(engine.getAudioState().mix.nightPulse).toBeGreaterThan(0.3);
    engine.dispose();
  });

  it('resets to lobby and Night 1 cleanly', () => {
    const engine = createAudioEngine({ createContext: () => undefined });
    engine.updateMix(input({ fireHpRatio: 0.2, enemyCount: 30, nightNumber: 7 }));
    expect(engine.getAudioState().mix.nightPulse).toBeGreaterThan(0);

    engine.resetToLobby();
    expect(engine.getAudioState().musicState).toBe('lobby');
    expect(engine.getAudioState().mix.nightPulse).toBe(0);

    engine.resetForRun();
    const state = engine.getAudioState();
    expect(state.musicState).toBe('night');
    expect(state.mix.enemyCount).toBe(0);
    expect(state.mix.fireHpRatio).toBe(1);
    engine.dispose();
  });

  it('notifies subscribers and maps unknown weapon/ping IDs to defaults', () => {
    let notifications = 0;
    const engine = createAudioEngine({ createContext: () => undefined, now: () => 0 });
    const unsubscribe = engine.subscribe(() => {
      notifications += 1;
    });
    engine.setVolume('music', 0.2);
    engine.toggleMute();
    expect(engine.getAudioState().muted).toBe(true);
    engine.setMuted(false);
    expect(notifications).toBe(3);
    unsubscribe();
    engine.setVolume('sfx', 0.4);
    expect(notifications).toBe(3);

    const cueIds = engine.getAudioState().recentCues.map((cue) => cue.cueId) as CueId[];
    expect(cueIds).toEqual([]);
    engine.playWeaponFire('unknown_weapon');
    engine.playPing('unknown_ping');
    const played = engine.getAudioState().recentCues.map((cue) => cue.cueId);
    expect(played).toEqual(['weapon.fire.ember_pistol', 'ping.help']);
    engine.dispose();
  });

  it('frees synth voices on source end so the 16-voice cap never saturates', () => {
    const context = new FakeContext();
    let nowMs = 0;
    const engine = createAudioEngine({
      createContext: () => context,
      manifest: { version: 1, packs: [], assets: [] },
      now: () => nowMs,
    });
    engine.unlock();
    const ambientSources = context.sources.length;
    const ambientOscillators = context.oscillators.length;

    for (let index = 0; index < 20; index += 1) {
      nowMs += 5000;
      expect(engine.playCue('combat.hit'), `cue ${index}`).toBeDefined();
      for (const source of context.sources.slice(ambientSources)) source.onended?.();
      for (const oscillator of context.oscillators.slice(ambientOscillators)) {
        oscillator.onended?.();
      }
      expect(engine.getAudioState().activeVoiceCount).toBe(0);
    }
    expect(engine.getAudioState().recentCues).toHaveLength(20);
    engine.dispose();
  });

  it('omits throttled and capped cues from recent-cue telemetry', () => {
    let nowMs = 0;
    const throttled = createAudioEngine({ createContext: () => undefined, now: () => nowMs });
    expect(throttled.playCue('combat.hit')).toBeDefined();
    expect(throttled.playCue('combat.hit')).toBeUndefined();
    expect(throttled.getAudioState().recentCues).toHaveLength(1);
    throttled.dispose();

    const context = new FakeContext();
    const capped = createAudioEngine({
      createContext: () => context,
      manifest: { version: 1, packs: [], assets: [] },
      now: () => nowMs,
    });
    capped.unlock();
    for (let index = 0; index < 16; index += 1) {
      nowMs += 5000;
      expect(capped.playCue('combat.hit')).toBeDefined();
    }
    nowMs += 5000;
    expect(capped.playCue('combat.hit')).toBeUndefined();
    expect(capped.getAudioState().recentCues).toHaveLength(16);
    capped.dispose();
  });

  it('keeps pre-unlock cues inert and clears live voices on reset', () => {
    const context = new FakeContext();
    let nowMs = 0;
    const engine = createAudioEngine({
      createContext: () => context,
      manifest: { version: 1, packs: [], assets: [] },
      now: () => nowMs,
    });
    expect(engine.playCue('combat.hit')).toBeDefined();
    expect(engine.getAudioState().activeVoiceCount).toBe(0);

    engine.unlock();
    for (let index = 0; index < 5; index += 1) {
      nowMs += 5000;
      engine.playCue('combat.hit');
    }
    expect(engine.getAudioState().activeVoiceCount).toBe(5);
    engine.resetForRun();
    expect(engine.getAudioState().activeVoiceCount).toBe(0);
    expect(engine.getAudioState().musicState).toBe('night');
    engine.dispose();
  });

  it('cleans up a partially started ambience bed when the wind source throws', () => {
    const context = new FakeContext();
    const createBufferSource = context.createBufferSource.bind(context);
    context.createBufferSource = () => {
      const source = createBufferSource();
      if (context.sources.length === 2) {
        source.start = () => {
          throw new Error('wind start failed');
        };
      }
      return source;
    };
    const engine = createAudioEngine({
      createContext: () => context,
      manifest: { version: 1, packs: [], assets: [] },
      now: () => 0,
    });

    expect(() => engine.unlock()).not.toThrow();
    expect(context.sources).toHaveLength(2);
    expect(context.sources.every((source) => source.stopCount === 1)).toBe(true);
    expect(context.sources.every((source) => source.connections.length === 0)).toBe(true);
    engine.dispose();
  });

  it('skips redundant AudioParam ramps when consecutive updateMix ticks are unchanged', () => {
    const { engine, context } = withContext();
    engine.unlock();
    const steady = input({ fireHpRatio: 0.75, enemyCount: 8, nightNumber: 2 });
    engine.updateMix(steady);
    const gainRampCount = () =>
      context.gains.reduce((sum, node) => sum + node.gain.targets.length, 0);
    const oscRampCount = () =>
      context.oscillators.reduce((sum, node) => sum + node.frequency.targets.length, 0);
    const beforeGains = gainRampCount();
    const beforeOscs = oscRampCount();

    for (let tick = 0; tick < 20; tick += 1) {
      engine.updateMix(steady);
    }

    expect(gainRampCount()).toBe(beforeGains);
    expect(oscRampCount()).toBe(beforeOscs);
    engine.dispose();
  });
});
