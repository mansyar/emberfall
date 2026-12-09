/**
 * Reusable Lobby/HUD audio controls (FR-1, FR-7, AC-1, AC-7).
 *
 * The controller only needs a small slice of the audio facade, so the same
 * class can mount on `AudioEngine` today and on the RM-17 settings surface
 * later. Every DOM value is described structurally: real elements satisfy the
 * interfaces, and Node unit tests can pass lightweight fakes without jsdom.
 */
import type { AudioBusId, AudioSettings } from '../audio/types';

export const AUDIO_CONTROL_BUSES = ['master', 'music', 'sfx', 'ambience'] as const;

/** The narrow audio surface the controls need; `AudioEngine` satisfies it directly. */
export interface AudioControlTarget {
  getSettings(): AudioSettings;
  setVolume(bus: AudioBusId, volume: number): void;
  toggleMute(): void;
  subscribe(listener: () => void): () => void;
  unlock(): void;
}

/**
 * All fields are optional so both real `Event` values and plain test events
 * are assignable to the listener signatures below.
 */
export interface AudioControlEvent {
  readonly type?: string;
  readonly key?: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly repeat?: boolean;
  readonly target?: unknown;
}

/** Minimal global event surface (`document` satisfies it; tests can fake it). */
export interface AudioControlHost {
  addEventListener(type: string, listener: (event: AudioControlEvent) => void): void;
  removeEventListener(type: string, listener: (event: AudioControlEvent) => void): void;
  readonly activeElement?: unknown;
}

export interface AudioControlButton {
  addEventListener(type: 'click', listener: () => void): void;
  removeEventListener(type: 'click', listener: () => void): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  focus(): void;
  textContent: string | null;
}

export interface AudioControlSlider {
  addEventListener(type: 'input', listener: () => void): void;
  removeEventListener(type: 'input', listener: () => void): void;
  value: string;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

export interface AudioControlPanel {
  // The DOM lib types `hidden` as `boolean | string`; both are truthy when open.
  hidden: boolean | string;
}

export interface AudioControlValue {
  textContent: string | null;
}

export interface AudioControlsElements {
  readonly container: AudioControlsContainer;
  readonly muteButton: AudioControlButton;
  readonly toggleButton: AudioControlButton;
  readonly popover: AudioControlPanel;
  readonly sliders: Readonly<Record<AudioBusId, AudioControlSlider>>;
  readonly values: Readonly<Record<AudioBusId, AudioControlValue>>;
}

export interface AudioControlsContainer {
  addEventListener(type: 'pointerdown', listener: () => void): void;
  removeEventListener(type: 'pointerdown', listener: () => void): void;
}

function defaultAudioControlHost(): AudioControlHost {
  const doc: Document | undefined = globalThis.document;
  if (doc === undefined) {
    // Headless/unit environment: no global key or pointer events to observe.
    return {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  }
  return doc;
}

function isEditableTag(tag: string): boolean {
  const name = tag.toUpperCase();
  return name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT';
}

/** True for form fields and contenteditable nodes, where `m` must type normally. */
export function shouldIgnoreMuteShortcut(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) {
    return false;
  }
  if ('isContentEditable' in target && target.isContentEditable === true) {
    return true;
  }
  if ('tagName' in target && typeof target.tagName === 'string') {
    return isEditableTag(target.tagName);
  }
  if ('nodeName' in target && typeof target.nodeName === 'string') {
    return isEditableTag(target.nodeName);
  }
  return false;
}

/**
 * Binds the global `M` mute shortcut once. Modifiers, key repeat and focused
 * text entry are all ignored so typing in the lobby, room code or dev console
 * never changes the mix (NFR-5).
 */
export function bindAudioMuteShortcut(
  audio: AudioControlTarget,
  target: AudioControlHost = defaultAudioControlHost(),
): () => void {
  const listener = (event: AudioControlEvent): void => {
    if (event.type !== undefined && event.type !== 'keydown') {
      return;
    }
    const key = event.key;
    if (key !== 'm' && key !== 'M') {
      return;
    }
    if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) {
      return;
    }
    if (event.repeat === true) {
      return;
    }
    if (shouldIgnoreMuteShortcut(event.target)) {
      return;
    }
    if (target.activeElement !== undefined && shouldIgnoreMuteShortcut(target.activeElement)) {
      return;
    }
    audio.unlock();
    audio.toggleMute();
  };
  target.addEventListener('keydown', listener);
  return () => target.removeEventListener('keydown', listener);
}

function toPercent(volume: number): number {
  if (!Number.isFinite(volume)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round(volume * 100)));
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round(value)));
}

export interface AudioControlsOptions {
  /** Start with the popover open (the Settings housing shows sliders inline). */
  readonly initiallyOpen?: boolean;
}

/** One mount of the controls; Lobby and HUD each get their own instance. */
export class AudioControls {
  private readonly audio: AudioControlTarget;
  private readonly elements: AudioControlsElements;
  private readonly host: AudioControlHost;
  private readonly unsubscribeSettings: () => void;
  private readonly sliderInputs = new Map<AudioBusId, () => void>();
  private isOpen = false;
  private pointerInside = false;

  constructor(
    audio: AudioControlTarget,
    elements: AudioControlsElements,
    host: AudioControlHost = defaultAudioControlHost(),
    options: AudioControlsOptions = {},
  ) {
    this.audio = audio;
    this.elements = elements;
    this.host = host;
    this.isOpen = options.initiallyOpen === true;

    elements.muteButton.addEventListener('click', this.handleMuteClick);
    elements.toggleButton.addEventListener('click', this.handleToggleClick);
    elements.container.addEventListener('pointerdown', this.handleContainerPointerDown);
    for (const bus of AUDIO_CONTROL_BUSES) {
      const listener = (): void => this.handleSliderInput(bus);
      this.sliderInputs.set(bus, listener);
      elements.sliders[bus].addEventListener('input', listener);
    }
    host.addEventListener('keydown', this.handleHostKeydown);
    host.addEventListener('pointerdown', this.handleHostPointerDown);

    this.unsubscribeSettings = audio.subscribe(this.render);
    this.render();
  }

  destroy(): void {
    this.unsubscribeSettings();
    this.elements.muteButton.removeEventListener('click', this.handleMuteClick);
    this.elements.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.elements.container.removeEventListener('pointerdown', this.handleContainerPointerDown);
    for (const bus of AUDIO_CONTROL_BUSES) {
      const listener = this.sliderInputs.get(bus);
      if (listener !== undefined) {
        this.elements.sliders[bus].removeEventListener('input', listener);
      }
    }
    this.sliderInputs.clear();
    this.host.removeEventListener('keydown', this.handleHostKeydown);
    this.host.removeEventListener('pointerdown', this.handleHostPointerDown);
  }

  private readonly render = (): void => {
    const settings = this.audio.getSettings();
    const muted = settings.muted === true;
    const button = this.elements.muteButton;
    button.setAttribute('aria-pressed', String(muted));
    button.textContent = muted ? 'Unmute' : 'Mute';

    this.elements.popover.hidden = !this.isOpen;
    this.elements.toggleButton.setAttribute('aria-expanded', String(this.isOpen));

    for (const bus of AUDIO_CONTROL_BUSES) {
      const percent = toPercent(settings[bus]);
      const slider = this.elements.sliders[bus];
      slider.value = String(percent);
      slider.setAttribute('aria-valuenow', String(percent));
      slider.setAttribute('aria-valuetext', `${percent}%`);
      this.elements.values[bus].textContent = `${percent}%`;
    }
  };

  private readonly handleMuteClick = (): void => {
    this.audio.unlock();
    this.audio.toggleMute();
    this.render();
  };

  private readonly handleToggleClick = (): void => {
    this.setOpen(!this.isOpen, false);
  };

  /** The container sees the event first while bubbling to the host. */
  private readonly handleContainerPointerDown = (): void => {
    this.pointerInside = true;
  };

  private readonly handleHostPointerDown = (event: AudioControlEvent): void => {
    const inside = this.pointerInside;
    this.pointerInside = false;
    if (!this.isOpen || inside || event.type === 'keydown') {
      return;
    }
    this.setOpen(false, false);
  };

  private readonly handleHostKeydown = (event: AudioControlEvent): void => {
    if (event.type !== undefined && event.type !== 'keydown') {
      return;
    }
    if (event.key === 'Escape' && this.isOpen) {
      this.setOpen(false, true);
    }
  };

  private handleSliderInput(bus: AudioBusId): void {
    const slider = this.elements.sliders[bus];
    const percent = clampPercent(Number(slider.value));
    slider.value = String(percent);
    this.audio.unlock();
    this.audio.setVolume(bus, percent / 100);
    this.render();
  }

  private setOpen(open: boolean, returnFocus: boolean): void {
    this.isOpen = open;
    this.elements.popover.hidden = !open;
    this.elements.toggleButton.setAttribute('aria-expanded', String(open));
    if (!open && returnFocus) {
      this.elements.toggleButton.focus();
    }
  }
}
