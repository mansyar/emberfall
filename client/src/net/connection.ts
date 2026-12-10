/**
 * The one WebSocket the client owns. Frames use the shared binary codec; this
 * module only routes decoded messages to the UI and serializes client messages.
 *
 * A dropped room socket is recoverable: the app retries with the run-scoped
 * token from `sessionStorage` until the server accepts the rejoin or rejects
 * the window. The socket itself never decides expiry (FR-3, FR-6).
 */
import {
  decodeMessage,
  encodeMessage,
  type BellPulseMessage,
  type BossAttackMessage,
  type ChainArcMessage,
  type ClearStatsMessage,
  type ArenaId,
  type ClientMessage,
  type DifficultyPreset,
  type EnemyContactMessage,
  type ErrorMessage,
  type FlareFiredMessage,
  type HelpPingEventMessage,
  type HelpPingMessage,
  type HitMessage,
  type HitResultMessage,
  type JoinMessage,
  type LeaveMessage,
  type LoadoutMessage,
  type OfferMessage,
  type PickMessage,
  type PingMessage,
  type ProtocolMessage,
  type ReadyMessage,
  type RecordsClearedMessage,
  type RecordsRequestMessage,
  type RecordsResponseMessage,
  type RestartMessage,
  type ReviveBurstMessage,
  type ReviveMessage,
  type RevivedMessage,
  type RunRestartedMessage,
  type ShotEventMessage,
  type ShotMessage,
  type SnapshotMessage,
  type StateMessage,
  type StokeMessage,
  type WelcomeMessage,
} from '@emberfall/shared';
import {
  parseDevFrame,
  DEV_COMMAND_MAX,
  type DevEventFrame,
  type DevResultFrame,
} from '../dev/frames';

/**
 * Everything in a `state` message except the tag; the id is filled by main.
 * Shield is optional at the upload boundary so older callers send 0 until the
 * client tracks overshield; the wire message always carries it.
 */
export type StateUpload = Omit<StateMessage, 'type' | 'shield'> & {
  readonly shield?: number;
};
export type ShotUpload = Omit<ShotMessage, 'type'>;
export type HitUpload = Omit<HitMessage, 'type'>;

export interface ConnectionHandlers {
  readonly onOpen: () => void;
  readonly onWelcome: (message: WelcomeMessage) => void;
  readonly onSnapshot: (message: SnapshotMessage) => void;
  readonly onShotEvent: (message: ShotEventMessage) => void;
  readonly onHitResult: (message: HitResultMessage) => void;
  readonly onEnemyContact: (message: EnemyContactMessage) => void;
  readonly onBossAttack: (message: BossAttackMessage) => void;
  /** Optional: chain arcs are rendered in a later phase. */
  readonly onChainArc?: (message: ChainArcMessage) => void;
  /** Optional: bell pulse rings are rendered in a later phase. */
  readonly onBellPulse?: (message: BellPulseMessage) => void;
  readonly onOffer: (message: OfferMessage) => void;
  readonly onLoadout: (message: LoadoutMessage) => void;
  readonly onError: (message: ErrorMessage) => void;
  readonly onPong: (nonce: number) => void;
  readonly onRevived: (message: RevivedMessage) => void;
  readonly onReviveBurst: (message: ReviveBurstMessage) => void;
  readonly onHelpPing: (message: HelpPingEventMessage) => void;
  readonly onFlareFired: (message: FlareFiredMessage) => void;
  readonly onRunRestarted: (message: RunRestartedMessage) => void;
  /** Optional: run-history records are rendered by the lobby Records panel. */
  readonly onRecordsResponse?: (message: RecordsResponseMessage) => void;
  readonly onRecordsCleared?: (message: RecordsClearedMessage) => void;
  readonly onDevResult?: (frame: DevResultFrame) => void;
  readonly onDevEvent?: (frame: DevEventFrame) => void;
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

  /**
   * Joins a new seat or, with a token from the last welcome, reattaches one.
   * An absent token is encoded as no field so a fresh join never carries a
   * stale one (v11 protocol).
   */
  sendJoin(
    displayName: string,
    roomCode: string,
    token?: string,
    preset?: DifficultyPreset,
    arenaId?: ArenaId,
    identityToken?: string,
  ): void {
    const creating = roomCode.trim() === '' && (token === undefined || token === '');
    const message: JoinMessage = {
      type: 'join',
      displayName,
      roomCode,
      ...(token === undefined || token === '' ? {} : { token }),
      // Create-only: a join by code (or token rejoin) never carries a preset
      // or an arena, so the room's locked choices cannot be disturbed.
      ...(creating && preset !== undefined ? { preset } : {}),
      ...(creating && arenaId !== undefined ? { arenaId } : {}),
      // The persistent D103 identity rides on every join (fresh, by-code, and
      // rejoin alike) so the server upserts the player's name snapshot.
      ...(identityToken === undefined || identityToken === '' ? {} : { identityToken }),
    };
    this.send(message);
  }

  sendState(upload: StateUpload): void {
    const { shield = 0, ...fields } = upload;
    const message: StateMessage = { type: 'state', ...fields, shield };
    this.send(message);
  }

  sendShot(upload: ShotUpload): void {
    const message: ShotMessage = { type: 'shot', ...upload };
    this.send(message);
  }

  sendHit(upload: HitUpload): void {
    const message: HitMessage = { type: 'hit', ...upload };
    this.send(message);
  }

  sendPing(nonce: number): void {
    const message: PingMessage = { type: 'ping', nonce };
    this.send(message);
  }

  sendPick(playerId: string, cardId: string): void {
    const message: PickMessage = { type: 'pick', playerId, cardId };
    this.send(message);
  }

  sendReady(playerId: string, ready: boolean): void {
    const message: ReadyMessage = { type: 'ready', playerId, ready };
    this.send(message);
  }

  /** Hold-E channel completed: ask the server to grant the revive. */
  sendRevive(targetId: string): void {
    const message: ReviveMessage = { type: 'revive', targetId };
    this.send(message);
  }

  /** A downed player's Q ping; the server rate-limits and broadcasts it. */
  sendHelpPing(): void {
    const message: HelpPingMessage = { type: 'helpPing' };
    this.send(message);
  }

  /** One edge of the hold-E dawn-flare channel. Charge is integer 0..100. */
  sendStoke(phase: 'start' | 'stop', charge: number): void {
    const message: StokeMessage = { type: 'stoke', phase, charge };
    this.send(message);
  }

  /** The run has ended; ask the server to restart it in place. */
  sendRestart(): void {
    const message: RestartMessage = { type: 'restart' };
    this.send(message);
  }

  /** Leave the room; the server removes the player and closes the socket. */
  sendLeave(): void {
    const message: LeaveMessage = { type: 'leave' };
    this.send(message);
  }

  /** Solo pause intent (set semantics); the server gate decides acceptance. */
  sendPause(paused: boolean): void {
    this.send({ type: 'pause', paused });
  }

  /** Fetch this client's recorded-run history (bearer identity token). */
  sendRecordsRequest(identityToken: string): void {
    const message: RecordsRequestMessage = { type: 'recordsRequest', identityToken };
    this.send(message);
  }

  /** Erase this client's recorded history; the server acks with recordsCleared. */
  sendClearStats(identityToken: string): void {
    const message: ClearStatsMessage = { type: 'clearStats', identityToken };
    this.send(message);
  }

  /**
   * Sends one `dev` verb as a JSON text frame. Returns false (without sending)
   * when the socket is closed or the command is empty or too long. The `?dev=1`
   * gate belongs to `main`/the console, not here.
   */
  sendDevCommand(command: string, requestId: string): boolean {
    const trimmed = command.trim();
    if (trimmed.length === 0 || trimmed.length > DEV_COMMAND_MAX) {
      return false;
    }
    const socket = this.socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    socket.send(JSON.stringify({ type: 'dev', command: trimmed, requestId }));
    return true;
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

    if (typeof data === 'string') {
      this.receiveText(data);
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

  /** Dev tooling answers in JSON text; nothing else on this socket is text. */
  private receiveText(raw: string): void {
    const frame = parseDevFrame(raw);
    if (frame === null) {
      console.warn('Ignored an unreadable dev frame');
      return;
    }
    if (frame.type === 'devResult') {
      this.handlers.onDevResult?.(frame);
      return;
    }
    this.handlers.onDevEvent?.(frame);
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
      case 'pick':
      case 'ready':
      case 'revive':
      case 'helpPing':
      case 'stoke':
      case 'restart':
      case 'leave':
        // Client-only messages; a server must not send them.
        return;
      case 'shot':
      case 'hit':
        // Client-only messages; a server must not send them.
        return;
      case 'shotEvent':
        this.handlers.onShotEvent(message);
        return;
      case 'hitResult':
        this.handlers.onHitResult(message);
        return;
      case 'enemyContact':
        this.handlers.onEnemyContact(message);
        return;
      case 'offer':
        this.handlers.onOffer(message);
        return;
      case 'loadout':
        this.handlers.onLoadout(message);
        return;
      case 'revived':
        this.handlers.onRevived(message);
        return;
      case 'reviveBurst':
        this.handlers.onReviveBurst(message);
        return;
      case 'helpPingEvent':
        this.handlers.onHelpPing(message);
        return;
      case 'runRestarted':
        this.handlers.onRunRestarted(message);
        return;
      case 'flareFired':
        this.handlers.onFlareFired(message);
        return;
      case 'bossAttack':
        this.handlers.onBossAttack(message);
        return;
      case 'chainArc':
        this.handlers.onChainArc?.(message);
        return;
      case 'bellPulse':
        this.handlers.onBellPulse?.(message);
        return;
      case 'pause':
        // Client-only intent; a server frame of this type is ignored.
        return;
      case 'recordsRequest':
      case 'clearStats':
        // Client-only requests; a server must not send them.
        return;
      case 'recordsResponse':
        this.handlers.onRecordsResponse?.(message);
        return;
      case 'recordsCleared':
        this.handlers.onRecordsCleared?.(message);
        return;
      default: {
        const unhandled: never = message;
        throw new Error(`Unhandled server message: ${String(unhandled)}`);
      }
    }
  }
}
