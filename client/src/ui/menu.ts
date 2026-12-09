/**
 * The Esc menu / solo-pause overlay shell (FR-5, FR-10): Resume, a Settings
 * slot, and Leave. Esc opens it in solo (which also pauses the server sim)
 * and in co-op (menu only — co-op never pauses). Settings itself mounts into
 * the slot in Phase 3; this shell only reserves the mount point.
 */

export interface EscMenuElements {
  readonly container: HTMLElement;
  readonly title: HTMLElement;
  readonly resume: HTMLButtonElement;
  readonly leave: HTMLButtonElement;
  /** Mount point for the Phase 3 Settings controls. */
  readonly settingsSlot: HTMLElement;
}

export interface EscMenuCallbacks {
  readonly onResume: () => void;
  readonly onLeave: () => void;
}

export class EscMenu {
  private readonly elements: EscMenuElements;
  private readonly callbacks: EscMenuCallbacks;

  constructor(elements: EscMenuElements, callbacks: EscMenuCallbacks) {
    this.elements = elements;
    this.callbacks = callbacks;
    elements.resume.addEventListener('click', this.handleResume);
    elements.leave.addEventListener('click', this.handleLeave);
  }

  /** Where Phase 3 mounts the Settings controls. */
  get settingsSlot(): HTMLElement {
    return this.elements.settingsSlot;
  }

  show(paused: boolean): void {
    this.elements.container.hidden = false;
    this.elements.title.textContent = paused ? 'Paused' : 'Menu';
    this.elements.resume.textContent = paused ? 'Resume' : 'Close';
  }

  hide(): void {
    this.elements.container.hidden = true;
  }

  private readonly handleResume = (): void => {
    this.callbacks.onResume();
  };

  private readonly handleLeave = (): void => {
    this.callbacks.onLeave();
  };
}
