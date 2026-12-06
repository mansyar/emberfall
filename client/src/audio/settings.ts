/**
 * Persistent, forgiving audio settings. Storage failures and corrupt data fall
 * back to defaults silently so headless browsers and private mode never log
 * errors (FR-1, NFR-3, AC-1).
 */
import type { AudioSettings } from './types';

export const AUDIO_STORAGE_KEY = 'emberfall.audio.v1';

export const DEFAULT_AUDIO_SETTINGS: Readonly<AudioSettings> = Object.freeze({
  master: 0.8,
  music: 0.55,
  sfx: 0.85,
  ambience: 0.65,
  muted: false,
});

export interface AudioStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function browserAudioStorage(): AudioStorage | undefined {
  try {
    const storage = globalThis.localStorage;
    if (typeof storage?.getItem === 'function' && typeof storage.setItem === 'function') {
      return storage;
    }
    return undefined;
  } catch {
    // SecurityError in private mode or a sandboxed iframe: defaults are enough.
    return undefined;
  }
}

export function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, value));
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  // Narrowed to a non-null object; JSON payloads are string-keyed records.
  return value as Record<string, unknown>;
}

export function loadAudioSettings(storage?: AudioStorage | null): AudioSettings {
  const target = storage === undefined ? browserAudioStorage() : storage;
  if (!target) {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }

  let raw: string | null;
  try {
    raw = target.getItem(AUDIO_STORAGE_KEY);
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
  if (raw === null) {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
  const saved = asRecord(parsed);
  if (!saved) {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }

  return {
    master: clampVolume(saved.master, DEFAULT_AUDIO_SETTINGS.master),
    music: clampVolume(saved.music, DEFAULT_AUDIO_SETTINGS.music),
    sfx: clampVolume(saved.sfx, DEFAULT_AUDIO_SETTINGS.sfx),
    ambience: clampVolume(saved.ambience, DEFAULT_AUDIO_SETTINGS.ambience),
    muted: typeof saved.muted === 'boolean' ? saved.muted : DEFAULT_AUDIO_SETTINGS.muted,
  };
}

export function saveAudioSettings(settings: AudioSettings, storage?: AudioStorage | null): void {
  const target = storage === undefined ? browserAudioStorage() : storage;
  if (!target) {
    return;
  }
  try {
    target.setItem(AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Quota or SecurityError: audio still works for this session (NFR-3).
  }
}
