/**
 * The single encode-and-send seam for room-scoped messages. Every broadcast
 * path in the server funnels through `broadcast`, so wire encoding, socket
 * liveness, and per-socket error isolation live in exactly one place.
 */

/** A frame is either a binary protocol message or a dev-only JSON string. */
export type BroadcastFrame = string | Uint8Array;

/** The smallest socket surface a room broadcast needs; lets tests use fakes. */
export interface BroadcastSocket {
  readonly readyState: number;
  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): unknown;
}

/** Room code -> socket set, supplied by the server that owns the connections. */
export type BroadcastSockets = ReadonlyMap<string, ReadonlySet<BroadcastSocket>>;

export interface BroadcastSpec {
  readonly socketsByRoom: BroadcastSockets;
  readonly roomCode: string;
  /** Human-readable label used in drop/error logs, e.g. `a bell pulse`. */
  readonly label: string;
  /** Encodes once, only when the room has at least one live socket. */
  readonly encode: () => BroadcastFrame;
  /** A sender that must not receive its own shot. */
  readonly exclude?: BroadcastSocket;
}

/** WebSocket.OPEN; Bun exposes the same numeric ready states as the browser. */
const OPEN = 1;

/**
 * Encodes one frame and sends it to every socket in the room. A closed,
 * excluded, or throwing socket is skipped without aborting the remaining
 * sends. Returns without encoding when the room has no sockets.
 */
export function broadcast(spec: BroadcastSpec): void {
  const sockets = spec.socketsByRoom.get(spec.roomCode);
  if (sockets === undefined || sockets.size === 0) {
    return;
  }

  let frame: BroadcastFrame;
  try {
    frame = spec.encode();
  } catch (error) {
    console.error(`Could not encode ${spec.label} for room ${spec.roomCode}:`, error);
    return;
  }

  for (const socket of sockets) {
    if (socket === spec.exclude) {
      continue;
    }
    if (socket.readyState !== OPEN) {
      console.warn(`Dropped ${spec.label} for room ${spec.roomCode}: closed socket.`);
      continue;
    }
    try {
      socket.send(frame);
    } catch (error) {
      console.warn(`Dropped ${spec.label} for room ${spec.roomCode}:`, error);
    }
  }
}
