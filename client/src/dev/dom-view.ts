/**
 * DOM binding for the dev console. Kept apart from the controller so the
 * controller can be tested without a DOM and this file stays a thin adapter.
 */
import type { DevConsoleBindings, DevConsoleKeyEvent, DevConsoleView } from './console';

const TOGGLE_KEY = '`';

function toKeyEvent(event: KeyboardEvent): DevConsoleKeyEvent {
  return {
    key: event.key,
    preventDefault: () => event.preventDefault(),
  };
}

export class DomDevConsoleView implements DevConsoleView {
  private constructor(
    private readonly doc: Document,
    private readonly root: HTMLElement,
    private readonly log: HTMLElement,
    private readonly form: HTMLFormElement,
    private readonly input: HTMLInputElement,
  ) {}

  /** Returns null when the markup is missing, so a stale bundle cannot crash. */
  static fromDocument(doc: Document = document): DomDevConsoleView | null {
    const root = doc.getElementById('dev-console');
    const log = doc.getElementById('dev-console-log');
    const form = doc.getElementById('dev-console-form');
    const input = doc.getElementById('dev-console-input');
    if (
      !(root instanceof HTMLElement) ||
      !(log instanceof HTMLElement) ||
      !(form instanceof HTMLFormElement) ||
      !(input instanceof HTMLInputElement)
    ) {
      return null;
    }
    return new DomDevConsoleView(doc, root, log, form, input);
  }

  show(): void {
    this.root.hidden = false;
  }

  hide(): void {
    this.root.hidden = true;
  }

  setLog(text: string): void {
    this.log.textContent = text;
    this.log.scrollTop = this.log.scrollHeight;
  }

  readInput(): string {
    return this.input.value;
  }

  writeInput(value: string): void {
    this.input.value = value;
  }

  focusInput(): void {
    this.input.focus({ preventScroll: true });
  }

  blurInput(): void {
    this.input.blur();
  }

  bind(bindings: DevConsoleBindings): () => void {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
        return;
      }
      if (event.key === TOGGLE_KEY) {
        event.preventDefault();
        bindings.toggle();
        return;
      }
      if (event.key === 'Escape' && !this.root.hidden) {
        event.preventDefault();
        bindings.close();
      }
    };
    const onFormSubmit = (event: SubmitEvent): void => {
      event.preventDefault();
      bindings.submit();
    };
    const onInputKeyDown = (event: KeyboardEvent): void => {
      bindings.inputKey(toKeyEvent(event));
    };

    this.doc.addEventListener('keydown', onKeyDown);
    this.form.addEventListener('submit', onFormSubmit);
    this.input.addEventListener('keydown', onInputKeyDown);

    return () => {
      this.doc.removeEventListener('keydown', onKeyDown);
      this.form.removeEventListener('submit', onFormSubmit);
      this.input.removeEventListener('keydown', onInputKeyDown);
    };
  }
}
