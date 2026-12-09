/**
 * Settings panel (FR-8, FR-10): shake intensity, UI scale, high-contrast
 * enemy outlines, the housed audio controls, the static credits list, and
 * press-to-bind keyboard remapping (FR-9).
 *
 * One panel mounts on the landing screen and another inside the Esc menu;
 * both share a single `SettingsStore`, so a change in either mount renders in
 * the other. Volume itself stays owned by the audio engine: the housed
 * `AudioControls` drive it directly, and the app mirrors the result into the
 * settings store. Elements are described structurally, mirroring
 * `audio-controls.ts`, so Node tests can fake them without jsdom.
 *
 * Capture: while a bind is armed, the panel listens for keydown in the
 * capture phase on the window/document. That ordering is load-bearing — the
 * event is swallowed (preventDefault + stopPropagation) before gameplay
 * input or the Esc-menu toggle can see it, so Escape cancels the capture
 * only and never opens the menu or toggles pause.
 */
import {
  applyBinding,
  BINDABLE_ACTIONS,
  formatBindingKey,
  formatBindingKeys,
  healUiScale,
  normalizeBindingKey,
  type BindableAction,
  type GameSettings,
  type SettingsStore,
} from '../settings/settings';
import {
  AudioControls,
  type AudioControlTarget,
  type AudioControlsElements,
} from './audio-controls';

/** Player-facing label for each remappable action. */
export const BINDABLE_ACTION_LABELS: Readonly<Record<BindableAction, string>> = {
  moveUp: 'Move up',
  moveDown: 'Move down',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  dash: 'Dash',
  interact: 'Interact',
  helpPing: 'Help ping',
};

export interface SettingsToggleButton {
  addEventListener(type: 'click', listener: () => void): void;
  removeEventListener(type: 'click', listener: () => void): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

export interface SettingsBindButton extends SettingsToggleButton {
  textContent: string | null;
  /** Optional so test fakes need not implement it; used to drop button focus. */
  blur?: () => void;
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

/**
 * Minimal key-event surface for capture; all fields optional so real
 * `KeyboardEvent`s and plain test events are both assignable.
 */
export interface SettingsKeyEvent {
  readonly key?: string;
  readonly repeat?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

/** Global key surface the capture listener attaches to (window or document). */
export interface SettingsKeyTarget {
  addEventListener(
    type: 'keydown',
    listener: (event: SettingsKeyEvent) => void,
    options?: { capture?: boolean },
  ): void;
  removeEventListener(
    type: 'keydown',
    listener: (event: SettingsKeyEvent) => void,
    options?: { capture?: boolean },
  ): void;
}

function defaultSettingsKeyTarget(): SettingsKeyTarget {
  const globalWindow: Window | undefined = globalThis.window;
  if (globalWindow !== undefined) {
    return globalWindow;
  }
  const doc: Document | undefined = globalThis.document;
  if (doc !== undefined) {
    return doc;
  }
  // Headless/unit environment: no global key events to observe.
  return {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
}

const CAPTURE_LISTENER_OPTIONS = { capture: true } as const;

/** Modifier-only presses never bind; they keep the capture armed. */
const MODIFIER_ONLY_KEYS: ReadonlySet<string> = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'Dead',
]);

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
  /**
   * Press-to-bind buttons, one per remappable action. Optional so older
   * fixtures without the markup still mount (no capture UI then).
   */
  readonly bindings?: Readonly<Record<BindableAction, SettingsBindButton>>;
  /** One-line capture/conflict feedback under the bind rows. */
  readonly bindingStatus?: SettingsValueLabel;
}

export interface SettingsPanelDeps {
  readonly store: Pick<SettingsStore, 'get' | 'update' | 'subscribe'>;
  readonly audio: AudioControlTarget;
  /** Capture key surface; defaults to the global window/document. */
  readonly keyTarget?: SettingsKeyTarget;
}

export class SettingsPanel {
  private readonly elements: SettingsPanelElements;
  private readonly store: SettingsPanelDeps['store'];
  private readonly audioControls: AudioControls;
  private readonly keyTarget: SettingsKeyTarget;
  private readonly unsubscribeStore: () => void;
  private readonly bindClickHandlers = new Map<BindableAction, () => void>();
  private open = false;
  private creditsOpen = false;
  private capturingAction: BindableAction | null = null;
  private bindingMessage = '';

  constructor(deps: SettingsPanelDeps, elements: SettingsPanelElements) {
    this.elements = elements;
    this.store = deps.store;
    this.keyTarget = deps.keyTarget ?? defaultSettingsKeyTarget();
    // Volume/mute live inside Settings now, with the sliders shown inline.
    this.audioControls = new AudioControls(deps.audio, elements.audio, undefined, {
      initiallyOpen: true,
    });

    elements.toggleButton.addEventListener('click', this.handleToggleClick);
    elements.creditsToggle.addEventListener('click', this.handleCreditsClick);
    elements.shakeSlider.addEventListener('input', this.handleShakeInput);
    elements.uiScaleSelect.addEventListener('change', this.handleUiScaleChange);
    elements.outlinesToggle.addEventListener('change', this.handleOutlinesChange);

    if (elements.bindings !== undefined) {
      for (const action of BINDABLE_ACTIONS) {
        const handler = (): void => this.startCapture(action);
        this.bindClickHandlers.set(action, handler);
        elements.bindings[action].addEventListener('click', handler);
      }
    }
    this.keyTarget.addEventListener('keydown', this.handleCaptureKeyDown, CAPTURE_LISTENER_OPTIONS);

    this.unsubscribeStore = deps.store.subscribe(this.render);
    this.render(deps.store.get());
  }

  /** The action currently capturing a key press, or null when idle. */
  get captureAction(): BindableAction | null {
    return this.capturingAction;
  }

  destroy(): void {
    this.capturingAction = null;
    this.keyTarget.removeEventListener(
      'keydown',
      this.handleCaptureKeyDown,
      CAPTURE_LISTENER_OPTIONS,
    );
    if (this.elements.bindings !== undefined) {
      for (const action of BINDABLE_ACTIONS) {
        const handler = this.bindClickHandlers.get(action);
        if (handler !== undefined) {
          this.elements.bindings[action].removeEventListener('click', handler);
        }
      }
    }
    this.unsubscribeStore();
    this.audioControls.destroy();
    this.elements.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.elements.creditsToggle.removeEventListener('click', this.handleCreditsClick);
    this.elements.shakeSlider.removeEventListener('input', this.handleShakeInput);
    this.elements.uiScaleSelect.removeEventListener('change', this.handleUiScaleChange);
    this.elements.outlinesToggle.removeEventListener('change', this.handleOutlinesChange);
  }

  private startCapture(action: BindableAction): void {
    this.capturingAction = action;
    this.bindingMessage = `Press a key for ${BINDABLE_ACTION_LABELS[action]} — Esc cancels`;
    // A focused button would turn a Space bind into a click on keyup and
    // re-arm the capture; dropping focus keeps the press a pure keydown.
    this.elements.bindings?.[action]?.blur?.();
    this.render(this.store.get());
  }

  /**
   * Disarm an in-flight bind capture without binding anything. Public so the
   * composition root can call it on external hide paths (Esc menu hidden,
   * lobby hidden on game start): a capture must never stay invisibly armed
   * after its panel is gone, swallowing the next gameplay keypress. No-op
   * when nothing is capturing, so hide paths that run per snapshot stay cheap.
   */
  cancelCapture(): void {
    if (this.capturingAction === null) {
      return;
    }
    this.capturingAction = null;
    this.bindingMessage = '';
    this.render(this.store.get());
  }

  private readonly handleCaptureKeyDown = (event: SettingsKeyEvent): void => {
    const action = this.capturingAction;
    if (action === null) {
      return;
    }
    // Swallow every press while armed: gameplay input and the Esc menu must
    // never see a capture keydown (Escape included).
    event.preventDefault?.();
    event.stopPropagation?.();

    // Discrete presses only: key auto-repeat never binds and never cancels.
    if (event.repeat === true) {
      return;
    }
    if (event.key === 'Escape') {
      this.cancelCapture();
      return;
    }
    // Browser/OS shortcuts are not binds; keep capturing through them.
    if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) {
      return;
    }
    if (event.key !== undefined && MODIFIER_ONLY_KEYS.has(event.key)) {
      return;
    }

    const result = applyBinding(this.store.get().bindings, action, event.key);
    if (result.status === 'bound') {
      this.capturingAction = null;
      this.bindingMessage = '';
      this.store.update({ bindings: result.bindings });
      this.render(this.store.get());
      return;
    }
    if (result.status === 'conflict') {
      const key = normalizeBindingKey(event.key) ?? event.key ?? '';
      this.bindingMessage =
        `${formatBindingKey(key)} is already bound to ${BINDABLE_ACTION_LABELS[result.conflictWith]}. ` +
        `Press another key, or Esc to cancel.`;
    } else {
      this.bindingMessage = 'That key cannot be bound. Press another key, or Esc to cancel.';
    }
    this.render(this.store.get());
  };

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

    if (elements.bindings !== undefined) {
      for (const action of BINDABLE_ACTIONS) {
        const button = elements.bindings[action];
        const capturing = this.capturingAction === action;
        button.textContent = capturing
          ? 'Press a key…'
          : formatBindingKeys(settings.bindings[action]);
        button.setAttribute('aria-pressed', String(capturing));
        button.setAttribute(
          'aria-label',
          `${BINDABLE_ACTION_LABELS[action]}: ${formatBindingKeys(settings.bindings[action])}. Activate to rebind.`,
        );
      }
    }
    if (elements.bindingStatus !== undefined) {
      elements.bindingStatus.textContent = this.bindingMessage;
    }

    elements.creditsPanel.hidden = !this.creditsOpen;
    elements.creditsToggle.setAttribute('aria-expanded', String(this.creditsOpen));
  };

  private readonly handleToggleClick = (): void => {
    this.open = !this.open;
    if (!this.open && this.capturingAction !== null) {
      // Closing the panel must not leave a hidden capture armed.
      this.capturingAction = null;
      this.bindingMessage = '';
    }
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
