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

/**
 * Remappable keyboard actions (FR-9). Everything else stays fixed forever:
 * Escape (menu/pause), mouse fire, dawn keys 1/2/3, and the dev-console
 * backtick. Each action carries one or more normalized `KeyboardEvent.key`
 * values; the defaults reproduce the pre-remap behaviour exactly (WASD plus
 * the arrow keys for movement).
 */
export const BINDABLE_ACTIONS = [
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
  'dash',
  'interact',
  'helpPing',
] as const;

export type BindableAction = (typeof BINDABLE_ACTIONS)[number];

export type KeyBindings = Record<BindableAction, readonly string[]>;

export const DEFAULT_BINDINGS: Readonly<KeyBindings> = Object.freeze({
  moveUp: Object.freeze(['w', 'ArrowUp']),
  moveDown: Object.freeze(['s', 'ArrowDown']),
  moveLeft: Object.freeze(['a', 'ArrowLeft']),
  moveRight: Object.freeze(['d', 'ArrowRight']),
  dash: Object.freeze([' ']),
  interact: Object.freeze(['e']),
  helpPing: Object.freeze(['q']),
});

/**
 * Fixed keys that stay hard-wired forever (FR-9): the dawn card digits and
 * the dev-console backtick. Refusing them here — the one layer every bind
 * path (capture, healing, stored records) passes through — keeps them
 * unbindable. The dawn digit handler (`ui/dawn.ts`) and the dev-console
 * backtick listener (`dev/dom-view.ts`) read raw `KeyboardEvent.key` values
 * and never call this function, so they are unaffected.
 */
const RESERVED_BINDING_KEYS: ReadonlySet<string> = new Set(['1', '2', '3', '`']);

/**
 * Canonical form of a `KeyboardEvent.key` value for storage and matching:
 * `Spacebar` becomes a space, single characters are lowercased (so `W` and
 * `w` are the same binding), and named keys keep their spelling. Escape is
 * the fixed cancel/menu key and can never be bound, nor can the reserved
 * dawn/dev keys (`1`, `2`, `3`, backtick); `Unidentified`, empty, and
 * whitespace-bearing values are not bindable either. Returns null when the
 * value cannot be bound.
 */
export function normalizeBindingKey(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  if (value === 'Spacebar') {
    return ' ';
  }
  if (
    value === 'Escape' ||
    value === 'Unidentified' ||
    value === '' ||
    RESERVED_BINDING_KEYS.has(value)
  ) {
    return null;
  }
  if (value.length === 1) {
    return value.toLowerCase();
  }
  if (/\s/.test(value) || value.length > 32) {
    return null;
  }
  return value;
}

function copyBindings(bindings: KeyBindings): KeyBindings {
  return {
    moveUp: [...bindings.moveUp],
    moveDown: [...bindings.moveDown],
    moveLeft: [...bindings.moveLeft],
    moveRight: [...bindings.moveRight],
    dash: [...bindings.dash],
    interact: [...bindings.interact],
    helpPing: [...bindings.helpPing],
  };
}

/**
 * Heal any stored/unknown bindings shape into a complete record, per action:
 * corrupt entries fall back to that action's default while valid siblings
 * survive. A key claimed by an earlier action is dropped from later ones
 * (which then fall back to their unclaimed defaults), so a healed record
 * never binds one key to two actions. In the pathological case where an
 * earlier action claims every default of a later one, the later action is
 * left unbound (empty) rather than duplicating a key — the player can
 * rebind it from the panel. A bare string is forgiven as a one-key list.
 */
export function healBindings(value: unknown): KeyBindings {
  const record = asRecord(value);
  const healed = copyBindings(DEFAULT_BINDINGS);
  if (record === null) {
    return healed;
  }
  const claimed = new Set<string>();
  for (const action of BINDABLE_ACTIONS) {
    const raw = record[action];
    const candidates: unknown[] = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw : [];
    const seen = new Set<string>();
    const keys: string[] = [];
    for (const candidate of candidates) {
      const normalized = normalizeBindingKey(candidate);
      if (normalized === null || seen.has(normalized) || claimed.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      keys.push(normalized);
    }
    if (keys.length === 0) {
      // Fall back to this action's defaults that nobody else claimed. If an
      // earlier action claimed them all (corrupt storage only), the action
      // stays unbound instead of duplicating a claimed key: the healed
      // record keeps the no-duplicate guarantee, and gameplay dispatch
      // (first-claim in record order) can never contradict the panel.
      const defaults = DEFAULT_BINDINGS[action].filter((key) => !claimed.has(key));
      keys.push(...defaults);
    }
    healed[action] = keys;
    for (const key of keys) {
      claimed.add(key);
    }
  }
  return healed;
}

/** Player-facing name for one normalized binding key. */
export function formatBindingKey(key: string): string {
  switch (key) {
    case ' ':
      return 'Space';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    default:
      return key.length === 1 ? key.toUpperCase() : key;
  }
}

/** All bound keys for one action, display-ready: `W, ↑`. */
export function formatBindingKeys(keys: readonly string[]): string {
  return keys.map(formatBindingKey).join(', ');
}

/** The HUD controls-hint line rendered from the current bindings (FR-9). */
export function formatControlsHint(bindings: unknown): string {
  const healed = healBindings(bindings);
  const move = (action: BindableAction): string => formatBindingKeys(healed[action]);
  return (
    `${move('moveUp')} / ${move('moveDown')} / ${move('moveLeft')} / ${move('moveRight')} move · ` +
    `mouse aim · hold LMB fire · ${formatBindingKeys(healed.dash)} dash · ` +
    `${formatBindingKeys(healed.interact)} interact · ${formatBindingKeys(healed.helpPing)} help ping`
  );
}

export type BindKeyResult =
  | { readonly status: 'bound'; readonly bindings: KeyBindings }
  | { readonly status: 'conflict'; readonly conflictWith: BindableAction }
  | { readonly status: 'refused' };

/**
 * Try to bind one pressed key to an action, replacing that action's keys.
 * A key already bound to another remappable action is a conflict (the old
 * bindings are kept); Escape, the reserved dawn/dev keys, and other
 * unbindable values are refused.
 */
export function applyBinding(
  bindings: unknown,
  action: BindableAction,
  rawKey: unknown,
): BindKeyResult {
  const key = normalizeBindingKey(rawKey);
  if (key === null) {
    return { status: 'refused' };
  }
  const healed = healBindings(bindings);
  for (const other of BINDABLE_ACTIONS) {
    if (other !== action && healed[other].includes(key)) {
      return { status: 'conflict', conflictWith: other };
    }
  }
  const next = copyBindings(healed);
  next[action] = [key];
  return { status: 'bound', bindings: next };
}

export interface GameSettings {
  /** Screen-shake intensity as a percentage 0..100; 0 disables shake. */
  shakePercent: number;
  /** DOM UI scale multiplier. */
  uiScale: UiScale;
  /** High-contrast enemy outline variant; off renders exactly as before. */
  highContrastOutlines: boolean;
  /** Mirror of the authoritative audio settings (see header). */
  volume: AudioSettings;
  /** Remappable keyboard bindings (FR-9), keyed by action. */
  bindings: KeyBindings;
}

export type SettingsStorage = AudioStorage;

export const DEFAULT_SETTINGS: Readonly<GameSettings> = Object.freeze({
  shakePercent: 100,
  uiScale: 1,
  highContrastOutlines: false,
  volume: DEFAULT_AUDIO_SETTINGS,
  bindings: DEFAULT_BINDINGS,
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
      bindings: healBindings(null),
    };
  }
  return {
    shakePercent: healShakePercent(record.shakePercent),
    uiScale: healUiScale(record.uiScale),
    highContrastOutlines: record.highContrastOutlines === true,
    volume: healAudioVolume(record.volume),
    bindings: healBindings(record.bindings),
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

function bindingsEqual(a: KeyBindings, b: KeyBindings): boolean {
  return BINDABLE_ACTIONS.every(
    (action) =>
      a[action].length === b[action].length &&
      a[action].every((key, index) => key === b[action][index]),
  );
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
    a.volume.muted === b.volume.muted &&
    bindingsEqual(a.bindings, b.bindings)
  );
}

function copySettings(settings: GameSettings): GameSettings {
  return {
    ...settings,
    volume: copyAudioSettings(settings.volume),
    bindings: copyBindings(settings.bindings),
  };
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
    if ('bindings' in patch && patch.bindings !== undefined) {
      next.bindings = healBindings(patch.bindings);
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
