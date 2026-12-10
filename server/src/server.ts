/**
 * The Emberfall game server.
 *
 * One Bun HTTP server owns the health endpoint, the `/ws` upgrade, every room,
 * and the fixed 20 Hz snapshot tick (GDD §16). Message handling lives in
 * `handlers.ts` and the shared room state in `session.ts`; this file wires them
 * to the socket and the clock. Membership and the roster are
 * server-authoritative; the avatar position is client-owned, so a `state`
 * message only updates the position the server relays in the next snapshot.
 *
 * `createServer` is importable so tests and the smoke script can boot the
 * server on an ephemeral port (0) instead of the development port.
 */
import { MAX_FRAME_BYTES, NIGHT_PHASE } from '@emberfall/shared';
import type { Server } from 'bun';
import { statSync } from 'node:fs';

import { createHandlers } from './handlers.ts';
import { autoPickPending, beginDawnOffer, stepWorld } from './sim/world.ts';
import {
  activePlayers,
  createSessionContext,
  expireAwaySeats,
  markSeatAway,
  type SessionOptions,
  type Socket,
  type SocketData,
} from './session.ts';
import { DEFAULT_CLIENT_DIR, isImmutableAsset, resolveStaticPath } from './static.ts';

/** 20 Hz snapshot tick. */
export const TICK_MS = 50;

/** Rooms are swept for expiry once a minute. */
export const SWEEP_INTERVAL_MS = 60 * 1000;

/** The server handle plus the deterministic cleanup seams used by integration tests. */
export type GameServer = Server<SocketData> & {
  /** Sweeps expired rooms now; `nowMs` injects a clock past the idle TTL. */
  readonly sweepRooms: (nowMs?: number) => string[];
  /** Read-only probe for whether a room still owns a dev log. */
  readonly hasDevLog: (roomCode: string) => boolean;
};

/** Server tuning; session tuning is forwarded unchanged to created worlds. */
export interface ServerOptions extends SessionOptions {
  /** 0 lets the OS pick a port, which tests and the smoke script rely on. */
  readonly port?: number;
  /** Built client directory; overridable so tests can serve a fixture. */
  readonly clientDir?: string;
}

/** Narrows the dev sweep JSON body; external input must be checked before use. */
function parseSweepBody(value: unknown): { nowMs: number; roomCode: string } | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as { nowMs?: unknown; roomCode?: unknown };
  if (
    typeof candidate.nowMs !== 'number' ||
    !Number.isFinite(candidate.nowMs) ||
    typeof candidate.roomCode !== 'string'
  ) {
    return null;
  }
  return { nowMs: candidate.nowMs, roomCode: candidate.roomCode };
}

/** True when `path` is an existing regular file; a bad segment is just absent. */
function isFile(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    // A path segment that is already a file raises ENOTDIR; treat it as absent.
    return false;
  }
}

export function createServer(options: ServerOptions = {}): GameServer {
  const ctx = createSessionContext({
    ...options,
    // Env fallback lives here (not in the session factory) so direct
    // createSessionContext callers stay store-less unless they opt in.
    databasePath: options.databasePath ?? process.env.DATABASE_PATH,
  });
  const { registry, devLogs, socketsByRoom, worlds, startedAtMs, devTools } = ctx;
  const clientDir = options.clientDir ?? DEFAULT_CLIENT_DIR;
  ctx.disconnect = handleDisconnect;
  const handlers = createHandlers(ctx);

  function handleDisconnect(socket: Socket): void {
    const { playerId, roomCode } = socket.data;
    socket.data.playerId = null;
    socket.data.roomCode = null;
    if (playerId === null || roomCode === null) {
      return;
    }

    const sockets = socketsByRoom.get(roomCode);
    if (sockets !== undefined) {
      sockets.delete(socket);
      if (sockets.size === 0) {
        socketsByRoom.delete(roomCode);
      }
    }

    // The seat and its run token stay reserved for the 60 s away window; the
    // player leaves play immediately and tick-driven expiry handles forfeit.
    const room = registry.getRoom(roomCode);
    if (room !== undefined) {
      markSeatAway(ctx, playerId, roomCode, Date.now());
      ctx.broadcastSnapshot(room, Date.now());
    }
  }

  /** Removes rooms idle past the TTL, including their dev logs and combat state. */
  function sweepRooms(nowMs: number = Date.now()): string[] {
    const swept: string[] = [];
    for (const code of registry.sweep(nowMs)) {
      socketsByRoom.delete(code);
      worlds.delete(code);
      devLogs.delete(code);
      ctx.restartedRooms.delete(code);
      for (const [playerId, seat] of ctx.reconnects) {
        if (seat.roomCode === code) {
          ctx.reconnects.delete(playerId);
        }
      }
      swept.push(code);
    }
    return swept;
  }

  const server = Bun.serve<SocketData>({
    port: options.port ?? 3000,
    async fetch(request, self) {
      const { pathname } = new URL(request.url);

      if (pathname === '/health') {
        // Away seats keep their slot but are not in play, so they are not
        // reported as players; the room itself still exists for 60 s.
        let players = 0;
        for (const room of registry.all()) {
          players += activePlayers(ctx, room).length;
        }
        return Response.json({
          status: 'ok',
          rooms: registry.roomCount,
          players,
          uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
        });
      }

      // Dev-only test seam: lets integration tests inject the sweep clock and
      // inspect a room's dev log without reaching into server internals.
      if (devTools && pathname === '/__dev/sweep') {
        if (request.method !== 'POST') {
          return new Response('Method not allowed\n', {
            status: 405,
            headers: { allow: 'POST' },
          });
        }
        const body = parseSweepBody(await request.json().catch(() => null));
        if (body === null) {
          return new Response('Invalid sweep request\n', { status: 400 });
        }
        return Response.json({
          swept: sweepRooms(body.nowMs),
          hasDevLog: devLogs.has(body.roomCode),
        });
      }

      if (pathname === '/ws') {
        const upgraded = self.upgrade(request, { data: { playerId: null, roomCode: null } });
        if (upgraded) {
          return undefined;
        }
        return new Response('Expected a WebSocket upgrade.\n', { status: 426 });
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed\n', {
          status: 405,
          headers: { allow: 'GET, HEAD' },
        });
      }

      // `/` serves the single-page app entry point.
      const filePath = resolveStaticPath(clientDir, pathname === '/' ? 'index.html' : pathname);
      if (filePath === null) {
        return new Response('Not found\n', { status: 404 });
      }

      if (!isFile(filePath)) {
        // `bun run dev` without a build keeps the Phase 1 plain-text root.
        if (pathname === '/') {
          return new Response('Emberfall server is running.\n', {
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          });
        }
        return new Response('Not found\n', { status: 404 });
      }

      const file = Bun.file(filePath);
      return new Response(file, {
        headers: {
          'content-type': file.type,
          'cache-control': isImmutableAsset(pathname)
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        },
      });
    },
    websocket: {
      // Bun's default is 16 MB; the protocol cap is 8 KB plus the length prefix.
      maxPayloadLength: MAX_FRAME_BYTES + 4,
      message(socket, raw) {
        handlers.handleFrame(socket, raw);
      },
      close(socket) {
        handleDisconnect(socket);
      },
    },
  });

  const tickTimer = setInterval(() => {
    ctx.tick = (ctx.tick + 1) >>> 0;
    const nowMs = Date.now();
    // Away seats expire on the server clock, never on a vanished socket timer.
    expireAwaySeats(ctx, nowMs);
    for (const room of registry.all()) {
      const world = worlds.get(room.code);
      if (world !== undefined) {
        // Resolve any pending picks just before dawn closes so the timeout pick
        // is recorded in the loadout the player keeps into the next night.
        if (!world.paused && world.phase === NIGHT_PHASE.dawn && world.dawnRemainingMs <= TICK_MS) {
          autoPickPending(world, activePlayers(ctx, room));
          ctx.sendRoomLoadouts(room, world);
        }

        const contacts = stepWorld(
          world,
          activePlayers(ctx, room),
          nowMs,
          TICK_MS * world.timeScale,
        );
        if (contacts.length > 0) {
          ctx.broadcastContacts(room, contacts);
        }

        // A run that ended this step is recorded before its ending snapshot
        // broadcasts below; exactly-once enforced by the store (FR-3).
        ctx.recordEndedRun(room, world);

        if (world.lastFlare !== null) {
          const flare = world.lastFlare;
          world.lastFlare = null;
          ctx.broadcastFlare(room, flare);
        }

        if (world.lastBossAttack !== null) {
          const attack = world.lastBossAttack;
          world.lastBossAttack = null;
          ctx.broadcastBossAttack(room, attack, nowMs, world.simTimeMs);
        }

        // A new dawn sends one private offer per socket, never a broadcast.
        if (world.phase === NIGHT_PHASE.dawn && !world.offersIssued) {
          const sockets = socketsByRoom.get(room.code);
          if (sockets !== undefined) {
            for (const socket of sockets) {
              const playerId = socket.data.playerId;
              if (playerId !== null) {
                beginDawnOffer(world, playerId);
                ctx.sendOffer(socket, world, playerId);
              }
            }
          }
          world.offersIssued = true;
        }
      }
      ctx.broadcastSnapshot(room, nowMs);
    }
  }, TICK_MS);

  const sweepTimer = setInterval(() => {
    sweepRooms(Date.now());
  }, SWEEP_INTERVAL_MS);

  const gameServer: GameServer = Object.assign(server, {
    sweepRooms,
    hasDevLog: (roomCode: string): boolean => devLogs.has(roomCode),
  });

  const stop = server.stop.bind(server);
  server.stop = (closeActiveConnections?: boolean): Promise<void> => {
    clearInterval(tickTimer);
    clearInterval(sweepTimer);
    return stop(closeActiveConnections);
  };

  return gameServer;
}
