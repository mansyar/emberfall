import { clampVolume, DEFAULT_AUDIO_SETTINGS, type AudioStorage } from '../audio/settings';
import type { AudioSettings } from '../audio/types';

/**
 * Player settings store (FR-7).
 *
 * Forgiving localStorage persistence mirroring the audio settings pattern:
 * corrupt JSON, unknown fields, wrong types, and older shapes heal per-field
 * to defaults. Load never throws and never discards unrelated valid fields.
 *
 * Volume is a mirror only: the audio store (`emberfall.audio.v1`) stays the
 * single source of truth for audio. The app syncs the audio engine's settings
 * into this store via {@link SettingsStore.mirrorAudioVolume}; anything that
 * changes volume must go through the audio engine, not this field.
 */

export const SETTINGS_STORAGE_KEY = 'emberfall.settings.v1';

/** The only UI-scale options offered (FR-8): 1x, 1.5x, 2x. */
export type UiScale = 1 | 1.5 | 2;

export const UI_SCALE_OPTIONS: readonly UiScale[] = [1, 1.5, 2];

export interface GameSettings {
  /** Screen-shake intensity as a percentage 0..100; 0 disables shake. */
  shakePercent: number;
  /** DOM UI scale multiplier. */
  uiScale: UiScale;
  /** High-contrast enemy outline variant; off renders exactly as before. */
  highContrastOutlines: boolean;
  /** Mirror of the authoritative audio settings (see header). */
  volume: AudioSettings;
}

export type SettingsStorage = AudioStorage;

export const DEFAULT_SETTINGS: Readonly<GameSettings> = Object.freeze({
  shakePercent: 100,
  uiScale: 1,
  highContrastOutlines: false,
  volume: DEFAULT_AUDIO_SETTINGS,
});

export function browserSettingsStorage(): SettingsStorage | undefined {
  try {
    const storage = window.localStorage;
    const probeKey = `${SETTINGS_STORAGE_KEY}.probe`;
    storage.setItem(probeKey, probeKey);
    storage.removeItem(probeKey);
    return storage;
  } catch {
    return undefined;
  }
}

function resolveStorage(storage?: SettingsStorage | null): SettingsStorage | undefined {
  return storage === undefined ? browserSettingsStorage() : (storage ?? undefined);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function copyAudioSettings(volume: AudioSettings): AudioSettings {
  return { ...volume };
}

/** Heal a shake percentage: non-numbers fall back to the default, then clamp/round. */
export function healShakePercent(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SETTINGS.shakePercent;
  }
  return Math.round(Math.min(100, Math.max(0, value)));
}

/** Heal a UI scale: only the offered options survive; anything else is 1x. */
export function healUiScale(value: unknown): UiScale {
  return value === 1.5 || value === 2 ? value : 1;
}

export function healAudioVolume(value: unknown): AudioSettings {
  const record = asRecord(value);
  const fallback = DEFAULT_AUDIO_SETTINGS;
  if (record === null) {
    return copyAudioSettings(fallback);
  }
  return {
    master: clampVolume(record.master, fallback.master),
    music: clampVolume(record.music, fallback.music),
    sfx: clampVolume(record.sfx, fallback.sfx),
    ambience: clampVolume(record.ambience, fallback.ambience),
    muted: typeof record.muted === 'boolean' ? record.muted : fallback.muted,
  };
}

/** Heal any stored/unknown shape into a complete settings record, per-field. */
export function healSettings(value: unknown): GameSettings {
  const record = asRecord(value);
  if (record === null) {
    return {
      shakePercent: DEFAULT_SETTINGS.shakePercent,
      uiScale: DEFAULT_SETTINGS.uiScale,
      highContrastOutlines: DEFAULT_SETTINGS.highContrastOutlines,
      volume: copyAudioSettings(DEFAULT_SETTINGS.volume),
    };
  }
  return {
    shakePercent: healShakePercent(record.shakePercent),
    uiScale: healUiScale(record.uiScale),
    highContrastOutlines: record.highContrastOutlines === true,
    volume: healAudioVolume(record.volume),
  };
}

export function loadSettings(storage?: SettingsStorage | null): GameSettings {
  const resolved = resolveStorage(storage);
  try {
    const raw = resolved?.getItem(SETTINGS_STORAGE_KEY);
    if (raw === null || raw === undefined) {
      return healSettings(null);
    }
    return healSettings(JSON.parse(raw) as unknown);
  } catch {
    return healSettings(null);
  }
}

export function saveSettings(settings: GameSettings, storage?: SettingsStorage | null): void {
  try {
    resolveStorage(storage)?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(healSettings(settings)));
  } catch {
    // Blocked storage must never break the game; settings are best-effort.
  }
}

/** Map a shake slider percentage to the 0..1 scale applied to trauma shake. */
export function shakeScaleForPercent(percent: unknown): number {
  return healShakePercent(percent) / 100;
}

/** Effective shake scale; OS reduced-motion always forces no shake. */
export function effectiveShakeScale(percent: unknown, reducedMotion: boolean): number {
  return reducedMotion ? 0 : shakeScaleForPercent(percent);
}

export function uiScaleCssValue(scale: unknown): string {
  return String(healUiScale(scale));
}

/** Structural view of the DOM UI root style target for `--ui-scale`. */
export interface UiScaleRoot {
  style?: { setProperty(name: string, value: string): void };
}

/** Apply the UI scale live to the DOM UI root via the `--ui-scale` CSS variable. */
export function applyUiScale(root: UiScaleRoot | null | undefined, scale: unknown): void {
  try {
    root?.style?.setProperty('--ui-scale', uiScaleCssValue(scale));
  } catch {
    // A root without a usable style (test fakes, early boot) is not an error.
  }
}

function settingsEqual(a: GameSettings, b: GameSettings): boolean {
  return (
    a.shakePercent === b.shakePercent &&
    a.uiScale === b.uiScale &&
    a.highContrastOutlines === b.highContrastOutlines &&
    a.volume.master === b.volume.master &&
    a.volume.music === b.volume.music &&
    a.volume.sfx === b.volume.sfx &&
    a.volume.ambience === b.volume.ambience &&
    a.volume.muted === b.volume.muted
  );
}

function copySettings(settings: GameSettings): GameSettings {
  return { ...settings, volume: copyAudioSettings(settings.volume) };
}

export type SettingsListener = (settings: GameSettings) => void;

/**
 * Live settings store: one instance shared by every Settings mount (landing
 * and Esc menu) so all views stay in sync. Callbacks fire only on real change.
 */
export class SettingsStore {
  private current: GameSettings;
  private readonly listeners = new Set<SettingsListener>();
  private readonly storage: SettingsStorage | null | undefined;

  constructor(storage?: SettingsStorage | null) {
    this.storage = storage;
    this.current = loadSettings(storage);
  }

  get(): GameSettings {
    return copySettings(this.current);
  }

  update(patch: Partial<GameSettings>): GameSettings {
    const next: GameSettings = {
      ...this.current,
      volume: copyAudioSettings(this.current.volume),
    };
    if ('shakePercent' in patch) {
      next.shakePercent = healShakePercent(patch.shakePercent);
    }
    if ('uiScale' in patch) {
      next.uiScale = healUiScale(patch.uiScale);
    }
    if ('highContrastOutlines' in patch) {
      next.highContrastOutlines = patch.highContrastOutlines === true;
    }
    if ('volume' in patch && patch.volume !== undefined) {
      next.volume = healAudioVolume(patch.volume);
    }
    this.apply(next);
    return this.get();
  }

  /**
   * Sync the volume mirror from the authoritative audio store. Prefer this
   * over `update({ volume })`: volume changes originate in the audio engine.
   */
  mirrorAudioVolume(volume: AudioSettings): void {
    const next: GameSettings = {
      ...this.current,
      volume: healAudioVolume(volume),
    };
    this.apply(next);
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private apply(next: GameSettings): void {
    if (settingsEqual(this.current, next)) {
      return;
    }
    this.current = copySettings(next);
    saveSettings(this.current, this.storage);
    for (const listener of Array.from(this.listeners)) {
      listener(copySettings(this.current));
    }
  }
}
