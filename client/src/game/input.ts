/**
 * Keyboard input for the client-owned avatar. Keys are only read while the game
 * is running; typing in the lobby must never move anybody.
 *
 * Remappable actions (move x4, dash, interact, help-ping) dispatch through the
 * binding map from the settings store (FR-9); the map can be swapped live via
 * {@link KeyboardInput.setBindings} without restarting the listeners. Escape
 * stays fixed: it always reaches {@link KeyboardInput.onEscape} (the settings
 * capture flow intercepts Escape earlier, in the capture phase, so it can
 * cancel a bind without opening the menu).
 */
import {
  healBindings,
  normalizeBindingKey,
  type BindableAction,
  type KeyBindings,
} from '../settings/settings';

import type { MovementInput } from './movement';

function isTextEntry(element: Element | null): boolean {
  if (element === null) {
    return false;
  }
  if ('isContentEditable' in element && element.isContentEditable === true) {
    return true;
  }

  const tag = element.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON';
}

export class KeyboardInput {
  private readonly pressedKeys = new Set<string>();
  private readonly target: Window;
  private actionByKey = new Map<string, BindableAction>();
  private bindings: KeyBindings;
  private dashQueued = false;
  private pingQueued = false;
  private paused = false;
  /** Fired on Escape keydown (also while paused, so Esc can resume). */
  onEscape: (() => void) | null = null;
  /** Fired when the document becomes hidden (tab/window switch). */
  onHidden: (() => void) | null = null;

  constructor(target: Window, initialBindings?: unknown) {
    this.target = target;
    this.bindings = healBindings(initialBindings);
    this.rebuildActionMap();
    target.addEventListener('keydown', this.handleKeyDown);
    target.addEventListener('keyup', this.handleKeyUp);
    target.addEventListener('blur', this.handleBlur);
    target.document.addEventListener('visibilitychange', this.handleVisibility);
  }

  /** Current bindings (a copy; normalized and complete). */
  getBindings(): KeyBindings {
    return healBindings(this.bindings);
  }

  /**
   * Apply a new binding map live, without restarting the listeners. Held keys
   * are forgotten: their keyup may name a key the new map no longer binds, and
   * a stuck direction is worse than a dropped hold.
   */
  setBindings(bindings: unknown): void {
    this.bindings = healBindings(bindings);
    this.rebuildActionMap();
    this.pressedKeys.clear();
  }

  read(): MovementInput {
    return {
      up: this.isActionHeld('moveUp'),
      down: this.isActionHeld('moveDown'),
      left: this.isActionHeld('moveLeft'),
      right: this.isActionHeld('moveRight'),
    };
  }

  /** True once per dash-key press; the game consumes it to start a dash. */
  consumeDash(): boolean {
    const queued = this.dashQueued;
    this.dashQueued = false;
    return queued;
  }

  /** While the interact key is held, a revive/stoke channel runs. */
  readInteract(): boolean {
    return this.isActionHeld('interact');
  }

  /**
   * Suppress gameplay input while the server reports a solo pause. Escape
   * still reaches {@link onEscape} so the player can resume.
   */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.handleBlur();
    }
  }

  /** True once per help-ping press; the game consumes it for the Help ping. */
  consumePing(): boolean {
    const queued = this.pingQueued;
    this.pingQueued = false;
    return queued;
  }

  private rebuildActionMap(): void {
    const map = new Map<string, BindableAction>();
    for (const action of Object.keys(this.bindings) as BindableAction[]) {
      for (const key of this.bindings[action]) {
        map.set(key, action);
      }
    }
    this.actionByKey = map;
  }

  private isActionHeld(action: BindableAction): boolean {
    for (const key of this.bindings[action]) {
      if (this.pressedKeys.has(key)) {
        return true;
      }
    }
    return false;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      // Auto-repeat must not re-fire: a held Escape would toggle the menu (and
      // solo pause) repeatedly, and leak past a capture cancel that the first
      // discrete press already consumed.
      if (!event.repeat) {
        this.onEscape?.();
      }
      return;
    }

    if (isTextEntry(this.target.document.activeElement)) {
      return;
    }

    if (this.paused) {
      return;
    }

    const key = normalizeBindingKey(event.key) ?? event.key;
    const action = this.actionByKey.get(key);
    if (action === undefined) {
      return;
    }

    // Space and the arrow keys would otherwise scroll or activate behind the
    // playfield; any bound use of them keeps the default suppressed.
    if (key === ' ' || key.startsWith('Arrow')) {
      event.preventDefault();
    }

    // Dash and help-ping are edge-triggered: auto-repeat must not re-fire.
    if (action === 'dash' && !event.repeat) {
      this.dashQueued = true;
    }
    if (action === 'helpPing' && !event.repeat) {
      this.pingQueued = true;
    }

    this.pressedKeys.add(key);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const key = normalizeBindingKey(event.key) ?? event.key;
    this.pressedKeys.delete(key);
  };

  private readonly handleBlur = (): void => {
    this.pressedKeys.clear();
    this.dashQueued = false;
    this.pingQueued = false;
  };

  private readonly handleVisibility = (): void => {
    if (this.target.document.hidden) {
      this.handleBlur();
      this.onHidden?.();
    }
  };

  destroy(): void {
    this.target.removeEventListener('keydown', this.handleKeyDown);
    this.target.removeEventListener('keyup', this.handleKeyUp);
    this.target.removeEventListener('blur', this.handleBlur);
    this.target.document.removeEventListener('visibilitychange', this.handleVisibility);
  }
}
