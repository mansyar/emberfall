/**
 * Keyboard input for the client-owned avatar. Keys are only read while the game
 * is running; typing in the lobby must never move anybody.
 */
import type { MovementInput } from './movement';

const KEY_BINDINGS: Readonly<Record<string, keyof MovementInput>> = {
  w: 'up',
  W: 'up',
  ArrowUp: 'up',
  s: 'down',
  S: 'down',
  ArrowDown: 'down',
  a: 'left',
  A: 'left',
  ArrowLeft: 'left',
  d: 'right',
  D: 'right',
  ArrowRight: 'right',
};

function isTextEntry(element: Element | null): boolean {
  if (element === null) {
    return false;
  }
  if (element instanceof HTMLElement && element.isContentEditable) {
    return true;
  }

  const tag = element.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON';
}

export class KeyboardInput {
  private readonly pressed = new Set<keyof MovementInput>();
  private readonly target: Window;
  private dashQueued = false;

  constructor(target: Window) {
    this.target = target;
    target.addEventListener('keydown', this.handleKeyDown);
    target.addEventListener('keyup', this.handleKeyUp);
    target.addEventListener('blur', this.handleBlur);
  }

  read(): MovementInput {
    return {
      up: this.pressed.has('up'),
      down: this.pressed.has('down'),
      left: this.pressed.has('left'),
      right: this.pressed.has('right'),
    };
  }

  /** True once per Space press; the game consumes it to start a dash. */
  consumeDash(): boolean {
    const queued = this.dashQueued;
    this.dashQueued = false;
    return queued;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (isTextEntry(document.activeElement)) {
      return;
    }

    if (event.key === ' ' || event.key === 'Spacebar') {
      // Space would otherwise scroll the page behind the playfield.
      event.preventDefault();
      if (!event.repeat) {
        this.dashQueued = true;
      }
      return;
    }

    const action = KEY_BINDINGS[event.key];
    if (action === undefined) {
      return;
    }

    // Arrow keys would otherwise scroll the page behind the playfield.
    event.preventDefault();
    this.pressed.add(action);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const action = KEY_BINDINGS[event.key];
    if (action === undefined) {
      return;
    }
    this.pressed.delete(action);
  };

  private readonly handleBlur = (): void => {
    this.pressed.clear();
    this.dashQueued = false;
  };

  destroy(): void {
    this.target.removeEventListener('keydown', this.handleKeyDown);
    this.target.removeEventListener('keyup', this.handleKeyUp);
    this.target.removeEventListener('blur', this.handleBlur);
  }
}
