import { describe, expect, it } from 'vitest';

import {
  DevConsole,
  isDevToolsDisabledError,
  type DevConsoleBindings,
  type DevConsoleKeyEvent,
  type DevConsoleView,
} from '../../client/src/dev/console';

function key(name: string): DevConsoleKeyEvent {
  return { key: name, preventDefault: () => undefined };
}

class FakeView implements DevConsoleView {
  visible = false;
  log = '';
  input = '';
  focusCount = 0;
  blurCount = 0;
  detached = false;
  bindings!: DevConsoleBindings;

  show(): void {
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }

  setLog(text: string): void {
    this.log = text;
  }

  readInput(): string {
    return this.input;
  }

  writeInput(value: string): void {
    this.input = value;
  }

  focusInput(): void {
    this.focusCount += 1;
  }

  blurInput(): void {
    this.blurCount += 1;
  }

  bind(bindings: DevConsoleBindings): () => void {
    this.bindings = bindings;
    return () => {
      this.detached = true;
    };
  }

  toggle(): void {
    this.bindings.toggle();
  }

  submit(): void {
    this.bindings.submit();
  }

  press(name: string): void {
    this.bindings.inputKey(key(name));
  }
}

class FakeTimers {
  private nextId = 1;
  private readonly tasks = new Map<number, () => void>();

  readonly set = (callback: () => void): unknown => {
    const id = this.nextId;
    this.nextId += 1;
    this.tasks.set(id, callback);
    return id;
  };

  readonly clear = (handle: unknown): void => {
    if (typeof handle === 'number') {
      this.tasks.delete(handle);
    }
  };

  get size(): number {
    return this.tasks.size;
  }

  runAll(): void {
    for (const [id, callback] of this.tasks) {
      this.tasks.delete(id);
      callback();
    }
  }
}

function setup() {
  const view = new FakeView();
  const timers = new FakeTimers();
  const sent: Array<{ command: string; requestId: string }> = [];
  let connected = true;

  const dev = new DevConsole({
    view,
    send: (command, requestId) => {
      if (!connected) {
        return false;
      }
      sent.push({ command, requestId });
      return true;
    },
    isConnected: () => connected,
    setTimer: timers.set,
    clearTimer: timers.clear,
  });

  return {
    view,
    timers,
    sent,
    dev,
    disconnect: () => {
      connected = false;
    },
  };
}

describe('DevConsole overlay', () => {
  it('toggles between closed and open, focusing then blurring the input', () => {
    const { dev, view } = setup();

    expect(dev.isOpen).toBe(false);
    expect(view.visible).toBe(false);

    view.toggle();
    expect(dev.isOpen).toBe(true);
    expect(view.visible).toBe(true);
    expect(view.focusCount).toBe(1);

    view.toggle();
    expect(dev.isOpen).toBe(false);
    expect(view.visible).toBe(false);
    expect(view.blurCount).toBe(1);
  });

  it('submits exactly one trimmed frame and echoes the command', () => {
    const { dev, sent, view } = setup();

    view.input = '  state  ';
    view.submit();

    expect(sent).toEqual([{ command: 'state', requestId: 'dev-1' }]);
    expect(view.input).toBe('');
    expect(view.log).toContain('> state');
    expect(dev.isOpen).toBe(false);
  });

  it('does not send an empty or whitespace-only submit', () => {
    const { sent, view } = setup();

    view.submit();
    view.input = '   ';
    view.submit();

    expect(sent).toEqual([]);
  });

  it('resolves the matching request and renders output and data', async () => {
    const { dev, view } = setup();

    const promise = dev.request('state');
    expect(view.log).toContain('> state');

    dev.handleResult({
      type: 'devResult',
      ok: true,
      requestId: 'dev-1',
      output: 'night 2',
      data: { night: 2 },
    });

    await expect(promise).resolves.toMatchObject({ ok: true, requestId: 'dev-1' });
    expect(view.log).toContain('night 2');
    expect(view.log).toContain('"night": 2');
  });

  it('still logs a result that matches no pending request', () => {
    const { dev, view } = setup();

    dev.handleResult({
      type: 'devResult',
      ok: true,
      requestId: 'dev-99',
      output: 'orphan output',
    });

    expect(view.log).toContain('orphan output');
  });

  it('rejects a failed result with its code and message', async () => {
    const { dev, view } = setup();

    const promise = dev.request('set nope');
    const expectation = expect(promise).rejects.toThrow('invalid_args: unknown setting');
    dev.handleResult({
      type: 'devResult',
      ok: false,
      requestId: 'dev-1',
      error: 'invalid_args',
      message: 'unknown setting',
    });

    await expectation;
    expect(view.log).toContain('error invalid_args: unknown setting');
  });

  it('rejects after five seconds without a result', async () => {
    const { dev, timers, view } = setup();

    const promise = dev.request('state');
    const expectation = expect(promise).rejects.toThrow(/timed out after 5000 ms/);

    timers.runAll();

    await expectation;
    expect(timers.size).toBe(0);
    expect(view.log).toContain('error timeout');
  });

  it('fails every pending request when the server disables dev tools', async () => {
    const { dev, timers, view } = setup();

    const first = dev.request('state');
    const second = dev.request('night 4');
    const disabled = expect(first).rejects.toThrow('Dev tools are disabled on this server');
    const alsoDisabled = expect(second).rejects.toThrow('Dev tools are disabled on this server');

    dev.failPending('Dev tools are disabled on this server (start it with DEV_TOOLS=1).');

    await Promise.all([disabled, alsoDisabled]);
    expect(timers.size).toBe(0);
    expect(view.log).toContain(
      'error disabled: Dev tools are disabled on this server (start it with DEV_TOOLS=1).',
    );
  });

  it('records the disabled reason even when no request is pending', () => {
    const { dev, view } = setup();

    dev.failPending('Dev tools are disabled on this server (start it with DEV_TOOLS=1).');
    dev.failPending('Dev tools are disabled on this server (start it with DEV_TOOLS=1).');

    expect(view.log.split('\n')).toHaveLength(2);
  });

  it('rejects immediately when the socket is closed', async () => {
    const { dev, disconnect, sent, view } = setup();
    disconnect();

    await expect(dev.request('state')).rejects.toThrow('not connected');
    expect(sent).toEqual([]);
    expect(view.log).toContain('> state');
    expect(view.log).toContain('error offline');
  });

  it('rejects a command over the 512-character limit without sending', async () => {
    const { dev, sent } = setup();

    await expect(dev.request(`state ${'x'.repeat(520)}`)).rejects.toThrow('at most 512 characters');
    expect(sent).toEqual([]);
  });

  it('recalls history with the arrow keys and preserves the draft', () => {
    const { dev, view } = setup();

    view.input = 'state';
    view.submit();
    view.input = 'night 2';
    view.submit();

    view.input = 'draft';
    view.press('ArrowUp');
    expect(view.input).toBe('night 2');
    view.press('ArrowUp');
    expect(view.input).toBe('state');
    view.press('ArrowDown');
    expect(view.input).toBe('night 2');
    view.press('ArrowDown');
    expect(view.input).toBe('draft');
    expect(dev.isOpen).toBe(false);
  });

  it('completes the input with Tab and closes on Escape', () => {
    const { dev, view } = setup();
    view.toggle();

    view.input = 'card qu';
    view.press('Tab');
    expect(view.input).toBe('card quick_hands');

    view.press('Escape');
    expect(dev.isOpen).toBe(false);
    expect(view.blurCount).toBe(1);
  });

  it('formats invulnerability events with on/off values', () => {
    const { dev, view } = setup();

    dev.handleEvent({
      type: 'devEvent',
      event: 'invulnerable',
      playerId: 'p1',
      on: true,
    });
    dev.handleEvent({
      type: 'devEvent',
      event: 'invulnerable',
      playerId: 'p1',
      on: false,
    });

    expect(view.log).toContain('event invulnerable p1 on');
    expect(view.log).toContain('event invulnerable p1 off');
  });

  it('caps the transcript at 200 lines', () => {
    const { view } = setup();

    for (let index = 0; index < 205; index += 1) {
      view.input = `state ${index}`;
      view.submit();
    }

    const lines = view.log.split('\n');
    expect(lines).toHaveLength(200);
    expect(lines[0]).toBe('> state 5');
    expect(lines.at(-1)).toBe('> state 204');
  });

  it('destroys listeners and rejects outstanding requests', async () => {
    const { dev, timers, view } = setup();

    const promise = dev.request('state');
    const expectation = expect(promise).rejects.toThrow('dev console was closed');

    dev.destroy();

    await expectation;
    expect(view.detached).toBe(true);
    expect(timers.size).toBe(0);
    expect(dev.isOpen).toBe(false);
  });
});

describe('DevConsole request bookkeeping', () => {
  it('increments request ids', () => {
    const { dev, sent } = setup();

    void dev.request('state').catch(() => undefined);
    void dev.request('players').catch(() => undefined);

    expect(sent.map((entry) => entry.requestId)).toEqual(['dev-1', 'dev-2']);
  });

  it('does not leave a pending timer after a result', async () => {
    const { dev, timers } = setup();

    const promise = dev.request('state');
    dev.handleResult({ type: 'devResult', ok: true, requestId: 'dev-1' });

    expect(timers.size).toBe(0);
    await expect(promise).resolves.toMatchObject({ ok: true });
  });
});

describe('isDevToolsDisabledError', () => {
  it('matches the server refusal exactly', () => {
    expect(isDevToolsDisabledError('Frames must be binary.')).toBe(true);
  });

  it('does not match other protocol errors or unrelated text', () => {
    expect(isDevToolsDisabledError('Unknown message type.')).toBe(false);
    expect(isDevToolsDisabledError('')).toBe(false);
    expect(isDevToolsDisabledError('frames must be binary.')).toBe(false);
    expect(isDevToolsDisabledError('Frames must be binary. ')).toBe(false);
    expect(isDevToolsDisabledError('The server is not connected.')).toBe(false);
  });
});
