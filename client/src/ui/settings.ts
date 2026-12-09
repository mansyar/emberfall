/**
 * Settings panel (FR-8, FR-10): shake intensity, UI scale, high-contrast
 * enemy outlines, the housed audio controls, and the static credits list.
 *
 * One panel mounts on the landing screen and another inside the Esc menu;
 * both share a single `SettingsStore`, so a change in either mount renders in
 * the other. Volume itself stays owned by the audio engine: the housed
 * `AudioControls` drive it directly, and the app mirrors the result into the
 * settings store. Elements are described structurally, mirroring
 * `audio-controls.ts`, so Node tests can fake them without jsdom.
 */
import { healUiScale, type GameSettings, type SettingsStore } from '../settings/settings';
import {
  AudioControls,
  type AudioControlTarget,
  type AudioControlsElements,
} from './audio-controls';

export interface SettingsToggleButton {
  addEventListener(type: 'click', listener: () => void): void;
  removeEventListener(type: 'click', listener: () => void): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

export interface SettingsPanelRegion {
  hidden: boolean | string;
}

export interface SettingsRangeInput {
  addEventListener(type: 'input', listener: () => void): void;
  removeEventListener(type: 'input', listener: () => void): void;
  value: string;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

export interface SettingsValueLabel {
  textContent: string | null;
}

export interface SettingsSelect {
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
  value: string;
}

export interface SettingsCheckbox {
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
  checked: boolean;
}

export interface SettingsPanelElements {
  readonly toggleButton: SettingsToggleButton;
  readonly panel: SettingsPanelRegion;
  readonly shakeSlider: SettingsRangeInput;
  readonly shakeValue: SettingsValueLabel;
  readonly uiScaleSelect: SettingsSelect;
  readonly outlinesToggle: SettingsCheckbox;
  readonly creditsToggle: SettingsToggleButton;
  readonly creditsPanel: SettingsPanelRegion;
  /** Housed audio controls (volume/mute), shown inline. */
  readonly audio: AudioControlsElements;
}

export interface SettingsPanelDeps {
  readonly store: Pick<SettingsStore, 'get' | 'update' | 'subscribe'>;
  readonly audio: AudioControlTarget;
}

export class SettingsPanel {
  private readonly elements: SettingsPanelElements;
  private readonly store: SettingsPanelDeps['store'];
  private readonly audioControls: AudioControls;
  private readonly unsubscribeStore: () => void;
  private open = false;
  private creditsOpen = false;

  constructor(deps: SettingsPanelDeps, elements: SettingsPanelElements) {
    this.elements = elements;
    this.store = deps.store;
    // Volume/mute live inside Settings now, with the sliders shown inline.
    this.audioControls = new AudioControls(deps.audio, elements.audio, undefined, {
      initiallyOpen: true,
    });

    elements.toggleButton.addEventListener('click', this.handleToggleClick);
    elements.creditsToggle.addEventListener('click', this.handleCreditsClick);
    elements.shakeSlider.addEventListener('input', this.handleShakeInput);
    elements.uiScaleSelect.addEventListener('change', this.handleUiScaleChange);
    elements.outlinesToggle.addEventListener('change', this.handleOutlinesChange);

    this.unsubscribeStore = deps.store.subscribe(this.render);
    this.render(deps.store.get());
  }

  destroy(): void {
    this.unsubscribeStore();
    this.audioControls.destroy();
    this.elements.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.elements.creditsToggle.removeEventListener('click', this.handleCreditsClick);
    this.elements.shakeSlider.removeEventListener('input', this.handleShakeInput);
    this.elements.uiScaleSelect.removeEventListener('change', this.handleUiScaleChange);
    this.elements.outlinesToggle.removeEventListener('change', this.handleOutlinesChange);
  }

  private readonly render = (settings: GameSettings): void => {
    const { elements } = this;
    elements.panel.hidden = !this.open;
    elements.toggleButton.setAttribute('aria-expanded', String(this.open));

    elements.shakeSlider.value = String(settings.shakePercent);
    elements.shakeSlider.setAttribute('aria-valuenow', String(settings.shakePercent));
    elements.shakeSlider.setAttribute('aria-valuetext', `${settings.shakePercent}%`);
    elements.shakeValue.textContent = `${settings.shakePercent}%`;

    elements.uiScaleSelect.value = String(settings.uiScale);
    elements.outlinesToggle.checked = settings.highContrastOutlines;

    elements.creditsPanel.hidden = !this.creditsOpen;
    elements.creditsToggle.setAttribute('aria-expanded', String(this.creditsOpen));
  };

  private readonly handleToggleClick = (): void => {
    this.open = !this.open;
    this.render(this.store.get());
  };

  private readonly handleCreditsClick = (): void => {
    this.creditsOpen = !this.creditsOpen;
    this.render(this.store.get());
  };

  private readonly handleShakeInput = (): void => {
    const percent = Number(this.elements.shakeSlider.value);
    this.store.update({ shakePercent: Number.isFinite(percent) ? percent : 100 });
  };

  private readonly handleUiScaleChange = (): void => {
    const scale = Number(this.elements.uiScaleSelect.value);
    // `healUiScale` rejects anything but 1 / 1.5 / 2.
    this.store.update({ uiScale: healUiScale(scale) });
  };

  private readonly handleOutlinesChange = (): void => {
    this.store.update({ highContrastOutlines: this.elements.outlinesToggle.checked === true });
  };
}
