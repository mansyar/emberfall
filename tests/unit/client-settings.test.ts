import { SHADE } from '@emberfall/content';
import { describe, expect, it } from 'vitest';

import type { AudioBusId, AudioSettings } from '../../client/src/audio/types';
import { shakeOffset } from '../../client/src/game/feedback.ts';
import {
  enemyOutlineSpec,
  HIGH_CONTRAST_OUTLINE_COLOR,
  HIGH_CONTRAST_OUTLINE_WIDTH_PX,
} from '../../client/src/render/actors';
import { EnemyVisual } from '../../client/src/render/fx';
import { ScreenShake } from '../../client/src/render/vfx';
import {
  applyUiScale,
  DEFAULT_BINDINGS,
  DEFAULT_SETTINGS,
  effectiveShakeScale,
  healSettings,
  loadSettings,
  saveSettings,
  SettingsStore,
  shakeScaleForPercent,
  uiScaleCssValue,
  type SettingsStorage,
} from '../../client/src/settings/settings';
import type { AudioControlTarget } from '../../client/src/ui/audio-controls';
import { SettingsPanel, type SettingsPanelElements } from '../../client/src/ui/settings';

const DEFAULT_AUDIO: AudioSettings = {
  master: 0.8,
  music: 0.55,
  sfx: 0.85,
  ambience: 0.65,
  muted: false,
};

interface MemorySettingsStorage extends SettingsStorage {
  read(): string | null;
}

function memoryStorage(initial?: string): MemorySettingsStorage {
  let value: string | null = initial ?? null;
  return {
    getItem: () => value,
    setItem: (_key, next) => {
      value = next;
    },
    read: () => value,
  };
}

function throwingStorage(): SettingsStorage {
  return {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('SecurityError');
    },
  };
}

describe('settings defaults', () => {
  it('ships full shake, 1x UI scale, and outlines off', () => {
    expect(DEFAULT_SETTINGS.shakePercent).toBe(100);
    expect(DEFAULT_SETTINGS.uiScale).toBe(1);
    expect(DEFAULT_SETTINGS.highContrastOutlines).toBe(false);
    expect(DEFAULT_SETTINGS.volume).toEqual(DEFAULT_AUDIO);
    expect(loadSettings(null)).toEqual({
      shakePercent: 100,
      uiScale: 1,
      highContrastOutlines: false,
      volume: { ...DEFAULT_AUDIO },
      bindings: DEFAULT_BINDINGS,
    });
  });
});

describe('settings persistence', () => {
  it('round-trips a complete valid record through save/load', () => {
    const storage = memoryStorage();
    const settings = {
      shakePercent: 40,
      uiScale: 1.5 as const,
      highContrastOutlines: true,
      volume: { master: 0.2, music: 0.4, sfx: 0.6, ambience: 0.8, muted: true },
      bindings: { ...DEFAULT_BINDINGS, dash: ['k'] },
    };
    saveSettings(settings, storage);

    expect(JSON.parse(storage.read() ?? '')).toEqual(settings);
    expect(loadSettings(storage)).toEqual(settings);
  });

  it('heals per-field: valid fields survive corrupt siblings', () => {
    const raw = JSON.stringify({
      shakePercent: 25,
      uiScale: 1.25,
      highContrastOutlines: 'yes',
      volume: { master: 2, sfx: -1, music: 'loud' },
      unknownField: 'ignored',
    });

    expect(loadSettings(memoryStorage(raw))).toEqual({
      shakePercent: 25,
      uiScale: 1,
      highContrastOutlines: false,
      volume: { master: 1, music: 0.55, sfx: 0, ambience: 0.65, muted: false },
      bindings: DEFAULT_BINDINGS,
    });
  });

  it('heals older shapes with missing fields to defaults', () => {
    const raw = JSON.stringify({ shakePercent: 0 });

    expect(loadSettings(memoryStorage(raw))).toEqual({
      shakePercent: 0,
      uiScale: 1,
      highContrastOutlines: false,
      volume: { ...DEFAULT_AUDIO },
      bindings: DEFAULT_BINDINGS,
    });
    expect(healSettings({ volume: 0.5 })).toEqual({
      shakePercent: 100,
      uiScale: 1,
      highContrastOutlines: false,
      volume: { ...DEFAULT_AUDIO },
      bindings: DEFAULT_BINDINGS,
    });
  });

  it('clamps shake percent and rejects non-numbers', () => {
    expect(healSettings({ shakePercent: -20 }).shakePercent).toBe(0);
    expect(healSettings({ shakePercent: 250 }).shakePercent).toBe(100);
    expect(healSettings({ shakePercent: '50' }).shakePercent).toBe(100);
    expect(healSettings({ shakePercent: Number.NaN }).shakePercent).toBe(100);
    expect(healSettings({ shakePercent: 33.6 }).shakePercent).toBe(34);
  });

  it('falls back to defaults on corrupt JSON or a non-object payload', () => {
    for (const raw of ['{not json', 'null', '[]', '"settings"', '42']) {
      expect(loadSettings(memoryStorage(raw)).shakePercent).toBe(100);
      expect(loadSettings(memoryStorage(raw)).uiScale).toBe(1);
    }
  });

  it('survives blocked storage without throwing', () => {
    const storage = throwingStorage();
    expect(loadSettings(storage).uiScale).toBe(1);
    expect(() =>
      saveSettings({ ...DEFAULT_SETTINGS, volume: { ...DEFAULT_AUDIO } }, storage),
    ).not.toThrow();
  });
});

describe('SettingsStore', () => {
  it('notifies subscribers on change and persists', () => {
    const storage = memoryStorage();
    const store = new SettingsStore(storage);
    const seen: number[] = [];
    const unsubscribe = store.subscribe((next) => seen.push(next.shakePercent));

    store.update({ shakePercent: 10 });
    unsubscribe();
    store.update({ shakePercent: 90 });

    expect(seen).toEqual([10]);
    expect(loadSettings(storage).shakePercent).toBe(90);
  });

  it('does not notify when an update changes nothing', () => {
    const store = new SettingsStore(memoryStorage());
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });

    store.update({ shakePercent: 100, uiScale: 1, highContrastOutlines: false });
    expect(calls).toBe(0);
  });

  it('mirrors the authoritative audio volume', () => {
    const store = new SettingsStore(memoryStorage());
    const seen: AudioSettings[] = [];
    store.subscribe((next) => seen.push({ ...next.volume }));

    store.mirrorAudioVolume({ ...DEFAULT_AUDIO, master: 0.1, muted: true });

    expect(store.get().volume.master).toBe(0.1);
    expect(store.get().volume.muted).toBe(true);
    expect(seen).toEqual([{ ...DEFAULT_AUDIO, master: 0.1, muted: true }]);
  });

  it('returns copies so callers cannot mutate the store', () => {
    const store = new SettingsStore(memoryStorage());
    const snapshot = store.get();
    snapshot.volume.master = 0;
    snapshot.shakePercent = 0;

    expect(store.get().volume.master).toBe(0.8);
    expect(store.get().shakePercent).toBe(100);
  });
});

describe('apply mappings', () => {
  it('maps shake percent to a 0..1 scale, with 0 meaning off', () => {
    expect(shakeScaleForPercent(0)).toBe(0);
    expect(shakeScaleForPercent(50)).toBe(0.5);
    expect(shakeScaleForPercent(100)).toBe(1);
    expect(shakeScaleForPercent(250)).toBe(1);
    expect(shakeScaleForPercent(Number.NaN)).toBe(1);
  });

  it('forces no shake under reduced motion regardless of the slider', () => {
    expect(effectiveShakeScale(100, true)).toBe(0);
    expect(effectiveShakeScale(100, false)).toBe(1);
    expect(effectiveShakeScale(0, false)).toBe(0);
  });

  it('scales the pure shakeOffset amplitude and keeps reduced-motion at zero', () => {
    expect(shakeOffset(1000, 1000, 120, 2, false, 0.5)).toEqual({ x: 0, y: 1 });
    expect(shakeOffset(1000, 1000, 120, 2, false, 0)).toEqual({ x: 0, y: 0 });
    expect(shakeOffset(1000, 1000, 120, 2, true, 1)).toEqual({ x: 0, y: 0 });
    expect(shakeOffset(1000, 1000, 120, 2, false)).toEqual({ x: 0, y: 2 });
  });

  it('scales ScreenShake samples; scale 0 and reduced motion both still it', () => {
    const full = new ScreenShake(false);
    const half = new ScreenShake(false);
    full.addTrauma(1);
    half.addTrauma(1);
    half.setScale(0.5);
    expect(half.scale).toBe(0.5);
    expect(half.sample(1234).y).toBeCloseTo(full.sample(1234).y / 2);

    half.setScale(0);
    expect(half.sample(1234)).toEqual({ x: 0, y: 0 });

    const reduced = new ScreenShake(true);
    reduced.addTrauma(1);
    reduced.setScale(1);
    expect(reduced.sample(1234)).toEqual({ x: 0, y: 0 });
  });

  it('maps UI scale options to CSS variable values', () => {
    expect(uiScaleCssValue(1)).toBe('1');
    expect(uiScaleCssValue(1.5)).toBe('1.5');
    expect(uiScaleCssValue(2)).toBe('2');
    expect(uiScaleCssValue(1.25)).toBe('1');
    expect(uiScaleCssValue('2')).toBe('1');
  });

  it('applies the UI scale to the root element style', () => {
    const properties = new Map<string, string>();
    const root = {
      style: {
        setProperty(name: string, value: string): void {
          properties.set(name, value);
        },
      },
    };

    applyUiScale(root, 1.5);
    expect(properties.get('--ui-scale')).toBe('1.5');
    expect(() => applyUiScale(null, 2)).not.toThrow();
    expect(() => applyUiScale({}, 2)).not.toThrow();
  });
});

describe('high-contrast enemy outlines', () => {
  it('defaults off and only specs an outline when enabled', () => {
    expect(enemyOutlineSpec(false, 12)).toBeNull();
    expect(enemyOutlineSpec(true, 12)).toEqual({
      radiusPx: 14,
      widthPx: HIGH_CONTRAST_OUTLINE_WIDTH_PX,
      color: HIGH_CONTRAST_OUTLINE_COLOR,
    });
  });

  it('toggles on an EnemyVisual without changing the default body', () => {
    const visual = new EnemyVisual(SHADE.kind, SHADE.hp, SHADE.radius);

    expect(visual.hasHighContrastOutline).toBe(false);
    visual.setHighContrastOutline(true);
    expect(visual.hasHighContrastOutline).toBe(true);
    visual.setHighContrastOutline(false);
    expect(visual.hasHighContrastOutline).toBe(false);

    visual.destroy();
  });
});

/** Minimal audio target: the real engine satisfies the same surface. */
class FakeAudio implements AudioControlTarget {
  private settings: AudioSettings = { ...DEFAULT_AUDIO };
  private readonly listeners = new Set<() => void>();

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  setVolume(bus: AudioBusId, volume: number): void {
    this.settings[bus] = volume;
    this.notify();
  }

  toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  unlock(): void {
    // No-op: unlocking is a browser concern.
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }
}

class FakeSettingsElement {
  hidden: boolean | string = false;
  value = '';
  checked = false;
  textContent: string | null = null;
  readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    let bucket = this.listeners.get(type);
    if (bucket === undefined) {
      bucket = new Set();
      this.listeners.set(type, bucket);
    }
    bucket.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  fire(type: string): void {
    for (const listener of Array.from(this.listeners.get(type) ?? [])) {
      listener();
    }
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  focus(): void {
    // No-op in the fake.
  }
}

function makePanelElements(): {
  elements: SettingsPanelElements;
  toggleButton: FakeSettingsElement;
  creditsToggle: FakeSettingsElement;
  shake: FakeSettingsElement;
  uiScale: FakeSettingsElement;
  outlines: FakeSettingsElement;
} {
  const audioSlider = (): FakeSettingsElement => new FakeSettingsElement();
  const shake = new FakeSettingsElement();
  const uiScale = new FakeSettingsElement();
  const outlines = new FakeSettingsElement();
  const toggleButton = new FakeSettingsElement();
  const creditsToggle = new FakeSettingsElement();
  const elements: SettingsPanelElements = {
    toggleButton,
    panel: new FakeSettingsElement(),
    shakeSlider: shake,
    shakeValue: new FakeSettingsElement(),
    uiScaleSelect: uiScale,
    outlinesToggle: outlines,
    creditsToggle,
    creditsPanel: new FakeSettingsElement(),
    audio: {
      container: new FakeSettingsElement(),
      muteButton: new FakeSettingsElement(),
      toggleButton: new FakeSettingsElement(),
      popover: new FakeSettingsElement(),
      sliders: {
        master: audioSlider(),
        music: audioSlider(),
        sfx: audioSlider(),
        ambience: audioSlider(),
      },
      values: {
        master: new FakeSettingsElement(),
        music: new FakeSettingsElement(),
        sfx: new FakeSettingsElement(),
        ambience: new FakeSettingsElement(),
      },
    },
  };
  return { elements, toggleButton, creditsToggle, shake, uiScale, outlines };
}

describe('SettingsPanel', () => {
  it('renders stored values, toggles open, and credits', () => {
    const store = new SettingsStore(memoryStorage());
    store.update({ shakePercent: 30, uiScale: 2, highContrastOutlines: true });
    const { elements, toggleButton, creditsToggle, shake, uiScale, outlines } = makePanelElements();
    const panel = new SettingsPanel({ store, audio: new FakeAudio() }, elements);

    expect(elements.panel.hidden).toBe(true);
    expect(elements.toggleButton.getAttribute('aria-expanded')).toBe('false');
    expect(shake.value).toBe('30');
    expect(elements.shakeValue.textContent).toBe('30%');
    expect(uiScale.value).toBe('2');
    expect(outlines.checked).toBe(true);
    // Housed audio controls start open inside the panel.
    expect(elements.audio.popover.hidden).toBe(false);

    toggleButton.fire('click');
    expect(elements.panel.hidden).toBe(false);
    expect(elements.toggleButton.getAttribute('aria-expanded')).toBe('true');

    creditsToggle.fire('click');
    expect(elements.creditsPanel.hidden).toBe(false);

    panel.destroy();
  });

  it('writes control changes back to the store', () => {
    const store = new SettingsStore(memoryStorage());
    const { elements, shake, uiScale, outlines } = makePanelElements();
    const panel = new SettingsPanel({ store, audio: new FakeAudio() }, elements);

    shake.value = '0';
    shake.fire('input');
    expect(store.get().shakePercent).toBe(0);

    uiScale.value = '1.5';
    uiScale.fire('change');
    expect(store.get().uiScale).toBe(1.5);

    outlines.checked = true;
    outlines.fire('change');
    expect(store.get().highContrastOutlines).toBe(true);

    panel.destroy();
  });

  it('syncs a second mount sharing the same store', () => {
    const store = new SettingsStore(memoryStorage());
    const first = makePanelElements();
    const second = makePanelElements();
    const panelA = new SettingsPanel({ store, audio: new FakeAudio() }, first.elements);
    const panelB = new SettingsPanel({ store, audio: new FakeAudio() }, second.elements);

    first.shake.value = '55';
    first.shake.fire('input');

    expect(second.shake.value).toBe('55');
    panelA.destroy();
    panelB.destroy();
  });
});
