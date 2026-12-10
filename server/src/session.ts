/**
 * The per-server session seam.
 *
 * `createServer` owns the HTTP server and the fixed-step loop; this module owns
 * the maps and the message/broadcast helpers that sit between that loop and the
 * protocol handlers. There is exactly one copy of each map: handlers and the
 * server both read them through the context this factory returns.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  DEFAULT_ARENA_ID,
  MAX_HP,
  NIGHT_PHASE,
  createRng,
  encodeMessage,
  seedFromString,
  type BellPulseMessage,
  type BossAttackMessage,
  type CardOffer,
  type ChainArcMessage,
  type RosterEntry,
  type ServerMessage,
  type SnapshotBoss,
  type SnapshotEmber,
  type SnapshotEnemy,
  type SnapshotMessage,
  type SnapshotPlayer,
} from '@emberfall/shared';
import {
  CARDS,
  PISTOL,
  cardById,
  weaponById,
  type LightSettings,
  type Night,
  type ReviveSettings,
  type RunSettings,
} from '@emberfall/content';
import { broadcast, type BroadcastFrame } from './broadcast.ts';
import { DevLog, type DevResult } from './dev.ts';
import { RoomRegistry, type Room, type RoomPlayer } from './rooms.ts';
import {
  RUN_RECORD_SCHEMA_VERSION,
  openRunStore,
  type RunPlayerRecord,
  type RunStore,
} from './store.ts';
import { snapshotHazards } from './sim/hazards.ts';
import { loadoutCards, statsFor } from './sim/loadout.ts';
import {
  createWorld,
  endRun,
  ensurePlayer,
  evaluateEnd,
  isBurning,
  removePlayer,
  settleStoke,
  type BossAttackEvent,
  type EnemyContactEvent,
  type FlareResolution,
  type WorldState,
} from './sim/world.ts';

/** Per-connection state; stays null until a validated `join`. */
export interface SocketData {
  playerId: string | null;
  roomCode: string | null;
}

/**
 * The subset of `ServerWebSocket<SocketData>` a session handler needs. Bun's
 * socket is structurally assignable to it, while tests can supply a small fake.
 */
export interface SessionSocket {
  data: SocketData;
  readonly readyState: number;
  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): unknown;
  close(): void;
}

/** Alias used by the server and handlers for a connection. */
export type Socket = SessionSocket;

/** Tuning for the worlds a session creates, forwarded from `ServerOptions`. */
export interface SessionOptions {
  readonly nights?: readonly Night[];
  readonly run?: RunSettings;
  readonly light?: LightSettings;
  readonly revive?: ReviveSettings;
  /** Dev console gate; resolved once by the caller so it cannot flip at runtime. */
  readonly devTools?: boolean;
  /** Reconnect window override for deterministic tests; production uses 60 s. */
  readonly reconnectWindowMs?: number;
  /**
   * SQLite run-history path. Absent means no store is opened and run
   * recording is a no-op (the default for direct session tests).
   */
  readonly databasePath?: string;
}

/** A disconnected player keeps its seat for this long on the server clock. */
export const RECONNECT_WINDOW_MS = 60 * 1000;

/**
 * Server-side reconnect state. Only the raw token's hash is stored; the raw
 * token lives on the client and is returned to Phase 2 to send on join.
 * `awaySinceMs` is null until the owning socket drops; expiry is tick-driven.
 */
export interface ReconnectSeat {
  readonly roomCode: string;
  readonly tokenHash: string;
  awaySinceMs: number | null;
}

/** Keyed by player id; a seat's presence here reserves its room slot. */
export type ReconnectRegistry = Map<string, ReconnectSeat>;

/** SHA-256 of a raw token; the raw value is never logged or stored. */
export function hashReconnectToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A room-scoped broadcast with `socketsByRoom` already bound by the session. */
export interface RoomBroadcastSpec {
  readonly roomCode: string;
  readonly label: string;
  readonly encode: () => BroadcastFrame;
  readonly exclude?: Socket;
}

/** One recorded dev attempt, as attributed by the dev channel. */
export interface DevAttemptResult {
  readonly ok: boolean;
  readonly error?: string;
}

/**
 * Every map and callback message handlers need. The maps are the single source
 * of truth shared with `createServer`; callbacks are explicit so a test can
 * replace only the edges it wants to observe.
 */
export interface SessionContext {
  readonly registry: RoomRegistry;
  readonly devLogs: Map<string, DevLog>;
  readonly socketsByRoom: Map<string, Set<Socket>>;
  readonly worlds: Map<string, WorldState>;
  /** Away seats and their token hashes; presence here reserves a room slot. */
  readonly reconnects: ReconnectRegistry;
  readonly restartedRooms: Set<string>;
  readonly startedAtMs: number;
  readonly devTools: boolean;
  /** Server-clock window an away seat may still rejoin within. */
  readonly reconnectWindowMs: number;
  /** Monotonic snapshot counter, advanced by the server's tick loop. */
  tick: number;
  /** Run-history store when a database path is configured, else null. */
  readonly store: RunStore | null;

  readonly send: (socket: Socket, message: ServerMessage) => void;
  readonly sendError: (socket: Socket, code: string, message: string) => void;
  readonly sendWelcome: (socket: Socket, room: Room, playerId: string, token: string) => void;
  readonly sendLoadout: (socket: Socket, world: WorldState, playerId: string) => void;
  readonly sendOffer: (socket: Socket, world: WorldState, playerId: string) => void;
  readonly sendRoomLoadouts: (room: Room, world: WorldState) => void;
  readonly sendDevResult: (
    socket: Socket,
    result: DevResult & { readonly requestId?: string },
  ) => void;
  readonly recordDevAttempt: (
    roomCode: string | null,
    playerId: string,
    verb: string,
    result: DevAttemptResult,
  ) => void;

  readonly devLogFor: (roomCode: string) => DevLog;
  readonly worldFor: (room: Room) => WorldState;
  /** Mints a fresh run identity for a new run (run history, FR-2). */
  readonly mintRunId: () => string;
  /**
   * Records a just-ended run exactly once when a store is open. Called from
   * the tick loop after the sim step, before the ending snapshot broadcasts;
   * a no-op for live worlds, unrecorded runs, and store-less sessions.
   */
  readonly recordEndedRun: (room: Room, world: WorldState) => void;
  /** Binds a socket and issues the seat's run-scoped raw token (Phase 2 seam). */
  readonly attach: (socket: Socket, room: Room, playerId: string) => string;
  /** Re-scopes a seat to a fresh token (run restart); away clocks are preserved. */
  readonly rotateSeatToken: (playerId: string) => string | null;

  readonly broadcastSnapshot: (room: Room, nowMs: number) => void;
  readonly broadcastBellPulse: (roomCode: string, message: BellPulseMessage) => void;
  readonly broadcastFlare: (room: Room, flare: FlareResolution) => void;
  readonly broadcastBossAttack: (
    room: Room,
    event: BossAttackEvent,
    nowMs: number,
    simNowMs: number,
  ) => void;
  readonly broadcastChainArc: (room: Room, arc: ChainArcMessage) => void;
  readonly broadcastContacts: (room: Room, contacts: readonly EnemyContactEvent[]) => void;
  readonly broadcastDevEvent: (room: Room, payload: Record<string, unknown>) => void;
  readonly broadcastToRoom: (spec: RoomBroadcastSpec) => void;

  /** Server-owned disconnect path, used by `leave`; installed by `createServer`. */
  disconnect: (socket: Socket) => void;
}

/** Room seats that are still in play; away seats keep their slot but are hidden. */
export function activePlayers(ctx: SessionContext, room: Room): RoomPlayer[] {
  return [...room.players.values()].filter((player) => {
    const seat = ctx.reconnects.get(player.id);
    return seat === undefined || seat.awaySinceMs === null;
  });
}

/** Seats inside their reconnect window, as roster entries for wire markers. */
export function awayRoster(ctx: SessionContext, room: Room): RosterEntry[] {
  const away: RosterEntry[] = [];
  for (const player of room.players.values()) {
    const seat = ctx.reconnects.get(player.id);
    if (seat !== undefined && seat.awaySinceMs !== null) {
      away.push({
        id: player.id,
        displayName: player.displayName,
        away: true,
        ...(player.id === room.hostId ? { isHost: true } : {}),
      });
    }
  }
  return away;
}

/**
 * Server-owned drop path: the seat stays reserved, its 60 s clock starts on the
 * server, and any earned stoke charge is banked before it leaves play.
 */
export function markSeatAway(
  ctx: SessionContext,
  playerId: string,
  roomCode: string,
  nowMs: number,
): void {
  const seat = ctx.reconnects.get(playerId);
  if (seat === undefined || seat.roomCode !== roomCode || seat.awaySinceMs !== null) {
    return;
  }
  seat.awaySinceMs = nowMs;

  // With nobody left in play the room is empty for sweep purposes even though
  // the seat is still reserved for the reconnect window.
  const room = ctx.registry.getRoom(roomCode);
  if (room !== undefined && activePlayers(ctx, room).length === 0) {
    room.emptySinceMs = nowMs;
  }

  const world = ctx.worlds.get(roomCode);
  const state = world?.players.get(playerId);
  if (world !== undefined && state !== undefined) {
    settleStoke(world, state);
  }
}

/**
 * Tick-driven expiry on the server clock. A forfeited seat loses its token,
 * frees its room/slot, and leaves combat; a last-seat forfeit ends the run.
 * Returns the player ids forfeited this tick.
 */
export function expireAwaySeats(ctx: SessionContext, nowMs: number): string[] {
  const forfeited: string[] = [];
  for (const [playerId, seat] of ctx.reconnects) {
    if (seat.awaySinceMs === null || nowMs - seat.awaySinceMs < ctx.reconnectWindowMs) {
      continue;
    }
    if (forfeitSeat(ctx, playerId, nowMs)) {
      forfeited.push(playerId);
    }
  }
  return forfeited;
}

/**
 * Ends a seat for good: the token dies, the room/slot frees, and the player
 * leaves combat. Shared by window expiry and explicit leave. Returns false
 * when the seat was not reserved.
 */
export function forfeitSeat(ctx: SessionContext, playerId: string, nowMs: number): boolean {
  const seat = ctx.reconnects.get(playerId);
  if (seat === undefined) {
    return false;
  }
  const room = ctx.registry.leaveRoom(seat.roomCode, playerId, nowMs);
  ctx.reconnects.delete(playerId);
  if (room === undefined) {
    return true;
  }

  const world = ctx.worlds.get(room.code);
  if (world === undefined) {
    return true;
  }
  removePlayer(world, playerId);
  if (room.players.size === 0) {
    endRun(world);
  } else {
    evaluateEnd(world, activePlayers(ctx, room));
  }
  return true;
}

/** The wire id of a player's authoritative active weapon, never client-supplied. */
export function wireIdFor(state: { readonly weaponId?: string }): number {
  return weaponById(state.weaponId ?? '')?.wireId ?? PISTOL.wireId;
}

/** Shield is an integer in 0..MAX_HP on the wire, whatever the client reported. */
export function clampShield(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(MAX_HP, Math.max(0, Math.round(value)));
}

/**
 * Builds the shared session state and helpers. Callers own the returned
 * context; patching it in place with overrides gives tests a fakeable seam
 * because every helper closes over this same object.
 */
/**
 * Open the run-history store, degrading to no persistence (with a loud
 * warning) when the path is unusable — a bad `DATABASE_PATH` must never
 * crash-loop the game server; records simply answer empty while it lasts.
 */
function openStoreOrNull(databasePath: string): RunStore | null {
  try {
    return openRunStore(databasePath);
  } catch (error) {
    console.error(
      `Run-history store disabled (could not open "${databasePath}"); continuing without persistence:`,
      error,
    );
    return null;
  }
}

export function createSessionContext(options: SessionOptions = {}): SessionContext {
  // Per-room last-recorded run id: the in-memory half of exactly-once (the
  // store's INSERT OR IGNORE is the authority across restarts).
  const recordedRuns = new Map<string, string>();
  const ctx: SessionContext = {
    registry: new RoomRegistry(),
    devLogs: new Map<string, DevLog>(),
    socketsByRoom: new Map<string, Set<Socket>>(),
    worlds: new Map<string, WorldState>(),
    reconnects: new Map<string, ReconnectSeat>(),
    restartedRooms: new Set<string>(),
    startedAtMs: Date.now(),
    devTools: options.devTools ?? process.env.DEV_TOOLS === '1',
    reconnectWindowMs: options.reconnectWindowMs ?? RECONNECT_WINDOW_MS,
    tick: 0,
    store:
      options.databasePath === undefined || options.databasePath === ''
        ? null
        : openStoreOrNull(options.databasePath),
    send,
    sendError,
    sendWelcome,
    sendLoadout,
    sendOffer,
    sendRoomLoadouts,
    sendDevResult,
    recordDevAttempt,
    devLogFor,
    worldFor,
    mintRunId,
    recordEndedRun,
    attach,
    rotateSeatToken,
    broadcastSnapshot,
    broadcastBellPulse,
    broadcastFlare,
    broadcastBossAttack,
    broadcastChainArc,
    broadcastContacts,
    broadcastDevEvent,
    broadcastToRoom,
    disconnect: () => {},
  };

  /** Encodes and sends one message, dropping it if the socket is already gone. */
  function send(socket: Socket, message: ServerMessage): void {
    let frame: Uint8Array;
    try {
      frame = encodeMessage(message);
    } catch (error) {
      console.error(`Could not encode a ${message.type} message:`, error);
      return;
    }

    try {
      socket.send(frame);
    } catch (error) {
      // A closed socket must not take the room down with it.
      console.warn(`Dropped a ${message.type} message for a closed socket:`, error);
    }
  }

  function sendError(socket: Socket, code: string, message: string): void {
    ctx.send(socket, { type: 'error', code, message });
  }

  /** Returns the room's dev attempt log, creating it on first use. */
  function devLogFor(roomCode: string): DevLog {
    const existing = ctx.devLogs.get(roomCode);
    if (existing !== undefined) {
      return existing;
    }
    const log = new DevLog();
    ctx.devLogs.set(roomCode, log);
    return log;
  }

  /** Returns the room's combat state, creating it if the room predates this map. */
  function worldFor(room: Room): WorldState {
    const existing = ctx.worlds.get(room.code);
    if (existing !== undefined) {
      return existing;
    }
    const world = createWorld(createRng(seedFromString(room.code)), {
      nights: options.nights,
      run: options.run,
      light: options.light,
      revive: options.revive,
      preset: room.preset,
      arenaId: room.arenaId ?? DEFAULT_ARENA_ID,
      seed: room.code,
      runId: ctx.store === null ? '' : mintRunId(),
    });
    ctx.worlds.set(room.code, world);
    return world;
  }

  /** Mints a fresh run identity (a UUID, which fits the 64-byte wire strings). */
  function mintRunId(): string {
    return randomUUID();
  }

  /**
   * Records a just-ended run exactly once (FR-3/FR-10). No-op without a
   * store, for live worlds, and for unrecorded runs (empty run id). The
   * per-room map short-circuits repeat ticks; the store's INSERT OR IGNORE
   * is the authority, so a duplicate call inserts nothing either way.
   */
  function recordEndedRun(room: Room, world: WorldState): void {
    const store = ctx.store;
    if (store === null || !world.ended || world.runId === '') {
      return;
    }
    if (recordedRuns.get(room.code) === world.runId) {
      return;
    }
    try {
      const participants: RunPlayerRecord[] = [];
      for (const player of room.players.values()) {
        const token = player.identityToken;
        if (token === undefined || token === '') {
          continue;
        }
        const combat = world.players.get(player.id);
        participants.push({
          token,
          name: player.displayName,
          kills: combat?.kills ?? 0,
          revives: combat?.revives ?? 0,
          damage: Math.round(combat?.damage ?? 0),
          downs: combat?.downs ?? 0,
        });
      }
      store.recordRun(
        {
          id: world.runId,
          endedAtIso: new Date().toISOString(),
          difficulty: room.preset,
          arena: room.arenaId ?? DEFAULT_ARENA_ID,
          outcome: world.phase === NIGHT_PHASE.victory ? 'victory' : 'defeat',
          nightsReached: world.night,
          durationS: Math.round(world.simTimeMs / 1000),
          seed: world.seed,
          version: RUN_RECORD_SCHEMA_VERSION,
        },
        participants,
      );
      recordedRuns.set(room.code, world.runId);
    } catch (error) {
      // A store failure must never take the tick loop down with it.
      console.error(`Could not record ended run ${world.runId} for room ${room.code}:`, error);
    }
  }

  function broadcastSnapshot(room: Room, nowMs: number): void {
    const sockets = ctx.socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }

    const world = ctx.worlds.get(room.code);
    if (world === undefined) {
      return;
    }

    const players: SnapshotPlayer[] = [];
    for (const player of activePlayers(ctx, room)) {
      const combat = ensurePlayer(world, player.id);
      players.push({
        id: player.id,
        name: player.displayName,
        x: player.x,
        y: player.y,
        aim: player.aim,
        hp: combat.hp,
        downed: combat.downed,
        kills: combat.kills,
        embers: combat.embers,
        tag: combat.tag,
        bleedoutMs: Math.max(0, Math.round(combat.bleedoutMs)),
        revives: combat.revives,
        weaponId: wireIdFor(combat),
        shield: clampShield(combat.shield),
        aura: statsFor(combat.loadout, CARDS, combat.weaponId).auraRegenPerSecond > 0,
        isHost: player.id === room.hostId,
        slowed: (combat.slowedUntilMs ?? 0) > world.simTimeMs,
      });
    }

    let boss: SnapshotBoss | null = null;
    const entity = world.boss;
    if (entity !== null) {
      const simNowMs = world.simTimeMs;
      const remaining = (untilMs: number): number => Math.max(0, Math.round(untilMs - simNowMs));
      boss = {
        id: entity.id,
        kind: entity.kind,
        x: entity.x,
        y: entity.y,
        hp: Math.max(0, Math.round(entity.hp)),
        maxHp: Math.round(entity.maxHp),
        phase: entity.phase,
        state: entity.state,
        shieldUp: entity.shieldUp,
        burning: isBurning(entity.burn),
        slowed: (entity.slowRemainingMs ?? 0) > 0,
        weakPointMs: remaining(entity.weakPointUntilMs),
        enrageMs: remaining(entity.enragedAtMs),
        warningMs: remaining(entity.warningUntilMs),
        attackKind: entity.attackKind,
        attackImpactMs: remaining(entity.attackImpactMs),
      };
    }

    const hazards = snapshotHazards(world);
    const message: SnapshotMessage = {
      type: 'snapshot',
      tick: ctx.tick,
      // u32 milliseconds since this server booted; sim deadlines use sim time.
      serverTimeMs: Math.max(0, nowMs - ctx.startedAtMs) >>> 0,
      boss,
      preset: room.preset,
      arenaId: room.arenaId ?? DEFAULT_ARENA_ID,
      ...(hazards.length === 0 ? {} : { hazards }),
      ...(world.runId === '' ? {} : { runId: world.runId }),
      ...(world.paused ? { paused: true } : {}),
      away: awayRoster(ctx, room),
      roomCode: room.code,
      night: world.night,
      phase: world.phase,
      remainingMs:
        world.phase === NIGHT_PHASE.night
          ? Math.max(0, Math.ceil(world.nightRemainingMs))
          : world.phase === NIGHT_PHASE.dawn
            ? Math.max(0, Math.ceil(world.dawnRemainingMs))
            : 0,
      lightRadius: world.lightRadius,
      flareCharge: Math.round(world.flareCharge),
      fireHp: world.fireHp,
      fireMaxHp: world.fireMaxHp,
      ended: world.ended,
      players,
      embers: world.droppedEmbers.map((ember): SnapshotEmber => ({
        id: ember.id,
        x: ember.x,
        y: ember.y,
      })),
      enemies: world.enemies.map((enemy): SnapshotEnemy => ({
        id: enemy.id,
        kind: enemy.kind,
        x: enemy.x,
        y: enemy.y,
        hp: enemy.hp,
        maxHp: enemy.maxHp,
        burning: isBurning(enemy.burn),
        slowed: (enemy.slowRemainingMs ?? 0) > 0,
      })),
      projectiles: world.projectiles.map((projectile) => ({
        id: projectile.id,
        x: projectile.x,
        y: projectile.y,
        radius: projectile.radius,
      })),
    };

    ctx.broadcastToRoom({
      roomCode: room.code,
      label: 'the snapshot',
      encode: () => encodeMessage(message),
    });
  }

  /** Sends one resolved dawn flare to the whole room, encoded once. */
  function broadcastBellPulse(roomCode: string, message: BellPulseMessage): void {
    ctx.broadcastToRoom({
      roomCode,
      label: 'a bell pulse',
      encode: () => encodeMessage(message),
    });
  }

  function broadcastFlare(room: Room, flare: FlareResolution): void {
    ctx.broadcastToRoom({
      roomCode: room.code,
      label: 'the flare',
      encode: () => encodeMessage({ type: 'flareFired', ...flare }),
    });
  }

  /**
   * Sends one boss attack start to the whole room, encoded once. Sim timestamps
   * are rebased onto the server clock so clients can schedule their own tells.
   */
  function broadcastBossAttack(
    room: Room,
    event: BossAttackEvent,
    nowMs: number,
    simNowMs: number,
  ): void {
    const serverNowMs = Math.max(0, nowMs - ctx.startedAtMs);
    const message: BossAttackMessage = {
      type: 'bossAttack',
      attackId: event.attackId,
      attackKind: event.kind,
      x: event.x,
      y: event.y,
      angle: event.angle,
      startedAtMs: Math.max(0, Math.round(serverNowMs + (event.startedAtSimMs - simNowMs))),
      impactAtMs: Math.max(0, Math.round(serverNowMs + (event.impactAtSimMs - simNowMs))),
      radius: event.radius,
      arcDeg: event.arcDeg,
      damage: event.damage,
      fireDamage: event.fireDamage,
      knockback: event.knockback,
    };

    ctx.broadcastToRoom({
      roomCode: room.code,
      label: 'a boss attack',
      encode: () => encodeMessage(message),
    });
  }

  /** Sends the resolved chain path to every client in the room, encoded once. */
  function broadcastChainArc(room: Room, arc: ChainArcMessage): void {
    ctx.broadcastToRoom({
      roomCode: room.code,
      label: 'a chain arc',
      encode: () => encodeMessage(arc),
    });
  }

  /** Sends each contact hitbox once per room, encoded once. */
  function broadcastContacts(room: Room, contacts: readonly EnemyContactEvent[]): void {
    for (const contact of contacts) {
      ctx.broadcastToRoom({
        roomCode: room.code,
        label: 'a contact',
        encode: () => encodeMessage({ type: 'enemyContact', ...contact }),
      });
    }
  }

  /** Sends one dev-only JSON event to every socket in the room. */
  function broadcastDevEvent(room: Room, payload: Record<string, unknown>): void {
    ctx.broadcastToRoom({
      roomCode: room.code,
      label: 'a dev event',
      encode: () => JSON.stringify({ type: 'devEvent', ...payload }),
    });
  }

  /** The single room-scoped send seam, with the map bound by this session. */
  function broadcastToRoom(spec: RoomBroadcastSpec): void {
    broadcast({ socketsByRoom: ctx.socketsByRoom, ...spec });
  }

  // 32 crypto-random bytes as hex: unguessable and scoped to this run. Only the
  // hash is stored; the raw value goes to the owning client and is never logged.
  function issueToken(roomCode: string, playerId: string, awaySinceMs: number | null): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const token = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    ctx.reconnects.set(playerId, {
      roomCode,
      tokenHash: hashReconnectToken(token),
      awaySinceMs,
    });
    return token;
  }

  function attach(socket: Socket, room: Room, playerId: string): string {
    socket.data.playerId = playerId;
    socket.data.roomCode = room.code;

    const token = issueToken(room.code, playerId, null);

    const sockets = ctx.socketsByRoom.get(room.code);
    if (sockets === undefined) {
      ctx.socketsByRoom.set(room.code, new Set([socket]));
      return token;
    }
    sockets.add(socket);
    return token;
  }

  function rotateSeatToken(playerId: string): string | null {
    const seat = ctx.reconnects.get(playerId);
    if (seat === undefined) {
      return null;
    }
    return issueToken(seat.roomCode, playerId, seat.awaySinceMs);
  }

  function sendWelcome(socket: Socket, room: Room, playerId: string, token: string): void {
    const roster: RosterEntry[] = [];
    for (const player of room.players.values()) {
      const seat = ctx.reconnects.get(player.id);
      const away = seat !== undefined && seat.awaySinceMs !== null;
      roster.push({
        id: player.id,
        displayName: player.displayName,
        ...(away ? { away: true } : {}),
        ...(player.id === room.hostId ? { isHost: true } : {}),
      });
    }
    ctx.send(socket, {
      type: 'welcome',
      playerId,
      roomCode: room.code,
      roster,
      token,
      preset: room.preset,
      arenaId: room.arenaId ?? DEFAULT_ARENA_ID,
    });
  }

  /** Sends one player's private loadout; never broadcast. */
  function sendLoadout(socket: Socket, world: WorldState, playerId: string): void {
    const state = world.players.get(playerId);
    if (state === undefined) {
      return;
    }
    ctx.send(socket, {
      type: 'loadout',
      playerId,
      cards: loadoutCards(state.loadout),
      weaponId: wireIdFor(state),
    });
  }

  /** Sends one player's private offer when one is outstanding. */
  function sendOffer(socket: Socket, world: WorldState, playerId: string): void {
    const state = world.players.get(playerId);
    if (state === undefined || state.offer.length === 0) {
      return;
    }

    const cards: CardOffer[] = state.offer.map((cardId) => ({
      cardId,
      tag: cardById(cardId)?.tag ?? 0,
      stacks: state.loadout[cardId] ?? 0,
    }));

    ctx.send(socket, {
      type: 'offer',
      cards,
      catchUp: Math.max(0, state.picksRemaining - 1),
      expiresInMs: Math.max(0, Math.ceil(world.dawnRemainingMs)),
    });
  }

  /** Sends every player in the room their own loadout. */
  function sendRoomLoadouts(room: Room, world: WorldState): void {
    const sockets = ctx.socketsByRoom.get(room.code);
    if (sockets === undefined) {
      return;
    }
    for (const socket of sockets) {
      const playerId = socket.data.playerId;
      if (playerId !== null) {
        sendLoadout(socket, world, playerId);
      }
    }
  }

  /** Sends one dev result as JSON text; a closed socket must not throw. */
  function sendDevResult(
    socket: Socket,
    result: DevResult & { readonly requestId?: string },
  ): void {
    try {
      socket.send(JSON.stringify({ type: 'devResult', ...result }));
    } catch (error) {
      console.warn('Dropped a dev result for a closed socket:', error);
    }
  }

  /** Records one attempt with the player, time, verb, and result (FR-11). */
  function recordDevAttempt(
    roomCode: string | null,
    playerId: string,
    verb: string,
    result: DevAttemptResult,
  ): void {
    // A sender with no room has no transcript yet; nothing to attribute it to.
    if (roomCode === null) {
      return;
    }
    ctx.devLogFor(roomCode).record({
      at: new Date().toISOString(),
      playerId,
      verb,
      ok: result.ok,
      ...(result.error === undefined ? {} : { error: result.error }),
    });
  }

  return ctx;
}
