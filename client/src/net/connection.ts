/**
 * The one WebSocket the client owns. Frames use the shared binary codec; this
 * module only routes decoded messages to the UI and serializes client messages.
 *
 * There is no reconnect in M0: a closed socket is a lost room (GDD §17.9).
 */
import {
  decodeMessage,
  encodeMessage,
  type ClientMessage,
  type ErrorMessage,
  type JoinMessage,
  type PingMessage,
  type ProtocolMessage,
  type SnapshotMessage,
  type StateMessage,
  type WelcomeMessage,
} from '@emberfall/shared';

/** Everything in a `state` message except the tag; the id is filled by main. */
export type StateUpload = Omit<StateMessage, 'type'>;

export interface ConnectionHandlers {
  readonly onOpen: () => void;
  readonly onWelcome: (message: WelcomeMessage) => void;
  readonly onSnapshot: (message: SnapshotMessage) => void;
  readonly onError: (message: ErrorMessage) => void;
  readonly onPong: (nonce: number) => void;
  readonly onClose: () => void;
}

/** Same origin as the page, so Vite's `/ws` proxy works in development. */
export function socketUrl(location: Pick<Location, 'protocol' | 'host'>): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${location.host}/ws`;
}

function toBytes(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

export class GameConnection {
  private readonly handlers: ConnectionHandlers;
  private socket: WebSocket | null = null;

  constructor(handlers: ConnectionHandlers) {
    this.handlers = handlers;
  }

  get isOpen(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  connect(): void {
    if (this.socket !== null) {
      return;
    }

    const socket = new WebSocket(socketUrl(window.location));
    socket.binaryType = 'arraybuffer';
    this.socket = socket;

    socket.addEventListener('open', () => {
      if (this.socket === socket) {
        this.handlers.onOpen();
      }
    });
    socket.addEventListener('message', (event) => {
      this.receive(socket, event.data);
    });
    socket.addEventListener('close', () => {
      // A deliberately replaced socket must not report a lost room.
      if (this.socket !== socket) {
        return;
      }
      this.socket = null;
      this.handlers.onClose();
    });
  }

  sendJoin(displayName: string, roomCode: string): void {
    const message: JoinMessage = { type: 'join', displayName, roomCode };
    this.send(message);
  }

  sendState(upload: StateUpload): void {
    const message: StateMessage = { type: 'state', ...upload };
    this.send(message);
  }

  sendPing(nonce: number): void {
    const message: PingMessage = { type: 'ping', nonce };
    this.send(message);
  }

  /** Closes without firing `onClose`: the caller already handled the reason. */
  close(): void {
    const socket = this.socket;
    this.socket = null;
    if (socket !== null) {
      socket.close();
    }
  }

  private send(message: ClientMessage): void {
    const socket = this.socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    socket.send(new Uint8Array(encodeMessage(message)));
  }

  private receive(socket: WebSocket, data: unknown): void {
    if (this.socket !== socket) {
      return;
    }

    const bytes = toBytes(data);
    if (bytes === null) {
      console.warn('Ignored a non-binary server frame');
      return;
    }

    const decoded = decodeMessage(bytes);
    if (!decoded.ok) {
      console.warn(`Ignored an invalid server frame: ${decoded.error.message}`);
      return;
    }

    this.dispatch(decoded.message);
  }

  private dispatch(message: ProtocolMessage): void {
    switch (message.type) {
      case 'welcome':
        this.handlers.onWelcome(message);
        return;
      case 'snapshot':
        this.handlers.onSnapshot(message);
        return;
      case 'error':
        this.handlers.onError(message);
        return;
      case 'pong':
        this.handlers.onPong(message.nonce);
        return;
      case 'ping':
        // M0 servers answer pings; they never probe clients.
        return;
      case 'join':
      case 'state':
        // Client-only messages; a server must not send them.
        return;
      case 'shot':
      case 'hit':
        // Client-only messages; a server must not send them.
        return;
      case 'shotEvent':
      case 'hitResult':
        // Combat feedback is wired up in a later phase.
        return;
      case 'enemyContact':
        // Consumed by the local damage pass in Phase 5.
        return;
      default: {
        const unhandled: never = message;
        throw new Error(`Unhandled server message: ${String(unhandled)}`);
      }
    }
  }
}
