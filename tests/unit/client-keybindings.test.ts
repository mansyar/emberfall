import { describe, expect, it } from 'vitest';

import type { AudioBusId, AudioSettings } from '../../client/src/audio/types';
import { KeyboardInput } from '../../client/src/game/input';
import {
  applyBinding,
  DEFAULT_BINDINGS,
  formatBindingKeys,
  formatControlsHint,
  healBindings,
  loadSettings,
  normalizeBindingKey,
  SettingsStore,
  type BindableAction,
  type SettingsStorage,
} from '../../client/src/settings/settings';
import type { AudioControlTarget } from '../../client/src/ui/audio-controls';
import { formatStokePrompt, Hud, type HudElements } from '../../client/src/ui/hud';
import {
  SettingsPanel,
  type SettingsKeyEvent,
  type SettingsKeyTarget,
  type SettingsPanelElements,
} from '../../client/src/ui/settings';

const DEFAULT_AUDIO: AudioSettings = {
  master: 0.8,
  music: 0.55,
  sfx: 0.85,
  ambience: 0.65,
  muted: false,
};

const DEFAULT_BINDINGS_PLAIN = {
  moveUp: ['w', 'ArrowUp'],
  moveDown: ['s', 'ArrowDown'],
  moveLeft: ['a', 'ArrowLeft'],
  moveRight: ['d', 'ArrowRight'],
  dash: [' '],
  interact: ['e'],
  helpPing: ['q'],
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

describe('binding healing and normalization', () => {
  it('defaults reproduce the pre-remap keys exactly', () => {
    expect(healBindings(null)).toEqual(DEFAULT_BINDINGS_PLAIN);
    expect(healBindings(undefined)).toEqual(DEFAULT_BINDINGS_PLAIN);
    expect(healBindings(42)).toEqual(DEFAULT_BINDINGS_PLAIN);
    expect(healBindings('bindings')).toEqual(DEFAULT_BINDINGS_PLAIN);
    expect(healBindings([])).toEqual(DEFAULT_BINDINGS_PLAIN);
    expect(DEFAULT_BINDINGS).toEqual(DEFAULT_BINDINGS_PLAIN);
  });

  it('heals per action: corrupt entries fall back, valid siblings survive', () => {
    const healed = healBindings({
      moveUp: 42,
      moveDown: ['Escape'],
      moveLeft: [],
      dash: ['Unidentified', 7, null],
      interact: 'x',
      helpPing: ['R', 'r'],
    });

    expect(healed.moveUp).toEqual(['w', 'ArrowUp']);
    expect(healed.moveDown).toEqual(['s', 'ArrowDown']);
    expect(healed.moveLeft).toEqual(['a', 'ArrowLeft']);
    expect(healed.dash).toEqual([' ']);
    expect(healed.interact).toEqual(['x']);
    expect(healed.helpPing).toEqual(['r']);
    expect(healed.moveRight).toEqual(['d', 'ArrowRight']);
  });

  it('drops a key claimed by an earlier action and defaults the later one', () => {
    const healed = healBindings({ moveUp: ['w'], dash: ['w'] });

    expect(healed.moveUp).toEqual(['w']);
    expect(healed.dash).toEqual([' ']);
  });

  it('leaves a later action unbound rather than duplicating a key when all its defaults are claimed', () => {
    // Corrupt storage: moveUp claims the defaults of both dash and interact.
    const healed = healBindings({
      moveUp: ['w', 'ArrowUp', ' ', 'e'],
      dash: [],
      interact: [],
    });

    expect(healed.moveUp).toEqual(['w', 'ArrowUp', ' ', 'e']);
    expect(healed.dash).toEqual([]);
    expect(healed.interact).toEqual([]);
    const allKeys = Object.values(healed).flat();
    expect(new Set(allKeys).size).toBe(allKeys.length);
  });

  it('refuses the reserved dawn/dev keys and drops them from stored bindings', () => {
    for (const reserved of ['1', '2', '3', '`']) {
      expect(normalizeBindingKey(reserved)).toBeNull();
    }

    const healed = healBindings({ dash: ['1'], interact: ['`'], helpPing: ['2', 'r'] });
    expect(healed.dash).toEqual([' ']);
    expect(healed.interact).toEqual(['e']);
    expect(healed.helpPing).toEqual(['r']);
  });

  it('normalizes keys for storage and matching', () => {
    expect(normalizeBindingKey('W')).toBe('w');
    expect(normalizeBindingKey('E')).toBe('e');
    expect(normalizeBindingKey('Spacebar')).toBe(' ');
    expect(normalizeBindingKey(' ')).toBe(' ');
    expect(normalizeBindingKey('ArrowUp')).toBe('ArrowUp');
    expect(normalizeBindingKey('Escape')).toBeNull();
    expect(normalizeBindingKey('Unidentified')).toBeNull();
    expect(normalizeBindingKey('')).toBeNull();
    expect(normalizeBindingKey(42)).toBeNull();
    expect(normalizeBindingKey(null)).toBeNull();
  });
});

describe('applyBinding', () => {
  it('binds a new key, replacing the action keys, case-insensitively', () => {
    const result = applyBinding(DEFAULT_BINDINGS, 'moveUp', 'I');

    expect(result.status).toBe('bound');
    if (result.status === 'bound') {
      expect(result.bindings.moveUp).toEqual(['i']);
      expect(result.bindings.dash).toEqual([' ']);
    }
  });

  it('rejects a key bound to another action and keeps the old bindings', () => {
    const result = applyBinding(DEFAULT_BINDINGS, 'dash', 'w');

    expect(result).toEqual({ status: 'conflict', conflictWith: 'moveUp' });
    const arrowConflict = applyBinding(DEFAULT_BINDINGS, 'interact', 'ArrowLeft');
    expect(arrowConflict).toEqual({ status: 'conflict', conflictWith: 'moveLeft' });
  });

  it('refuses the reserved dawn/dev keys', () => {
    for (const reserved of ['1', '2', '3', '`']) {
      expect(applyBinding(DEFAULT_BINDINGS, 'dash', reserved)).toEqual({ status: 'refused' });
    }
  });

  it('refuses Escape and unbindable values', () => {
    expect(applyBinding(DEFAULT_BINDINGS, 'dash', 'Escape')).toEqual({ status: 'refused' });
    expect(applyBinding(DEFAULT_BINDINGS, 'dash', 'Unidentified')).toEqual({
      status: 'refused',
    });
    expect(applyBinding(DEFAULT_BINDINGS, 'dash', undefined)).toEqual({ status: 'refused' });
  });
});

describe('binding persistence', () => {
  it('round-trips bindings through the settings store', () => {
    const storage = memoryStorage();
    const store = new SettingsStore(storage);

    store.update({ bindings: { ...DEFAULT_BINDINGS, dash: ['k'], interact: ['f'] } });

    expect(loadSettings(storage).bindings.dash).toEqual(['k']);
    expect(loadSettings(storage).bindings.interact).toEqual(['f']);
    expect(new SettingsStore(storage).get().bindings.moveUp).toEqual(['w', 'ArrowUp']);
  });

  it('heals a corrupt bindings field without losing valid siblings', () => {
    const raw = JSON.stringify({ shakePercent: 10, bindings: { moveUp: 42, dash: ['k'] } });

    const loaded = loadSettings(memoryStorage(raw));
    expect(loaded.shakePercent).toBe(10);
    expect(loaded.bindings.moveUp).toEqual(['w', 'ArrowUp']);
    expect(loaded.bindings.dash).toEqual(['k']);
  });

  it('older stored records without bindings load the defaults', () => {
    const raw = JSON.stringify({ shakePercent: 0, uiScale: 2 });

    const loaded = loadSettings(memoryStorage(raw));
    expect(loaded.bindings).toEqual(DEFAULT_BINDINGS_PLAIN);
  });
});

/** Fake window surface for KeyboardInput; handlers fire plain-object events. */
class FakeWindow {
  readonly document = {
    activeElement: null as Element | null,
    hidden: false,
    addEventListener: (_type: string, _listener: () => void): void => undefined,
    removeEventListener: (_type: string, _listener: () => void): void => undefined,
  };
  private readonly listeners = new Map<string, Set<(event: KeyboardEvent) => void>>();

  addEventListener(type: string, listener: (event: KeyboardEvent) => void): void {
    let bucket = this.listeners.get(type);
    if (bucket === undefined) {
      bucket = new Set();
      this.listeners.set(type, bucket);
    }
    bucket.add(listener);
  }

  removeEventListener(type: string, listener: (event: KeyboardEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  key(type: 'keydown' | 'keyup', key: string, repeat = false): { prevented: boolean } {
    const event = {
      key,
      repeat,
      prevented: false,
      preventDefault(): void {
        event.prevented = true;
      },
    };
    for (const listener of Array.from(this.listeners.get(type) ?? [])) {
      listener(event as unknown as KeyboardEvent);
    }
    return event;
  }
}

function makeInput(initialBindings?: unknown): { input: KeyboardInput; window: FakeWindow } {
  const fakeWindow = new FakeWindow();
  const input = new KeyboardInput(fakeWindow as unknown as Window, initialBindings);
  return { input, window: fakeWindow };
}

describe('KeyboardInput dispatch', () => {
  it('moves on WASD and arrows by default, including either alias alone', () => {
    const { input, window } = makeInput();

    window.key('keydown', 'w');
    expect(input.read().up).toBe(true);
    window.key('keydown', 'ArrowUp');
    window.key('keyup', 'w');
    expect(input.read().up).toBe(true);
    window.key('keyup', 'ArrowUp');
    expect(input.read().up).toBe(false);

    window.key('keydown', 'A');
    expect(input.read().left).toBe(true);
    window.key('keyup', 'a');
    expect(input.read().left).toBe(false);
  });

  it('queues dash and help-ping once per press; auto-repeat never re-fires', () => {
    const { input, window } = makeInput();

    window.key('keydown', ' ');
    expect(input.consumeDash()).toBe(true);
    expect(input.consumeDash()).toBe(false);
    window.key('keydown', ' ', true);
    expect(input.consumeDash()).toBe(false);
    window.key('keyup', ' ');

    window.key('keydown', 'Q');
    expect(input.consumePing()).toBe(true);
    window.key('keydown', 'q', true);
    expect(input.consumePing()).toBe(false);
  });

  it('fires Escape once per discrete press; auto-repeat never re-fires', () => {
    const { input, window } = makeInput();
    let escapes = 0;
    input.onEscape = () => {
      escapes += 1;
    };

    window.key('keydown', 'Escape');
    expect(escapes).toBe(1);
    window.key('keydown', 'Escape', true);
    window.key('keydown', 'Escape', true);
    expect(escapes).toBe(1);
    window.key('keyup', 'Escape');
    window.key('keydown', 'Escape');
    expect(escapes).toBe(2);
  });

  it('holds interact while its key is down', () => {
    const { input, window } = makeInput();

    window.key('keydown', 'E');
    expect(input.readInteract()).toBe(true);
    window.key('keyup', 'e');
    expect(input.readInteract()).toBe(false);
  });

  it('prevents the default for space and arrows, not for plain letters', () => {
    const { window } = makeInput();

    expect(window.key('keydown', ' ').prevented).toBe(true);
    expect(window.key('keydown', 'ArrowDown').prevented).toBe(true);
    expect(window.key('keydown', 'w').prevented).toBe(false);
  });

  it('suppresses gameplay while paused but Escape still fires', () => {
    const { input, window } = makeInput();
    let escapes = 0;
    input.onEscape = () => {
      escapes += 1;
    };

    input.setPaused(true);
    window.key('keydown', 'w');
    window.key('keydown', ' ');
    expect(input.read().up).toBe(false);
    expect(input.consumeDash()).toBe(false);
    window.key('keydown', 'Escape');
    expect(escapes).toBe(1);

    input.setPaused(false);
    window.key('keydown', 'Escape');
    expect(escapes).toBe(2);
  });

  it('ignores keys while a text entry or button has focus', () => {
    const { input, window } = makeInput();
    window.document.activeElement = { tagName: 'BUTTON' } as unknown as Element;

    window.key('keydown', 'w');
    expect(input.read().up).toBe(false);
  });
});

describe('KeyboardInput live rebinding', () => {
  it('dispatches through new bindings immediately, old keys stop working', () => {
    const { input, window } = makeInput();
    input.setBindings({ ...DEFAULT_BINDINGS, moveUp: ['i'], dash: ['k'], interact: ['f'] });

    window.key('keydown', 'w');
    expect(input.read().up).toBe(false);
    window.key('keydown', 'ArrowUp');
    expect(input.read().up).toBe(false);
    window.key('keydown', 'i');
    expect(input.read().up).toBe(true);
    window.key('keyup', 'i');

    window.key('keydown', ' ');
    expect(input.consumeDash()).toBe(false);
    window.key('keydown', 'k');
    expect(input.consumeDash()).toBe(true);

    window.key('keydown', 'f');
    expect(input.readInteract()).toBe(true);
    window.key('keyup', 'f');
    window.key('keydown', 'e');
    expect(input.readInteract()).toBe(false);
  });

  it('forgets held keys on rebind so nothing sticks', () => {
    const { input, window } = makeInput();

    window.key('keydown', 'w');
    expect(input.read().up).toBe(true);
    input.setBindings({ ...DEFAULT_BINDINGS, moveUp: ['i'] });
    expect(input.read().up).toBe(false);
  });

  it('honours bindings supplied at construction', () => {
    const { input, window } = makeInput({ ...DEFAULT_BINDINGS, helpPing: ['r'] });

    window.key('keydown', 'q');
    expect(input.consumePing()).toBe(false);
    window.key('keydown', 'r');
    expect(input.consumePing()).toBe(true);
    expect(input.getBindings().helpPing).toEqual(['r']);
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
  blurCount = 0;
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

  blur(): void {
    this.blurCount += 1;
  }

  focus(): void {
    // No-op in the fake.
  }
}

interface FakeKeyEvent extends SettingsKeyEvent {
  defaultPrevented: boolean;
  propagationStopped: boolean;
}

function fakeKeyEvent(key: string, repeat = false): FakeKeyEvent {
  const event: FakeKeyEvent = {
    key,
    repeat,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault(): void {
      event.defaultPrevented = true;
    },
    stopPropagation(): void {
      event.propagationStopped = true;
    },
  };
  return event;
}

class FakeKeyTarget implements SettingsKeyTarget {
  listener: ((event: SettingsKeyEvent) => void) | null = null;
  capturedWithCapturePhase = false;

  addEventListener(
    _type: 'keydown',
    listener: (event: SettingsKeyEvent) => void,
    options?: { capture?: boolean },
  ): void {
    this.listener = listener;
    this.capturedWithCapturePhase = options?.capture === true;
  }

  removeEventListener(_type: 'keydown', _listener: (event: SettingsKeyEvent) => void): void {
    this.listener = null;
  }

  press(key: string, repeat = false): FakeKeyEvent {
    const event = fakeKeyEvent(key, repeat);
    this.listener?.(event);
    return event;
  }
}

function makePanelElements(): {
  elements: SettingsPanelElements;
  toggleButton: FakeSettingsElement;
  bindButtons: Record<BindableAction, FakeSettingsElement>;
  status: FakeSettingsElement;
} {
  const audioSlider = (): FakeSettingsElement => new FakeSettingsElement();
  const bindButtons: Record<BindableAction, FakeSettingsElement> = {
    moveUp: new FakeSettingsElement(),
    moveDown: new FakeSettingsElement(),
    moveLeft: new FakeSettingsElement(),
    moveRight: new FakeSettingsElement(),
    dash: new FakeSettingsElement(),
    interact: new FakeSettingsElement(),
    helpPing: new FakeSettingsElement(),
  };
  const toggleButton = new FakeSettingsElement();
  const status = new FakeSettingsElement();
  const elements: SettingsPanelElements = {
    toggleButton,
    panel: new FakeSettingsElement(),
    shakeSlider: new FakeSettingsElement(),
    shakeValue: new FakeSettingsElement(),
    uiScaleSelect: new FakeSettingsElement(),
    outlinesToggle: new FakeSettingsElement(),
    creditsToggle: new FakeSettingsElement(),
    creditsPanel: new FakeSettingsElement(),
    bindings: bindButtons,
    bindingStatus: status,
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
  return { elements, toggleButton, bindButtons, status };
}

function makeCapturePanel(storage: MemorySettingsStorage): {
  store: SettingsStore;
  panel: SettingsPanel;
  keyTarget: FakeKeyTarget;
  toggleButton: FakeSettingsElement;
  bindButtons: Record<BindableAction, FakeSettingsElement>;
  status: FakeSettingsElement;
} {
  const store = new SettingsStore(storage);
  const keyTarget = new FakeKeyTarget();
  const { elements, toggleButton, bindButtons, status } = makePanelElements();
  const panel = new SettingsPanel({ store, audio: new FakeAudio(), keyTarget }, elements);
  return { store, panel, keyTarget, toggleButton, bindButtons, status };
}

describe('SettingsPanel capture', () => {
  it('renders the current bindings on the bind buttons', () => {
    const { panel, bindButtons, status } = makeCapturePanel(memoryStorage());

    expect(bindButtons.moveUp.textContent).toBe('W, ↑');
    expect(bindButtons.dash.textContent).toBe('Space');
    expect(bindButtons.helpPing.textContent).toBe('Q');
    expect(status.textContent).toBe('');
    panel.destroy();
  });

  it('binds the next discrete press and persists it', () => {
    const storage = memoryStorage();
    const { store, panel, keyTarget, bindButtons, status } = makeCapturePanel(storage);

    bindButtons.moveUp.fire('click');
    expect(panel.captureAction).toBe('moveUp');
    expect(bindButtons.moveUp.textContent).toBe('Press a key…');
    expect(bindButtons.moveUp.blurCount).toBe(1);
    expect(status.textContent).toContain('Press a key for Move up');

    const event = keyTarget.press('i');
    expect(event.defaultPrevented).toBe(true);
    expect(store.get().bindings.moveUp).toEqual(['i']);
    expect(loadSettings(storage).bindings.moveUp).toEqual(['i']);
    expect(panel.captureAction).toBeNull();
    expect(bindButtons.moveUp.textContent).toBe('I');
    expect(status.textContent).toBe('');
    panel.destroy();
  });

  it('listens in the capture phase so gameplay and the menu never see the press', () => {
    const { panel, keyTarget, bindButtons } = makeCapturePanel(memoryStorage());

    expect(keyTarget.capturedWithCapturePhase).toBe(true);
    bindButtons.dash.fire('click');
    const event = keyTarget.press('Escape');
    expect(event.propagationStopped).toBe(true);
    panel.destroy();
  });

  it('ignores auto-repeat presses and keeps capturing', () => {
    const { store, panel, keyTarget, bindButtons } = makeCapturePanel(memoryStorage());

    bindButtons.dash.fire('click');
    keyTarget.press('k', true);
    expect(panel.captureAction).toBe('dash');
    expect(store.get().bindings.dash).toEqual([' ']);

    keyTarget.press('k');
    expect(store.get().bindings.dash).toEqual(['k']);
    expect(panel.captureAction).toBeNull();
    panel.destroy();
  });

  it('rejects a conflicting key, keeps the old binding, and says why', () => {
    const { store, panel, keyTarget, bindButtons, status } = makeCapturePanel(memoryStorage());

    bindButtons.moveUp.fire('click');
    keyTarget.press('i');
    bindButtons.dash.fire('click');
    keyTarget.press('i');

    expect(store.get().bindings.dash).toEqual([' ']);
    expect(panel.captureAction).toBe('dash');
    expect(status.textContent).toContain('already bound to Move up');

    keyTarget.press('Escape');
    expect(panel.captureAction).toBeNull();
    expect(store.get().bindings.dash).toEqual([' ']);
    panel.destroy();
  });

  it('Escape cancels capture only: no bind, no leftover status', () => {
    const { store, panel, keyTarget, bindButtons, status } = makeCapturePanel(memoryStorage());

    bindButtons.interact.fire('click');
    const event = keyTarget.press('Escape');

    expect(event.defaultPrevented).toBe(true);
    expect(event.propagationStopped).toBe(true);
    expect(store.get().bindings.interact).toEqual(['e']);
    expect(panel.captureAction).toBeNull();
    expect(status.textContent).toBe('');
    panel.destroy();
  });

  it('cancelCapture disarms an armed capture so later keys pass through unswallowed', () => {
    const { store, panel, keyTarget, bindButtons, status } = makeCapturePanel(memoryStorage());

    bindButtons.moveUp.fire('click');
    expect(panel.captureAction).toBe('moveUp');

    panel.cancelCapture();
    expect(panel.captureAction).toBeNull();
    expect(status.textContent).toBe('');
    expect(bindButtons.moveUp.textContent).toBe('W, ↑');

    const event = keyTarget.press('i');
    expect(event.defaultPrevented).toBe(false);
    expect(event.propagationStopped).toBe(false);
    expect(store.get().bindings.moveUp).toEqual(['w', 'ArrowUp']);
    panel.destroy();
  });

  it('cancelCapture is a no-op when nothing is capturing', () => {
    const { panel, bindButtons, status } = makeCapturePanel(memoryStorage());

    panel.cancelCapture();

    expect(panel.captureAction).toBeNull();
    expect(bindButtons.moveUp.textContent).toBe('W, ↑');
    expect(status.textContent).toBe('');
    panel.destroy();
  });

  it('an Escape-cancel followed by a held-key repeat never fires the menu handler', () => {
    const { input, window } = makeInput();
    let escapes = 0;
    input.onEscape = () => {
      escapes += 1;
    };
    const { panel, keyTarget, bindButtons } = makeCapturePanel(memoryStorage());

    bindButtons.interact.fire('click');
    const cancel = keyTarget.press('Escape');
    // The capture-phase handler swallows the discrete press, so it never
    // reaches the window listener that would open the menu.
    expect(cancel.propagationStopped).toBe(true);
    expect(panel.captureAction).toBeNull();

    // The still-held key keeps auto-repeating; the repeat must not fire either.
    window.key('keydown', 'Escape', true);
    expect(escapes).toBe(0);
    window.key('keydown', 'Escape');
    expect(escapes).toBe(1);
    panel.destroy();
  });

  it('refuses reserved dawn/dev keys during capture and keeps capturing', () => {
    const { store, panel, keyTarget, bindButtons, status } = makeCapturePanel(memoryStorage());

    bindButtons.helpPing.fire('click');
    for (const reserved of ['1', '2', '3', '`']) {
      keyTarget.press(reserved);
      expect(panel.captureAction).toBe('helpPing');
      expect(store.get().bindings.helpPing).toEqual(['q']);
      expect(status.textContent).toContain('cannot be bound');
    }

    keyTarget.press('r');
    expect(store.get().bindings.helpPing).toEqual(['r']);
    expect(panel.captureAction).toBeNull();
    panel.destroy();
  });

  it('refuses unbindable keys and keeps capturing', () => {
    const { store, panel, keyTarget, bindButtons, status } = makeCapturePanel(memoryStorage());

    bindButtons.helpPing.fire('click');
    keyTarget.press('Unidentified');

    expect(store.get().bindings.helpPing).toEqual(['q']);
    expect(panel.captureAction).toBe('helpPing');
    expect(status.textContent).toContain('cannot be bound');
    panel.destroy();
  });

  it('closing the panel cancels an armed capture', () => {
    const { panel, toggleButton, bindButtons } = makeCapturePanel(memoryStorage());

    toggleButton.fire('click');
    bindButtons.moveUp.fire('click');
    expect(panel.captureAction).toBe('moveUp');
    toggleButton.fire('click');
    expect(panel.captureAction).toBeNull();
    panel.destroy();
  });

  it('a rebind in one mount renders in the other mount', () => {
    const store = new SettingsStore(memoryStorage());
    const first = makePanelElements();
    const second = makePanelElements();
    const keyTarget = new FakeKeyTarget();
    const panelA = new SettingsPanel({ store, audio: new FakeAudio(), keyTarget }, first.elements);
    const panelB = new SettingsPanel({ store, audio: new FakeAudio() }, second.elements);

    first.bindButtons.moveUp.fire('click');
    keyTarget.press('i');

    expect(second.bindButtons.moveUp.textContent).toBe('I');
    panelA.destroy();
    panelB.destroy();
  });
});

describe('HUD controls hint', () => {
  it('formats the default hint from the default bindings', () => {
    expect(formatControlsHint(DEFAULT_BINDINGS)).toBe(
      'W, ↑ / S, ↓ / A, ← / D, → move · mouse aim · hold LMB fire · Space dash · E interact · Q help ping',
    );
    expect(formatBindingKeys([' '])).toBe('Space');
  });

  it('follows rebinds in the formatted hint', () => {
    const hint = formatControlsHint({
      ...DEFAULT_BINDINGS,
      moveUp: ['i'],
      dash: ['k'],
      interact: ['f'],
    });

    expect(hint).toContain('I /');
    expect(hint).toContain('K dash');
    expect(hint).toContain('F interact');
    expect(hint).not.toContain('Space dash');
  });

  it('Hud.setControlsHint writes the hint element and updates on rebind', () => {
    const fakeElement = (): HTMLElement =>
      ({
        textContent: '',
        hidden: false,
        style: { setProperty: (_name: string, _value: string): void => undefined },
        classList: { toggle: (_name: string, _force?: boolean): void => undefined },
      }) as unknown as HTMLElement;
    const controlsHint = fakeElement();
    const elements = {
      rosterList: fakeElement(),
      rosterCount: fakeElement(),
      roomCode: fakeElement(),
      ping: fakeElement(),
      status: fakeElement(),
      fireFill: fakeElement(),
      fireLabel: fakeElement(),
      flareFill: fakeElement(),
      flareValue: fakeElement(),
      stokePrompt: fakeElement(),
      stokePromptText: fakeElement(),
      nightLabel: fakeElement(),
      nightTimer: fakeElement(),
      bossPanel: fakeElement(),
      bossName: fakeElement(),
      bossHpFill: fakeElement(),
      bossHpLabel: fakeElement(),
      bossMeta: fakeElement(),
      bossEnrage: fakeElement(),
      enemyCount: fakeElement(),
      hpFill: fakeElement(),
      hpLabel: fakeElement(),
      shieldFill: fakeElement(),
      dashLabel: fakeElement(),
      weaponLabel: fakeElement(),
      ammoLabel: fakeElement(),
      cooldownMeter: fakeElement(),
      cooldownFill: fakeElement(),
      embersLabel: fakeElement(),
      killsLabel: fakeElement(),
      downed: fakeElement(),
      downedTitle: fakeElement(),
      downedText: fakeElement(),
      downedTimer: fakeElement(),
      downedFill: fakeElement(),
      prompt: fakeElement(),
      promptText: fakeElement(),
      promptFill: fakeElement(),
      toast: fakeElement(),
      ended: fakeElement(),
      endedTitle: fakeElement(),
      endedSummary: fakeElement(),
      endedRestart: fakeElement() as unknown as HTMLButtonElement,
      controlsHint,
    } satisfies HudElements;
    const hud = new Hud(elements);

    // Before any hint is pushed the prompts keep the default interact key.
    hud.setDownedState({ downed: true, bleedoutMs: 12_400, spectating: false });
    expect(elements.downedText.textContent).toContain('hold E beside you');
    hud.setRevivePrompt({ name: 'Ash', channeling: false, ratio: 0 });
    expect(elements.promptText.textContent).toBe('Hold E to revive Ash');

    hud.setControlsHint(DEFAULT_BINDINGS);
    expect(controlsHint.textContent).toContain('Space dash');

    hud.setControlsHint({ ...DEFAULT_BINDINGS, dash: ['k'] });
    expect(controlsHint.textContent).toContain('K dash');
    expect(controlsHint.textContent).not.toContain('Space dash');

    // A rebound interact key reaches the downed/revive prompts live.
    hud.setControlsHint({ ...DEFAULT_BINDINGS, interact: ['f'] });
    hud.setDownedState({ downed: true, bleedoutMs: 12_400, spectating: false });
    expect(elements.downedText.textContent).toContain('hold F beside you');
    hud.setRevivePrompt({ name: 'Ash', channeling: false, ratio: 0 });
    expect(elements.promptText.textContent).toBe('Hold F to revive Ash');
    hud.setRevivePrompt({ name: 'Ash', channeling: false, ratio: 0.4 });
    expect(elements.promptText.textContent).toBe('Revive interrupted — hold F');

    // Pathological heal: dash claims interact's default, leaving interact
    // unbound — prompts fall back to a non-key phrase, never a blank label.
    hud.setControlsHint({ ...DEFAULT_BINDINGS, dash: ['e'], interact: [] });
    hud.setDownedState({ downed: true, bleedoutMs: 12_400, spectating: false });
    expect(elements.downedText.textContent).toContain('hold your interact key beside you');
    hud.setRevivePrompt({ name: 'Ash', channeling: false, ratio: 0 });
    expect(elements.promptText.textContent).toBe('Hold your interact key to revive Ash');
  });

  it('stoke prompt names the interact binding', () => {
    expect(formatStokePrompt({ charging: false, charge: 0 })).toBe('Hold E to stoke the fire');
    expect(formatStokePrompt({ charging: false, charge: 0 }, 'F')).toBe('Hold F to stoke the fire');
    expect(formatStokePrompt({ charging: true, charge: 42 }, 'F')).toBe('Stoking — 42%');
  });
});
