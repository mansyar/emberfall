/**
 * The `?dev=1` command console controller.
 *
 * It owns open/close, the bounded transcript, history recall, Tab completion,
 * and request/result matching. All DOM access sits behind `DevConsoleView`, so
 * this module is unit-tested with a fake view and Node needs no DOM. The
 * WebSocket is injected too: the console never enables itself, and `main`
 * creates it only after a joined room with the flag.
 */
import { completeDevCommand } from './autocomplete';
import { DEV_COMMAND_MAX, type DevEventFrame, type DevResultFrame } from './frames';
import { DevHistory } from './history';

/** How many transcript lines the overlay keeps. */
export const DEV_LOG_LINES = 200;

/** How long a command may wait for its `devResult` before rejecting. */
export const DEV_REQUEST_TIMEOUT_MS = 5000;

/**
 * The server's exact refusal when `DEV_TOOLS` is off: a joined client's text
 * frame is rejected because frames must be binary.
 */
export const DEV_TOOLS_DISABLED_ERROR = 'Frames must be binary.';

/**
 * True only for the server's gate-off refusal. Any other protocol error must
 * leave in-flight commands to their normal timeout.
 */
export function isDevToolsDisabledError(message: string): boolean {
  return message === DEV_TOOLS_DISABLED_ERROR;
}

/** The parts of a keydown the console reacts to. */
export interface DevConsoleKeyEvent {
  readonly key: string;
  preventDefault(): void;
}

/** Handlers the view attaches to its window, form, and input. */
export interface DevConsoleBindings {
  toggle(): void;
  close(): void;
  submit(): void;
  inputKey(event: DevConsoleKeyEvent): void;
}

/** The overlay as the controller sees it. */
export interface DevConsoleView {
  show(): void;
  hide(): void;
  setLog(text: string): void;
  readInput(): string;
  writeInput(value: string): void;
  focusInput(): void;
  blurInput(): void;
  /** Attaches listeners and returns their detacher. */
  bind(bindings: DevConsoleBindings): () => void;
}

type TimerHandle = unknown;

export interface DevConsoleOptions {
  readonly view: DevConsoleView;
  readonly send: (command: string, requestId: string) => boolean;
  readonly isConnected: () => boolean;
  readonly requestTimeoutMs?: number;
  readonly setTimer?: (callback: () => void, ms: number) => TimerHandle;
  readonly clearTimer?: (handle: TimerHandle) => void;
}

interface PendingRequest {
  readonly resolve: (frame: DevResultFrame) => void;
  readonly reject: (error: Error) => void;
  readonly timer: TimerHandle;
}

function formatEventValue(value: unknown): string {
  if (typeof value === 'boolean') {
    return value ? 'on' : 'off';
  }
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value) ?? String(value);
}

export class DevConsole {
  private readonly view: DevConsoleView;
  private readonly sendCommand: DevConsoleOptions['send'];
  private readonly isConnected: DevConsoleOptions['isConnected'];
  private readonly timeoutMs: number;
  private readonly setTimer: NonNullable<DevConsoleOptions['setTimer']>;
  private readonly clearTimer: NonNullable<DevConsoleOptions['clearTimer']>;
  private readonly history = new DevHistory();
  private readonly pending = new Map<string, PendingRequest>();
  private readonly unbind: () => void;
  private logLines: string[] = [];
  private open = false;
  private destroyed = false;
  private nextRequestId = 1;

  constructor(options: DevConsoleOptions) {
    this.view = options.view;
    this.sendCommand = options.send;
    this.isConnected = options.isConnected;
    this.timeoutMs = options.requestTimeoutMs ?? DEV_REQUEST_TIMEOUT_MS;
    this.setTimer = options.setTimer ?? ((callback, ms) => globalThis.setTimeout(callback, ms));
    this.clearTimer =
      options.clearTimer ??
      ((handle) => {
        // The handle is whatever the matching setter returned.
        globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
      });

    this.view.setLog('');
    this.view.hide();
    this.unbind = this.view.bind({
      toggle: () => this.toggle(),
      close: () => this.close(),
      submit: () => this.submit(),
      inputKey: (event) => this.handleInputKey(event),
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(): void {
    if (this.destroyed) {
      return;
    }
    if (this.open) {
      this.close();
    } else {
      this.openConsole();
    }
  }

  openConsole(): void {
    if (this.destroyed || this.open) {
      return;
    }
    this.open = true;
    this.view.show();
    this.view.focusInput();
  }

  close(): void {
    if (!this.open) {
      return;
    }
    this.open = false;
    this.view.hide();
    this.view.blurInput();
  }

  /** Runs the input's command and discards the promise; failures hit the log. */
  submit(): void {
    const command = this.view.readInput();
    this.view.writeInput('');
    void this.request(command).catch(() => {
      // `request` already appended the failure to the transcript.
    });
  }

  /**
   * Sends one command and resolves with its result, rejects on a server error,
   * after five seconds, or once the socket is closed.
   */
  request(command: string): Promise<DevResultFrame> {
    if (this.destroyed) {
      return Promise.reject(new Error('The dev console is closed.'));
    }

    const trimmed = command.trim();
    if (trimmed.length === 0) {
      return Promise.reject(new Error('Enter a dev command first.'));
    }
    if (trimmed.length > DEV_COMMAND_MAX) {
      return Promise.reject(new Error(`Dev commands are at most ${DEV_COMMAND_MAX} characters.`));
    }

    const requestId = `dev-${this.nextRequestId}`;
    this.nextRequestId += 1;
    this.history.push(trimmed);
    this.append(`> ${trimmed}`);

    if (!this.isConnected()) {
      const error = new Error('The server is not connected.');
      this.append(`error offline: ${error.message}`);
      return Promise.reject(error);
    }

    return new Promise<DevResultFrame>((resolve, reject) => {
      const timer = this.setTimer(() => {
        if (!this.pending.has(requestId)) {
          return;
        }
        this.pending.delete(requestId);
        const error = new Error(`Dev command timed out after ${this.timeoutMs} ms.`);
        this.append(`error timeout: ${error.message}`);
        reject(error);
      }, this.timeoutMs);

      this.pending.set(requestId, { resolve, reject, timer });

      if (this.destroyed || !this.sendCommand(trimmed, requestId)) {
        this.clearTimer(timer);
        this.pending.delete(requestId);
        const error = new Error('The socket is not open.');
        this.append(`error offline: ${error.message}`);
        reject(error);
      }
    });
  }

  /** Resolves the matching request, or appends an unmatched result anyway. */
  handleResult(frame: DevResultFrame): void {
    const pending = frame.requestId === undefined ? undefined : this.pending.get(frame.requestId);
    if (pending !== undefined && frame.requestId !== undefined) {
      this.clearTimer(pending.timer);
      this.pending.delete(frame.requestId);
    }

    if (frame.ok) {
      this.appendResult(frame);
      pending?.resolve(frame);
      return;
    }

    const message = frame.message ?? 'The dev command failed.';
    const detail = frame.error === undefined ? message : `${frame.error}: ${message}`;
    this.append(`error ${detail}`);
    pending?.reject(new Error(detail));
  }

  /** Appends e.g. `event invulnerable <playerId> on`. */
  handleEvent(frame: DevEventFrame): void {
    const parts = [`event ${frame.event}`];
    for (const [key, value] of Object.entries(frame)) {
      if (key === 'type' || key === 'event') {
        continue;
      }
      parts.push(formatEventValue(value));
    }
    this.append(parts.join(' '));
  }

  /**
   * Rejects every in-flight request because the server refused dev traffic.
   * The reason is recorded once, even when nothing was waiting, so the player
   * sees why their command went unanswered.
   */
  failPending(message: string): void {
    for (const [requestId, pending] of this.pending) {
      this.clearTimer(pending.timer);
      this.pending.delete(requestId);
      pending.reject(new Error(message));
    }
    this.append(`error disabled: ${message}`);
  }

  /** Stops listening and rejects anything still waiting on a result. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.unbind();
    for (const [requestId, pending] of this.pending) {
      this.clearTimer(pending.timer);
      this.pending.delete(requestId);
      pending.reject(new Error('The dev console was closed.'));
    }
    this.close();
  }

  private handleInputKey(event: DevConsoleKeyEvent): void {
    switch (event.key) {
      case 'ArrowUp': {
        event.preventDefault();
        const recalled = this.history.up(this.view.readInput());
        if (recalled !== null) {
          this.view.writeInput(recalled);
        }
        return;
      }
      case 'ArrowDown': {
        event.preventDefault();
        const recalled = this.history.down();
        if (recalled !== null) {
          this.view.writeInput(recalled);
        }
        return;
      }
      case 'Tab': {
        event.preventDefault();
        const completed = completeDevCommand(this.view.readInput());
        if (completed !== null) {
          this.view.writeInput(completed);
        }
        return;
      }
      case 'Escape': {
        event.preventDefault();
        this.close();
        return;
      }
      default:
        return;
    }
  }

  private appendResult(frame: DevResultFrame): void {
    if (frame.output !== undefined && frame.output.length > 0) {
      this.append(frame.output);
    }
    if (frame.data !== undefined) {
      this.append(JSON.stringify(frame.data, null, 2));
    }
  }

  private append(text: string): void {
    this.logLines.push(...text.split('\n'));
    while (this.logLines.length > DEV_LOG_LINES) {
      this.logLines.shift();
    }
    this.view.setLog(this.logLines.join('\n'));
  }
}
