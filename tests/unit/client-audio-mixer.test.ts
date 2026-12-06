import { describe, expect, it } from 'vitest';

import { getCue } from '../../client/src/audio/cues';
import {
  AudioMixer,
  MAX_NORMAL_SFX_VOICES,
  REMOTE_PLAYER_GAIN,
  type MixerOptions,
} from '../../client/src/audio/mixer';
import { AUDIO_STORAGE_KEY, type AudioStorage } from '../../client/src/audio/settings';
import type {
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  LifecycleEventType,
  LifecycleTarget,
} from '../../client/src/audio/types';

interface MemoryStorage extends AudioStorage {
  read(): string | null;
}

function memoryStorage(initial?: string): MemoryStorage {
  let value: string | null = initial ?? null;
  return {
    getItem: () => value,
    setItem(key, next) {
      if (key !== AUDIO_STORAGE_KEY) {
        throw new Error(`unexpected key ${key}`);
      }
      value = next;
    },
    read: () => value,
  };
}

class FakeParam implements AudioParamLike {
  value = 1;
  readonly targets: Array<{ target: number; at: number; ramp: number }> = [];

  setTargetAtTime(target: number, at: number, ramp: number): void {
    this.value = target;
    this.targets.push({ target, at, ramp });
  }
}

class FakeGain implements GainNodeLike {
  readonly gain = new FakeParam();
  readonly connections: AudioNodeLike[] = [];

  connect(destination: AudioNodeLike): void {
    this.connections.push(destination);
  }

  disconnect(): void {
    this.connections.length = 0;
  }
}

class FakeContext implements AudioContextLike {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  readonly currentTime = 0;
  readonly destination: AudioNodeLike = new FakeGain();
  readonly created: FakeGain[] = [];

  createGain(): FakeGain {
    const node = new FakeGain();
    this.created.push(node);
    return node;
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }

  close?: () => Promise<void> | void;
}

class FakeLifecycle implements LifecycleTarget {
  hidden = false;
  private readonly listeners = new Map<LifecycleEventType, Set<() => void>>();

  addEventListener(type: LifecycleEventType, listener: () => void): void {
    const listeners = this.listeners.get(type) ?? new Set<() => void>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: LifecycleEventType, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  fire(type: LifecycleEventType): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }

  count(type: LifecycleEventType): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

function nodeAt(nodes: FakeGain[], index: number): FakeGain {
  const node = nodes[index];
  if (!node) {
    throw new Error(`missing gain node at index ${index}`);
  }
  return node;
}

interface Harness {
  mixer: AudioMixer;
  context: FakeContext;
  target: FakeLifecycle;
  storage: MemoryStorage;
  creations(): number;
  now(): number;
  advance(ms: number): void;
}

function harness(overrides: Partial<MixerOptions> = {}): Harness {
  let nowMs = 1000;
  let creations = 0;
  const context = new FakeContext();
  const target = new FakeLifecycle();
  const storage = memoryStorage();
  const mixer = new AudioMixer({
    storage,
    createContext: () => {
      creations += 1;
      return context;
    },
    now: () => nowMs,
    autoRestoreDuck: false,
    ...overrides,
  });
  return {
    mixer,
    context,
    target,
    storage,
    creations: () => creations,
    now: () => nowMs,
    advance: (ms) => {
      nowMs += ms;
    },
  };
}

/** ensureContext creates: master, ambience duck, music duck, sfx, ambience, music. */
function unlockWithGestures(h: Harness): void {
  h.mixer.bindLifecycle(h.target);
  h.target.fire('pointerdown');
}

describe('audio mixer lifecycle', () => {
  it('stays locked and creates no context before a gesture', () => {
    const h = harness();
    h.mixer.bindLifecycle(h.target);

    expect(h.mixer.getMixerState()).toMatchObject({
      unlocked: false,
      suspended: true,
      activeVoiceCount: 0,
    });
    expect(h.mixer.playCue('combat.hit')).toBeDefined();
    expect(h.creations()).toBe(0);
  });

  it('unlocks on pointerdown or keydown', () => {
    const pointer = harness();
    unlockWithGestures(pointer);
    expect(pointer.mixer.getMixerState()).toMatchObject({ unlocked: true, suspended: false });
    expect(pointer.creations()).toBe(1);

    const keyboard = harness();
    keyboard.mixer.bindLifecycle(keyboard.target);
    keyboard.target.fire('keydown');
    expect(keyboard.mixer.getMixerState().unlocked).toBe(true);
  });

  it('suspends when hidden and resumes when visible', () => {
    const h = harness();
    unlockWithGestures(h);

    h.target.hidden = true;
    h.target.fire('visibilitychange');
    expect(h.mixer.getMixerState().suspended).toBe(true);
    expect(h.context.state).toBe('suspended');

    h.target.hidden = false;
    h.target.fire('visibilitychange');
    expect(h.mixer.getMixerState().suspended).toBe(false);
    expect(h.context.state).toBe('running');
  });

  it('does not resume a muted mixer when the tab becomes visible', () => {
    const h = harness();
    unlockWithGestures(h);
    h.mixer.setMuted(true);

    h.target.hidden = true;
    h.target.fire('visibilitychange');
    h.target.hidden = false;
    h.target.fire('visibilitychange');

    expect(h.mixer.getMixerState().suspended).toBe(true);
    expect(h.context.state).toBe('suspended');
  });

  it('retries a rejected resume on the next gesture without rebuilding the context', async () => {
    const context = new FakeContext();
    let attempts = 0;
    context.resume = () => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(new Error('autoplay blocked'));
      }
      context.state = 'running';
      return Promise.resolve();
    };
    let creations = 0;
    const target = new FakeLifecycle();
    const mixer = new AudioMixer({
      storage: memoryStorage(),
      createContext: () => {
        creations += 1;
        return context;
      },
      now: () => 1000,
      autoRestoreDuck: false,
    });
    mixer.bindLifecycle(target);

    target.fire('pointerdown');
    await Promise.resolve();
    expect(attempts).toBe(1);
    expect(mixer.getMixerState()).toMatchObject({ unlocked: true, suspended: true });
    expect(creations).toBe(1);

    target.fire('keydown');
    await Promise.resolve();
    expect(attempts).toBe(2);
    expect(context.state).toBe('running');
    expect(mixer.getMixerState().suspended).toBe(false);
    expect(creations).toBe(1);
    mixer.dispose();
  });

  it('rebinds without leaking listeners and tears them all down on dispose', () => {
    const h = harness();
    const first = h.mixer.bindLifecycle(h.target);
    h.mixer.bindLifecycle(h.target);
    expect(h.target.count('pointerdown')).toBe(1);
    expect(h.target.count('keydown')).toBe(1);
    expect(h.target.count('visibilitychange')).toBe(1);

    first();
    h.mixer.bindLifecycle(h.target);
    expect(h.target.count('pointerdown')).toBe(1);

    h.mixer.dispose();
    expect(h.target.count('pointerdown')).toBe(0);
    expect(h.target.count('keydown')).toBe(0);
    expect(h.target.count('visibilitychange')).toBe(0);
    h.target.fire('pointerdown');
    expect(h.creations()).toBe(0);
  });
});

describe('audio bus gains', () => {
  it('ramps a changed volume and persists it', () => {
    const h = harness();
    unlockWithGestures(h);
    const master = nodeAt(h.context.created, 0);

    h.mixer.setVolume('master', 0.4);
    expect(master.gain.targets.at(-1)?.target).toBe(0.4);
    expect(master.gain.targets.at(-1)?.ramp).toBeCloseTo(0.02, 3);
    expect(JSON.parse(h.storage.read() ?? '')).toMatchObject({ master: 0.4 });

    h.mixer.setVolume('master', 5);
    expect(h.mixer.getSettings().master).toBe(1);
  });

  it('mutes the master bus and restores saved settings on a new mixer', () => {
    const h = harness();
    unlockWithGestures(h);

    h.mixer.setMuted(true);
    expect(nodeAt(h.context.created, 0).gain.targets.at(-1)?.target).toBe(0);
    expect(JSON.parse(h.storage.read() ?? '')).toMatchObject({ muted: true });

    const restored = new AudioMixer({ storage: h.storage, createContext: () => undefined });
    expect(restored.getMixerState().muted).toBe(true);
  });
});

describe('co-op SFX voice scheduler', () => {
  it('attenuates remote-player cues to 45% gain', () => {
    const h = harness();
    unlockWithGestures(h);

    h.mixer.playCue('weapon.fire.ember_pistol', { remote: true });
    const remoteGain = nodeAt(h.context.created, 6).gain.value;
    expect(remoteGain).toBeCloseTo(
      getCue('weapon.fire.ember_pistol').baseGain * REMOTE_PLAYER_GAIN,
      6,
    );

    h.advance(1000);
    h.mixer.playCue('combat.hit');
    expect(nodeAt(h.context.created, 7).gain.value).toBeCloseTo(getCue('combat.hit').baseGain, 6);
  });

  it('throttles duplicate cues until their cooldown elapses', () => {
    const h = harness();
    unlockWithGestures(h);
    const cooldownMs = getCue('combat.hit').cooldownMs;

    expect(h.mixer.playCue('combat.hit')).toBeDefined();
    expect(h.mixer.playCue('combat.hit')).toBeUndefined();
    h.advance(cooldownMs);
    expect(h.mixer.playCue('combat.hit')).toBeDefined();
  });

  it('caps normal voices at 16 and frees a slot when a voice ends', () => {
    const h = harness();
    const handles = [];
    for (let index = 0; index < MAX_NORMAL_SFX_VOICES; index += 1) {
      const handle = h.mixer.playCue('combat.hit');
      expect(handle).toBeDefined();
      handles.push(handle);
      h.advance(1000);
    }

    expect(h.mixer.getMixerState().activeVoiceCount).toBe(MAX_NORMAL_SFX_VOICES);
    expect(h.mixer.playCue('combat.hit')).toBeUndefined();

    const first = handles[0];
    if (!first) {
      throw new Error('missing first voice handle');
    }
    first.end();
    expect(h.mixer.getMixerState().activeVoiceCount).toBe(MAX_NORMAL_SFX_VOICES - 1);
    expect(h.mixer.playCue('combat.hit')).toBeDefined();
  });

  it('lets a priority alert bypass the cap, duck backgrounds, and recover', () => {
    const h = harness();
    unlockWithGestures(h);
    for (let index = 0; index < MAX_NORMAL_SFX_VOICES; index += 1) {
      h.mixer.playCue('combat.hit');
      h.advance(1000);
    }

    const priority = getCue('campfire.hit');
    const duck = priority.duck;
    if (!duck) {
      throw new Error('campfire.hit must carry duck settings');
    }
    expect(h.mixer.playCue('campfire.hit')).toBeDefined();
    expect(h.mixer.getMixerState()).toMatchObject({ activeVoiceCount: 17, ducking: true });
    expect(nodeAt(h.context.created, 1).gain.targets.at(-1)?.target).toBe(duck.targetGain);
    expect(nodeAt(h.context.created, 2).gain.targets.at(-1)?.target).toBe(duck.targetGain);

    h.advance(duck.durationMs);
    h.mixer.tick(h.now());
    expect(nodeAt(h.context.created, 1).gain.targets.at(-1)?.target).toBe(1);
    expect(nodeAt(h.context.created, 2).gain.targets.at(-1)?.target).toBe(1);
    expect(h.mixer.getMixerState().ducking).toBe(false);
  });

  it('reports a telemetry snapshot of the full mixer state', () => {
    const h = harness();
    unlockWithGestures(h);
    h.mixer.setVolume('music', 0.25);

    expect(h.mixer.getMixerState()).toEqual({
      unlocked: true,
      suspended: false,
      muted: false,
      volumes: { master: 0.8, sfx: 0.85, ambience: 0.65, music: 0.25 },
      activeVoiceCount: 0,
      ducking: false,
    });
  });

  it('does not wedge a voice slot when a renderer ends synchronously or returns undefined', () => {
    const syncEnd = harness({
      renderVoice: (request) => {
        request.onEnded();
        return { cueId: request.cueId, end: () => {} };
      },
    });
    unlockWithGestures(syncEnd);
    expect(syncEnd.mixer.playCue('combat.hit')).toBeDefined();
    expect(syncEnd.mixer.getMixerState().activeVoiceCount).toBe(0);

    const noHandle = harness({ renderVoice: () => undefined });
    unlockWithGestures(noHandle);
    expect(noHandle.mixer.playCue('combat.hit')).toBeDefined();
    expect(noHandle.mixer.getMixerState().activeVoiceCount).toBe(0);
  });

  it('closes the AudioContext on dispose and ignores close failures', () => {
    let closed = 0;
    const h = harness();
    h.context.close = () => {
      closed += 1;
      return Promise.reject(new Error('already closing'));
    };
    unlockWithGestures(h);
    expect(() => h.mixer.dispose()).not.toThrow();
    expect(closed).toBe(1);
    expect(() => h.mixer.dispose()).not.toThrow();
    expect(closed).toBe(1);
  });
});
