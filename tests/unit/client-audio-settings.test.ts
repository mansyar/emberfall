import { describe, expect, it } from 'vitest';

import {
  AUDIO_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  clampVolume,
  loadAudioSettings,
  saveAudioSettings,
  type AudioStorage,
} from '../../client/src/audio/settings';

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

function throwingStorage(): AudioStorage {
  return {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('SecurityError');
    },
  };
}

describe('audio settings defaults', () => {
  it('ships the agreed mixer levels and mute state', () => {
    expect(DEFAULT_AUDIO_SETTINGS.master).toBe(0.8);
    expect(DEFAULT_AUDIO_SETTINGS.music).toBe(0.55);
    expect(DEFAULT_AUDIO_SETTINGS.sfx).toBe(0.85);
    expect(DEFAULT_AUDIO_SETTINGS.ambience).toBe(0.65);
    expect(DEFAULT_AUDIO_SETTINGS.muted).toBe(false);
    expect(Object.isFrozen(DEFAULT_AUDIO_SETTINGS)).toBe(true);
  });

  it('clamps numbers and rejects non-finite values', () => {
    expect(clampVolume(0.42, 0.8)).toBe(0.42);
    expect(clampVolume(-1, 0.8)).toBe(0);
    expect(clampVolume(3, 0.8)).toBe(1);
    expect(clampVolume(Number.NaN, 0.8)).toBe(0.8);
    expect(clampVolume('0.5', 0.8)).toBe(0.8);
  });
});

describe('audio settings persistence', () => {
  it('uses defaults when there is no saved record', () => {
    expect(loadAudioSettings(memoryStorage())).toEqual({ ...DEFAULT_AUDIO_SETTINGS });
    expect(loadAudioSettings(null)).toEqual({ ...DEFAULT_AUDIO_SETTINGS });
  });

  it('restores a complete valid record', () => {
    const saved = { master: 0.3, music: 0.9, sfx: 0.1, ambience: 0.5, muted: true };
    expect(loadAudioSettings(memoryStorage(JSON.stringify(saved)))).toEqual(saved);
  });

  it('defaults missing fields but clamps and validates the ones present', () => {
    const saved = { master: 1.4, sfx: -0.2, music: '0.5', ambience: null, muted: 'yes' };
    expect(loadAudioSettings(memoryStorage(JSON.stringify(saved)))).toEqual({
      master: 1,
      music: 0.55,
      sfx: 0,
      ambience: 0.65,
      muted: false,
    });
  });

  it('falls back silently on corrupt JSON or a non-object payload', () => {
    for (const raw of ['{not json', 'null', '[]', '"audio"', '42']) {
      expect(loadAudioSettings(memoryStorage(raw))).toEqual({ ...DEFAULT_AUDIO_SETTINGS });
    }
  });

  it('survives blocked storage without throwing', () => {
    const storage = throwingStorage();
    expect(loadAudioSettings(storage)).toEqual({ ...DEFAULT_AUDIO_SETTINGS });
    expect(() => saveAudioSettings({ ...DEFAULT_AUDIO_SETTINGS }, storage)).not.toThrow();
  });

  it('writes the versioned key and round-trips through save/load', () => {
    const storage = memoryStorage();
    const settings = { master: 0.2, music: 0.4, sfx: 0.6, ambience: 0.8, muted: true };
    saveAudioSettings(settings, storage);

    expect(JSON.parse(storage.read() ?? '')).toEqual(settings);
    expect(loadAudioSettings(storage)).toEqual(settings);
  });
});
