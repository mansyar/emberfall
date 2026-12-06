import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { AudioBusId, AudioSettings } from '../../client/src/audio/types';
import {
  AudioControls,
  AUDIO_CONTROL_BUSES,
  bindAudioMuteShortcut,
  shouldIgnoreMuteShortcut,
  type AudioControlEvent,
  type AudioControlTarget,
  type AudioControlsElements,
} from '../../client/src/ui/audio-controls';

const DEFAULT_SETTINGS: AudioSettings = {
  master: 0.8,
  music: 0.55,
  sfx: 0.85,
  ambience: 0.65,
  muted: false,
};

class FakeAudio implements AudioControlTarget {
  private settings: AudioSettings = { ...DEFAULT_SETTINGS };
  private readonly listeners = new Set<() => void>();
  unlockCalls = 0;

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
    this.unlockCalls += 1;
  }

  setMuted(muted: boolean): void {
    this.settings.muted = muted;
    this.notify();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }
}

/** Captures listeners registered by type and replays plain event objects. */
class FakeListenerHost {
  private readonly listeners = new Map<string, Set<(event: AudioControlEvent) => void>>();

  addEventListener(type: string, listener: (event: AudioControlEvent) => void): void {
    let bucket = this.listeners.get(type);
    if (bucket === undefined) {
      bucket = new Set();
      this.listeners.set(type, bucket);
    }
    bucket.add(listener);
  }

  removeEventListener(type: string, listener: (event: AudioControlEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  fire(type: string, event: AudioControlEvent = {}): void {
    for (const listener of Array.from(this.listeners.get(type) ?? [])) {
      listener({ ...event, type });
    }
  }
}

class FakeElement extends FakeListenerHost {
  readonly attributes = new Map<string, string>();
  textContent: string | null = null;
  focusCalls = 0;

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  focus(): void {
    this.focusCalls += 1;
  }
}

class FakeSlider extends FakeElement {
  value = '0';
}

class FakePanel {
  hidden = true;
}

class FakeContainer extends FakeListenerHost {}

class FakeHost extends FakeListenerHost {
  activeElement: unknown = null;
}

interface Fixture {
  readonly audio: FakeAudio;
  readonly host: FakeHost;
  readonly container: FakeContainer;
  readonly mute: FakeElement;
  readonly toggle: FakeElement;
  readonly popover: FakePanel;
  readonly sliders: Readonly<Record<AudioBusId, FakeSlider>>;
  readonly values: Readonly<Record<AudioBusId, FakeElement>>;
  readonly controls: AudioControls;
}

function createFixture(audio: FakeAudio, host = new FakeHost()): Fixture {
  const container = new FakeContainer();
  const mute = new FakeElement();
  const toggle = new FakeElement();
  const popover = new FakePanel();
  const sliders: Record<AudioBusId, FakeSlider> = {
    master: new FakeSlider(),
    music: new FakeSlider(),
    sfx: new FakeSlider(),
    ambience: new FakeSlider(),
  };
  const values: Record<AudioBusId, FakeElement> = {
    master: new FakeElement(),
    music: new FakeElement(),
    sfx: new FakeElement(),
    ambience: new FakeElement(),
  };
  const elements: AudioControlsElements = {
    container,
    muteButton: mute,
    toggleButton: toggle,
    popover,
    sliders,
    values,
  };
  const controls = new AudioControls(audio, elements, host);
  return { audio, host, container, mute, toggle, popover, sliders, values, controls };
}

describe('AudioControls', () => {
  it('renders saved settings into sliders, readouts and ARIA on mount', () => {
    const fixture = createFixture(new FakeAudio());

    expect(fixture.sliders.master.value).toBe('80');
    expect(fixture.sliders.music.value).toBe('55');
    expect(fixture.sliders.sfx.value).toBe('85');
    expect(fixture.sliders.ambience.value).toBe('65');
    expect(fixture.sliders.master.getAttribute('aria-valuenow')).toBe('80');
    expect(fixture.sliders.master.getAttribute('aria-valuetext')).toBe('80%');
    expect(fixture.values.music.textContent).toBe('55%');
    expect(fixture.mute.getAttribute('aria-pressed')).toBe('false');
    expect(fixture.mute.textContent).toBe('Mute');
    expect(fixture.toggle.getAttribute('aria-expanded')).toBe('false');
    expect(fixture.popover.hidden).toBe(true);
  });

  it('keeps Lobby and HUD instances in sync through the shared engine', () => {
    const audio = new FakeAudio();
    const lobby = createFixture(audio);
    const hud = createFixture(audio);

    lobby.sliders.master.value = '25';
    lobby.sliders.master.fire('input');

    expect(audio.getSettings().master).toBe(0.25);
    expect(hud.sliders.master.value).toBe('25');
    expect(hud.values.master.textContent).toBe('25%');
    expect(lobby.sliders.master.getAttribute('aria-valuetext')).toBe('25%');

    hud.mute.fire('click');

    expect(lobby.mute.getAttribute('aria-pressed')).toBe('true');
    expect(lobby.mute.textContent).toBe('Unmute');
    expect(hud.mute.getAttribute('aria-pressed')).toBe('true');
  });

  it('clamps slider percentages and converts them to 0..1 volumes', () => {
    const fixture = createFixture(new FakeAudio());

    fixture.sliders.sfx.value = '150';
    fixture.sliders.sfx.fire('input');
    expect(fixture.audio.getSettings().sfx).toBe(1);
    expect(fixture.sliders.sfx.value).toBe('100');
    expect(fixture.sliders.sfx.getAttribute('aria-valuenow')).toBe('100');

    fixture.sliders.sfx.value = '-20';
    fixture.sliders.sfx.fire('input');
    expect(fixture.audio.getSettings().sfx).toBe(0);
    expect(fixture.values.sfx.textContent).toBe('0%');

    fixture.sliders.sfx.value = 'not a number';
    fixture.sliders.sfx.fire('input');
    expect(fixture.audio.getSettings().sfx).toBe(0);
    expect(fixture.sliders.sfx.getAttribute('aria-valuetext')).toBe('0%');
  });

  it('toggles the mute button label, pressed state and unlocks audio', () => {
    const fixture = createFixture(new FakeAudio());

    fixture.mute.fire('click');
    expect(fixture.mute.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.mute.textContent).toBe('Unmute');
    expect(fixture.audio.unlockCalls).toBe(1);

    fixture.mute.fire('click');
    expect(fixture.mute.getAttribute('aria-pressed')).toBe('false');
    expect(fixture.mute.textContent).toBe('Mute');
    expect(fixture.audio.unlockCalls).toBe(2);
  });

  it('opens and closes the popover with ARIA state, Escape and outside clicks', () => {
    const fixture = createFixture(new FakeAudio());

    fixture.toggle.fire('click');
    expect(fixture.toggle.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.popover.hidden).toBe(false);

    fixture.host.fire('keydown', { key: 'Escape' });
    expect(fixture.toggle.getAttribute('aria-expanded')).toBe('false');
    expect(fixture.popover.hidden).toBe(true);
    expect(fixture.toggle.focusCalls).toBe(1);

    fixture.toggle.fire('click');
    fixture.container.fire('pointerdown');
    fixture.host.fire('pointerdown');
    expect(fixture.popover.hidden).toBe(false);

    fixture.host.fire('pointerdown');
    expect(fixture.popover.hidden).toBe(true);
    expect(fixture.toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('stops observing the engine after destroy', () => {
    const audio = new FakeAudio();
    const fixture = createFixture(audio);
    fixture.controls.destroy();

    audio.setMuted(true);
    expect(fixture.mute.getAttribute('aria-pressed')).toBe('false');
  });

  it('removes every element listener on destroy', () => {
    const fixture = createFixture(new FakeAudio());
    const before = fixture.audio.getSettings();
    fixture.controls.destroy();

    fixture.mute.fire('click');
    fixture.toggle.fire('click');
    fixture.container.fire('pointerdown');
    for (const bus of AUDIO_CONTROL_BUSES) {
      fixture.sliders[bus].value = '10';
      fixture.sliders[bus].fire('input');
    }

    expect(fixture.audio.getSettings()).toEqual(before);
    expect(fixture.audio.unlockCalls).toBe(0);
    expect(fixture.popover.hidden).toBe(true);
  });
});

describe('shouldIgnoreMuteShortcut', () => {
  it('ignores text-entry targets and contenteditable nodes', () => {
    expect(shouldIgnoreMuteShortcut({ tagName: 'INPUT' })).toBe(true);
    expect(shouldIgnoreMuteShortcut({ tagName: 'textarea' })).toBe(true);
    expect(shouldIgnoreMuteShortcut({ tagName: 'SELECT' })).toBe(true);
    expect(shouldIgnoreMuteShortcut({ nodeName: 'input' })).toBe(true);
    expect(shouldIgnoreMuteShortcut({ isContentEditable: true })).toBe(true);
  });

  it('allows buttons, the body and null targets', () => {
    expect(shouldIgnoreMuteShortcut({ tagName: 'BUTTON' })).toBe(false);
    expect(shouldIgnoreMuteShortcut({ tagName: 'BODY' })).toBe(false);
    expect(shouldIgnoreMuteShortcut(null)).toBe(false);
    expect(shouldIgnoreMuteShortcut(undefined)).toBe(false);
    expect(shouldIgnoreMuteShortcut({})).toBe(false);
  });
});

describe('bindAudioMuteShortcut', () => {
  it('toggles mute on m and M and unlocks the engine', () => {
    const audio = new FakeAudio();
    const host = new FakeHost();
    const unbind = bindAudioMuteShortcut(audio, host);

    host.fire('keydown', { key: 'm' });
    expect(audio.getSettings().muted).toBe(true);
    host.fire('keydown', { key: 'M' });
    expect(audio.getSettings().muted).toBe(false);
    expect(audio.unlockCalls).toBe(2);
    unbind();
  });

  it('ignores modifier keys, repeats and unrelated keys', () => {
    const audio = new FakeAudio();
    const host = new FakeHost();
    bindAudioMuteShortcut(audio, host);

    host.fire('keydown', { key: 'm', ctrlKey: true });
    host.fire('keydown', { key: 'm', metaKey: true });
    host.fire('keydown', { key: 'm', altKey: true });
    host.fire('keydown', { key: 'm', repeat: true });
    host.fire('keydown', { key: 'n' });

    expect(audio.getSettings().muted).toBe(false);
    expect(audio.unlockCalls).toBe(0);
  });

  it('ignores m while typing in a field or contenteditable element', () => {
    const audio = new FakeAudio();
    const host = new FakeHost();
    bindAudioMuteShortcut(audio, host);

    host.fire('keydown', { key: 'm', target: { tagName: 'INPUT' } });
    host.fire('keydown', { key: 'm', target: { tagName: 'TEXTAREA' } });
    host.fire('keydown', { key: 'm', target: { tagName: 'SELECT' } });
    host.fire('keydown', { key: 'm', target: { isContentEditable: true } });
    host.activeElement = { tagName: 'INPUT' };
    host.fire('keydown', { key: 'm' });

    expect(audio.getSettings().muted).toBe(false);
    expect(audio.unlockCalls).toBe(0);
  });

  it('stops toggling after the binding is removed', () => {
    const audio = new FakeAudio();
    const host = new FakeHost();
    const unbind = bindAudioMuteShortcut(audio, host);

    unbind();
    host.fire('keydown', { key: 'm' });
    expect(audio.getSettings().muted).toBe(false);
  });
});

describe('audio control markup and styles', () => {
  const indexHtml = (): Promise<string> =>
    readFile(join(process.cwd(), 'client', 'index.html'), 'utf8');
  const audioCss = (): Promise<string> =>
    readFile(join(process.cwd(), 'client', 'src', 'styles', 'audio.css'), 'utf8');

  it('provides both mounts with mute, popover, slider and readout IDs', async () => {
    const html = await indexHtml();
    for (const prefix of ['lobby', 'hud']) {
      for (const suffix of [
        'audio',
        'audio-mute',
        'audio-toggle',
        'audio-popover',
        'audio-master',
        'audio-music',
        'audio-sfx',
        'audio-ambience',
        'audio-master-value',
        'audio-music-value',
        'audio-sfx-value',
        'audio-ambience-value',
      ]) {
        expect(html).toContain(`id="${prefix}-${suffix}"`);
      }
      expect(html).toContain(`aria-controls="${prefix}-audio-popover"`);
      for (const bus of AUDIO_CONTROL_BUSES) {
        expect(html).toMatch(
          new RegExp(`id="${prefix}-audio-${bus}"[^>]*type="range"[^>]*min="0"[^>]*max="100"`),
        );
      }
    }
    expect(html).toContain('<link rel="stylesheet" href="/src/styles/audio.css" />');
    expect(html).toContain('pixel-panel pixel-panel--compact audio-control-mute');
    expect(html).toContain('pixel-panel pixel-panel--compact audio-control-toggle');
    expect(html).toContain('audio-control-popover pixel-panel pixel-panel--compact');
  });

  it('styles pixel-panel controls with tokens, focus and no raw hex', async () => {
    const css = await audioCss();
    expect(css).not.toMatch(/#(?:[0-9a-f]{3,8})\b/i);
    expect(css).not.toContain('/art/');
    expect(css).toMatch(/\.audio-control \{[^}]*pointer-events: auto;/s);
    expect(css).toContain('.audio-control-mute,');
    expect(css).toContain('var(--color-fire-mid)');
    expect(css).toContain('var(--color-deep-shadow)');
    expect(css).toContain('var(--space-4)');
    expect(css).toContain('.audio-control-popover[hidden]');
    expect(css).toMatch(/\.hud-overlay--ended \{[^}]*z-index: 2;/s);
  });

  it('places the HUD controls below the room panel', async () => {
    const css = await audioCss();
    expect(css).toMatch(
      /\.audio-control--hud \{[^}]*top: calc\(var\(--space-4\) \+ var\(--space-8\) \* 2\)/s,
    );
  });
});
