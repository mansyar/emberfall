/**
 * Integration harness.
 *
 * Vitest runs its workers under Node, so `Bun.serve` is not available in the
 * test process. The server under test is therefore the real
 * `bun server/src/index.ts` entry point, started on an ephemeral port, which
 * also exercises the boot path the smoke script uses.
 */
import { spawn, type ChildProcess } from 'node:child_process';

import {
  decodeMessage,
  encodeMessage,
  type ClientMessage,
  type ErrorMessage,
  type PongMessage,
  type ProtocolMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@emberfall/shared';

/**
 * A frame should land within a few ticks. The budget is sized for a loaded box: the
 * full suite runs every file in parallel, and under `test:coverage` a starved child
 * server can take seconds to answer a report. A real stall still fails, just slower.
 */
export const FRAME_TIMEOUT_MS = 6000;

/** Bun boots in well under a second; ten seconds means something is wrong. */
const BOOT_TIMEOUT_MS = 10_000;

export interface RunningServer {
  readonly port: number;
  readonly origin: string;
  close(): Promise<void>;
}

function collectOutput(child: ChildProcess, output: { text: string }): void {
  child.stdout?.on('data', (chunk: Buffer) => {
    output.text += chunk.toString();
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    output.text += chunk.toString();
  });
}

function waitForListening(child: ChildProcess, output: { text: string }): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`The server did not listen within ${BOOT_TIMEOUT_MS} ms: ${output.text}`));
    }, BOOT_TIMEOUT_MS);

    const inspect = (): void => {
      const match = /listening on http:\/\/localhost:(\d+)/.exec(output.text);
      if (match === null) {
        return;
      }
      const port = Number(match[1]);
      if (!Number.isInteger(port) || port <= 0) {
        return;
      }
      clearTimeout(timer);
      resolve(port);
    };

    child.stdout?.on('data', inspect);
    child.stderr?.on('data', inspect);

    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      const details = `code ${String(code)}, signal ${String(signal)}`;
      reject(new Error(`The server exited before listening (${details}): ${output.text}`));
    });
  });
}

/**
 * Starts the real server on port 0 so suites can run in parallel. `entry`
 * defaults to the production boot file; the night-loop suite points at a
 * fixture that passes a shortened night table through the real `createServer`.
 */
export async function startServer(
  entry = 'server/src/index.ts',
  env: Record<string, string> = {},
): Promise<RunningServer> {
  const output = { text: '' };
  const child = spawn('bun', [entry], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  collectOutput(child, output);

  const port = await waitForListening(child, output);
  const close = async (): Promise<void> => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    const exited = new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
    });
    child.kill();
    await exited;
  };

  return { port, origin: `http://localhost:${port}`, close };
}

interface Waiter {
  readonly predicate: (message: ProtocolMessage) => boolean;
  readonly resolve: (message: ProtocolMessage) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

interface TextWaiter {
  readonly predicate: (text: string) => boolean;
  readonly resolve: (text: string) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

function toBytes(data: unknown): Uint8Array {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  throw new Error('The server sent a non-binary frame');
}

export class TestClient {
  private readonly socket: WebSocket;
  private readonly unclaimed: ProtocolMessage[] = [];
  private readonly waiters: Waiter[] = [];
  private readonly textUnclaimed: string[] = [];
  private readonly textWaiters: TextWaiter[] = [];

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      this.receive(event.data);
    });
  }

  static async connect(port: number): Promise<TestClient> {
    const socket = new WebSocket(`ws://localhost:${port}/ws`);
    socket.binaryType = 'arraybuffer';
    const client = new TestClient(socket);

    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener(
        'error',
        () => reject(new Error(`WebSocket could not connect to port ${port}`)),
        { once: true },
      );
    });

    return client;
  }

  send(message: ClientMessage): void {
    this.socket.send(new Uint8Array(encodeMessage(message)));
  }

  /**
   * Sends any protocol message, including ones a client must never send, so the
   * server's rejection can be tested.
   */
  sendUnchecked(message: ProtocolMessage): void {
    this.socket.send(new Uint8Array(encodeMessage(message)));
  }

  /** For frames the protocol cannot produce, such as truncated input. */
  sendRaw(bytes: Uint8Array): void {
    this.socket.send(new Uint8Array(bytes));
  }

  sendText(text: string): void {
    this.socket.send(text);
  }

  /**
   * Resolves with the first unclaimed frame matching `predicate`, whether it
   * already arrived or arrives later.
   */
  waitFor(
    predicate: (message: ProtocolMessage) => boolean,
    timeoutMs = FRAME_TIMEOUT_MS,
  ): Promise<ProtocolMessage> {
    const index = this.unclaimed.findIndex(predicate);
    if (index !== -1) {
      const [queued] = this.unclaimed.splice(index, 1);
      if (queued !== undefined) {
        return Promise.resolve(queued);
      }
    }

    return new Promise<ProtocolMessage>((resolve, reject) => {
      const waiter: Waiter = {
        predicate,
        resolve,
        reject,
        timer: setTimeout(() => {
          const position = this.waiters.indexOf(waiter);
          if (position !== -1) {
            this.waiters.splice(position, 1);
          }
          reject(new Error(`Timed out after ${timeoutMs} ms waiting for a frame`));
        }, timeoutMs),
      };
      this.waiters.push(waiter);
    });
  }

  waitForType(
    type: ProtocolMessage['type'],
    timeoutMs = FRAME_TIMEOUT_MS,
  ): Promise<ProtocolMessage> {
    return this.waitFor((message) => message.type === type, timeoutMs);
  }

  /**
   * Resolves with the first unclaimed text frame matching `predicate`. Text
   * frames are dev-channel JSON, never protocol messages, so they stay apart
   * from the binary queue.
   */
  waitForText(predicate: (text: string) => boolean, timeoutMs = FRAME_TIMEOUT_MS): Promise<string> {
    const index = this.textUnclaimed.findIndex(predicate);
    if (index !== -1) {
      const [queued] = this.textUnclaimed.splice(index, 1);
      if (queued !== undefined) {
        return Promise.resolve(queued);
      }
    }

    return new Promise<string>((resolve, reject) => {
      const waiter: TextWaiter = {
        predicate,
        resolve,
        reject,
        timer: setTimeout(() => {
          const position = this.textWaiters.indexOf(waiter);
          if (position !== -1) {
            this.textWaiters.splice(position, 1);
          }
          reject(new Error(`Timed out after ${timeoutMs} ms waiting for a text frame`));
        }, timeoutMs),
      };
      this.textWaiters.push(waiter);
    });
  }

  close(): void {
    this.socket.close();
  }

  /** Resolves once the server closes this socket. */
  closed(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.socket.addEventListener('close', () => resolve(), { once: true });
    });
  }

  private receive(data: unknown): void {
    if (typeof data === 'string') {
      this.deliverText(data);
      return;
    }

    const decoded = decodeMessage(toBytes(data));
    if (!decoded.ok) {
      this.failAll(new Error(`The server sent an undecodable frame: ${decoded.error.message}`));
      return;
    }
    this.deliver(decoded.message);
  }

  private deliver(message: ProtocolMessage): void {
    const index = this.waiters.findIndex((waiter) => waiter.predicate(message));
    if (index === -1) {
      this.unclaimed.push(message);
      return;
    }

    const [waiter] = this.waiters.splice(index, 1);
    if (waiter === undefined) {
      return;
    }
    clearTimeout(waiter.timer);
    waiter.resolve(message);
  }

  private deliverText(text: string): void {
    const index = this.textWaiters.findIndex((waiter) => waiter.predicate(text));
    if (index === -1) {
      this.textUnclaimed.push(text);
      return;
    }

    const [waiter] = this.textWaiters.splice(index, 1);
    if (waiter === undefined) {
      return;
    }
    clearTimeout(waiter.timer);
    waiter.resolve(text);
  }

  private failAll(error: Error): void {
    for (const waiter of this.waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    for (const waiter of this.textWaiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }
}

export function asWelcome(message: ProtocolMessage): WelcomeMessage {
  if (message.type !== 'welcome') {
    throw new Error(`Expected a welcome frame, received ${message.type}`);
  }
  return message;
}

export function asSnapshot(message: ProtocolMessage): SnapshotMessage {
  if (message.type !== 'snapshot') {
    throw new Error(`Expected a snapshot frame, received ${message.type}`);
  }
  return message;
}

export function asError(message: ProtocolMessage): ErrorMessage {
  if (message.type !== 'error') {
    throw new Error(`Expected an error frame, received ${message.type}`);
  }
  return message;
}

export function asPong(message: ProtocolMessage): PongMessage {
  if (message.type !== 'pong') {
    throw new Error(`Expected a pong frame, received ${message.type}`);
  }
  return message;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
