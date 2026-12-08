/**
 * The Emberfall game server.
 *
 * One Bun HTTP server owns the health endpoint, the `/ws` upgrade, every room,
 * and the fixed 20 Hz snapshot tick (GDD §16). Membership and the roster are
 * server-authoritative; the avatar position is client-owned, so a `state`
 * message only updates the position the server relays in the next snapshot.
 *
 * `createServer` is importable so tests and the smoke script can boot the
 * server on an ephemeral port (0) instead of the development port.
 */
import {
  MAX_FRAME_BYTES,
  MAX_HP,
  NIGHT_PHASE,
  createRng,
  decodeMessage,
  encodeMessage,
  seedFromString,
  type BellPulseMessage,
  type BossAttackMessage,
  type CardOffer,
  type ChainArcMessage,
  type HitMessage,
  type HitResultMessage,
  type JoinMessage,
  type PickMessage,
  type ProtocolMessage,
  type ReadyMessage,
  type ReviveBurstMessage,
  type ReviveMessage,
  type RevivedMessage,
  type RosterEntry,
  type ServerMessage,
  type ShotEventMessage,
  type ShotMessage,
  type SnapshotBoss,
  type SnapshotEmber,
  type SnapshotEnemy,
  type SnapshotMessage,
  type SnapshotPlayer,
  type StateMessage,
  type StokeMessage,
} from '@emberfall/shared';
import {
  cardById,
  CARDS,
  PISTOL,
  weaponById,
  type LightSettings,
  type Night,
  type ReviveSettings,
  type RunSettings,
} from '@emberfall/content';
import type { Server, ServerWebSocket } from 'bun';
import { statSync } from 'node:fs';

import { DevLog, executeDevCommand, parseDevFrame, devVerb, type DevResult } from './dev.ts';
import { RoomRegistry, validateJoin, type Room } from './rooms.ts';
import { loadoutCards, statsFor } from './sim/loadout.ts';
import {
  acceptHit,
  allPlayersReady,
  applyReport,
  autoPickPending,
  beginDawnOffer,
  clampShotOrigin,
  createWorld,
  ensurePlayer,
  evaluateEnd,
  grantCatchUp,
  isBurning,
  pickCard,
  registerShot,
  removePlayer,
  resolveBellPulse,
  resolveConeShot,
  REVIVE_STALE_REPORT_GRACE_MS,
  restartRun,
  revivePlayer,
  setPlayerReady,
  startCombat,
  startStoke,
  stepWorld,
  stopStoke,
  type BossAttackEvent,
  type EnemyContactEvent,
  type FlareResolution,
  type WorldState,
} from './sim/world.ts';
import { DEFAULT_CLIENT_DIR, isImmutableAsset, resolveStaticPath } from './static.ts';

/** 20 Hz snapshot tick. */
export const TICK_MS = 50;

/** Rooms are swept for expiry once a minute. */
export const SWEEP_INTERVAL_MS = 60 * 1000;

/** Per-connection state. Both fields stay null until a validated `join`. */
interface SocketData {
  playerId: string | null;
  roomCode: string | null;
}

type Socket = ServerWebSocket<SocketData>;

/** The wire id of a player's authoritative active weapon, never client-supplied. */
function wireIdFor(state: { readonly weaponId?: string }): number {
  return weaponById(state.weaponId ?? '')?.wireId ?? PISTOL.wireId;
}

/** Shield is an integer in 0..MAX_HP on the wire, whatever the client reported. */
function clampShield(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(MAX_HP, Math.max(0, Math.round(value)));
}

/** The server handle plus the deterministic cleanup seams used by integration tests. */
export type GameServer = Server<SocketData> & {
  /** Sweeps expired rooms now; `nowMs` injects a clock past the idle TTL. */
  readonly sweepRooms: (nowMs?: number) => string[];
  /** Read-only probe for whether a room still owns a dev log. */
  readonly hasDevLog: (roomCode: string) => boolean;
};

export interface ServerOptions {
  /** 0 lets the OS pick a port, which tests and the smoke script rely on. */
  readonly port?: number;
  /** Built client directory; overridable so tests can serve a fixture. */
  readonly clientDir?: string;
  /** Night table override; integration tests use short nights and dawns. */
  readonly nights?: readonly Night[];
  /** Run tuning override, paired with a short night table. */
  readonly run?: RunSettings;
  /** Light tuning override, paired with a short night table. */
  readonly light?: LightSettings;
  /** Down, bleedout, and revive tuning override. */
  readonly revive?: ReviveSettings;
  /** Dev console gate; defaults to `DEV_TOOLS === '1'` and must never be set in production. */
  readonly devTools?: boolean;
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
  send(socket, { type: 'error', code, message });
}

export function createServer(options: ServerOptions = {}): GameServer {
  const registry = new RoomRegistry();
  // Resolve the gate once, at creation, so a running process cannot flip it.
  const devTools = options.devTools ?? process.env.DEV_TOOLS === '1';
  /** Dev attempt history per room, created with the room and dropped by the sweep. */
  const devLogs = new Map<string, DevLog>();
  const clientDir = options.clientDir ?? DEFAULT_CLIENT_DIR;
  /** Sockets per room, so leaving a room cannot broadcast to a stale code. */
  const socketsByRoom = new Map<string, Set<Socket>>();
  /** Combat state per room, created with the room and dropped by the sweep. */
  const worlds = new Map<string, WorldState>();
  /** Rooms whose latest restart is still inside the stale-report grace. */
  const restartedRooms = new Set<string>();
  const startedAtMs = Date.now();
  let tick = 0;

  /** Returns the room's dev attempt log, creating it on first use. */
  function devLogFor(roomCode: string): DevLog {
    const existing = devLogs.get(roomCode);
    if (existing !== undefined) {
      return existing;
    }
    const log = new DevLog();
    devLogs.set(roomCode, log);
    return log;
  }

  /** Returns the room's combat state, creating it if the room predates this map. */
  function worldFor(room: Room): WorldState {
    const existing = worlds.get(room.code);
    if (existing !== undefined) {
      return existing;
    }
    const world = createWorld(createRng(seedFromString(room.code)), {
      nights: options.nights,
      run: options.run,
      light: options.light,
      revive: options.revive,
      seed: room.code,
    });
    worlds.set(room.code, world);
    return world;
  }

  function broadcastSnapshot(room: Room, nowMs: number): void {
    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }

    const world = worlds.get(room.code);
    if (world === undefined) {
      return;
    }

    const players: SnapshotPlayer[] = [];
    for (const player of room.players.values()) {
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

    const message: SnapshotMessage = {
      type: 'snapshot',
      tick,
      // u32 milliseconds since this server booted; sim deadlines use sim time.
      serverTimeMs: Math.max(0, nowMs - startedAtMs) >>> 0,
      boss,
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

    let frame: Uint8Array;
    try {
      frame = encodeMessage(message);
    } catch (error) {
      console.error(`Could not encode the snapshot for room ${room.code}:`, error);
      return;
    }

    for (const socket of sockets) {
      try {
        socket.send(frame);
      } catch (error) {
        console.warn(`Dropped a snapshot for room ${room.code}:`, error);
      }
    }
  }

  /** Sends one resolved dawn flare to the whole room, encoded once. */
  /** The pulse ring belongs to everyone, including the wielder (FR-5). */
  function broadcastBellPulse(roomCode: string, message: BellPulseMessage): void {
    const sockets = socketsByRoom.get(roomCode);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }
    let frame: Uint8Array;
    try {
      frame = encodeMessage(message);
    } catch (error) {
      console.error(`Could not encode a bell pulse for room ${roomCode}:`, error);
      return;
    }
    for (const socket of sockets) {
      try {
        socket.send(frame);
      } catch (error) {
        console.warn(`Dropped a bell pulse for room ${roomCode}:`, error);
      }
    }
  }

  function broadcastFlare(room: Room, flare: FlareResolution): void {
    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }

    let frame: Uint8Array;
    try {
      frame = encodeMessage({ type: 'flareFired', ...flare });
    } catch (error) {
      console.error(`Could not encode the flare for room ${room.code}:`, error);
      return;
    }

    for (const socket of sockets) {
      try {
        socket.send(frame);
      } catch (error) {
        console.warn(`Dropped a flare for room ${room.code}:`, error);
      }
    }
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
    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }

    const serverNowMs = Math.max(0, nowMs - startedAtMs);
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

    let frame: Uint8Array;
    try {
      frame = encodeMessage(message);
    } catch (error) {
      console.error(`Could not encode a boss attack for room ${room.code}:`, error);
      return;
    }

    for (const socket of sockets) {
      try {
        socket.send(frame);
      } catch (error) {
        console.warn(`Dropped a boss attack for room ${room.code}:`, error);
      }
    }
  }

  /** Sends the resolved chain path to every client in the room, encoded once. */
  function broadcastChainArc(room: Room, arc: ChainArcMessage): void {
    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }
    let frame: Uint8Array;
    try {
      frame = encodeMessage(arc);
    } catch (error) {
      console.error(`Could not encode a chain arc for room ${room.code}:`, error);
      return;
    }
    for (const socket of sockets) {
      try {
        socket.send(frame);
      } catch (error) {
        console.warn(`Dropped a chain arc for room ${room.code}:`, error);
      }
    }
  }

  /** Sends each contact hitbox once per room, encoded once. */
  function broadcastContacts(room: Room, contacts: readonly EnemyContactEvent[]): void {
    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }

    for (const contact of contacts) {
      let frame: Uint8Array;
      try {
        frame = encodeMessage({ type: 'enemyContact', ...contact });
      } catch (error) {
        console.error(`Could not encode a contact for room ${room.code}:`, error);
        continue;
      }

      for (const socket of sockets) {
        try {
          socket.send(frame);
        } catch (error) {
          console.warn(`Dropped a contact for room ${room.code}:`, error);
        }
      }
    }
  }

  function attach(socket: Socket, room: Room, playerId: string): void {
    socket.data.playerId = playerId;
    socket.data.roomCode = room.code;

    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined) {
      socketsByRoom.set(room.code, new Set([socket]));
      return;
    }
    sockets.add(socket);
  }

  function sendWelcome(socket: Socket, room: Room, playerId: string): void {
    const roster: RosterEntry[] = [];
    for (const player of room.players.values()) {
      roster.push({ id: player.id, displayName: player.displayName });
    }
    send(socket, { type: 'welcome', playerId, roomCode: room.code, roster });
  }

  /** Sends one player's private loadout; never broadcast. */
  function sendLoadout(socket: Socket, world: WorldState, playerId: string): void {
    const state = world.players.get(playerId);
    if (state === undefined) {
      return;
    }
    send(socket, {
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

    send(socket, {
      type: 'offer',
      cards,
      catchUp: Math.max(0, state.picksRemaining - 1),
      expiresInMs: Math.max(0, Math.ceil(world.dawnRemainingMs)),
    });
  }

  /** Sends every player in the room their own loadout. */
  function sendRoomLoadouts(room: Room, world: WorldState): void {
    const sockets = socketsByRoom.get(room.code);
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

  /** Sends one dev-only JSON event to every socket in the room. */
  function broadcastDevEvent(room: Room, payload: Record<string, unknown>): void {
    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }

    let frame: string;
    try {
      frame = JSON.stringify({ type: 'devEvent', ...payload });
    } catch (error) {
      console.error(`Could not encode a dev event for room ${room.code}:`, error);
      return;
    }

    for (const socket of sockets) {
      try {
        socket.send(frame);
      } catch (error) {
        console.warn(`Dropped a dev event for room ${room.code}:`, error);
      }
    }
  }

  function handleJoin(socket: Socket, message: JoinMessage): void {
    const validation = validateJoin(message.roomCode, message.displayName);
    if (!validation.ok) {
      sendError(socket, 'invalid_join', validation.message);
      return;
    }
    if (socket.data.playerId !== null) {
      sendError(socket, 'invalid_message', 'This connection has already joined a room.');
      return;
    }

    const playerId = crypto.randomUUID();

    if (validation.roomCode === '') {
      const { room } = registry.createRoom(validation.displayName, playerId);
      const world = worldFor(room);
      ensurePlayer(world, playerId);
      startCombat(world, room.players.values());
      attach(socket, room, playerId);
      sendWelcome(socket, room, playerId);
      sendLoadout(socket, world, playerId);
      broadcastSnapshot(room, Date.now());
      return;
    }

    const joined = registry.joinRoom(validation.roomCode, playerId, validation.displayName);
    if (!joined.ok) {
      sendError(
        socket,
        joined.reason,
        joined.reason === 'room_full'
          ? 'That room already has four players.'
          : 'No room has that code.',
      );
      return;
    }

    const world = worldFor(joined.room);
    ensurePlayer(world, playerId);
    grantCatchUp(world, playerId);
    startCombat(world, joined.room.players.values());
    attach(socket, joined.room, playerId);
    sendWelcome(socket, joined.room, playerId);
    sendLoadout(socket, world, playerId);
    if (world.phase === NIGHT_PHASE.dawn) {
      beginDawnOffer(world, playerId);
      sendOffer(socket, world, playerId);
    }
    broadcastSnapshot(joined.room, Date.now());
  }

  function handleState(socket: Socket, message: StateMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      sendError(socket, 'invalid_message', 'Join a room before sending state.');
      return;
    }
    // A stale or forged id must never move somebody else's avatar.
    if (message.playerId !== playerId) {
      return;
    }

    const room = registry.getRoom(roomCode);
    const player = room?.players.get(playerId);
    if (room === undefined || player === undefined) {
      return;
    }
    if (
      !Number.isFinite(message.x) ||
      !Number.isFinite(message.y) ||
      !Number.isFinite(message.aim)
    ) {
      sendError(socket, 'protocol_error', 'State coordinates must be finite.');
      return;
    }

    const world = worlds.get(room.code);
    if (world === undefined) {
      return;
    }

    // The resolved position is what the room stores, so nobody can report a
    // position inside a wall or outside the arena.
    const resolved = applyReport(world, player, message);
    player.x = resolved.x;
    player.y = resolved.y;
    player.aim = message.aim;
    evaluateEnd(world, room.players.values());
  }

  /** Opens or closes a stoke session, translating sim rejections to error codes. */
  function handleStoke(socket: Socket, message: StokeMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      sendError(socket, 'invalid_message', 'Join a room before stoking.');
      return;
    }
    if (!Number.isFinite(message.charge)) {
      sendError(socket, 'invalid_message', 'Stoke charge must be finite.');
      return;
    }

    const room = registry.getRoom(roomCode);
    const world = worlds.get(roomCode);
    if (room === undefined || world === undefined || !room.players.has(playerId)) {
      sendError(socket, 'invalid_message', 'Join a room before stoking.');
      return;
    }

    const rejection =
      message.phase === 'start'
        ? startStoke(world, playerId)
        : stopStoke(world, playerId, message.charge);
    if (rejection === null) {
      return;
    }
    // Dawn, a down, fire death, or a disconnect can settle a held session before
    // the client's stop reaches us. The credit already happened, so the late
    // stop is a silent no-op; replying with an error would show a spurious banner.
    if (message.phase === 'stop' && rejection === 'not_stoking') {
      return;
    }

    if (rejection === 'range') {
      sendError(socket, 'out_of_range', 'Move closer to the fire to stoke.');
    } else if (rejection === 'ended' || rejection === 'paused' || rejection === 'phase') {
      sendError(socket, 'invalid_phase', 'Stoking is not available right now.');
    } else {
      sendError(socket, 'invalid_message', 'That stoke request cannot be accepted.');
    }
  }

  /**
   * Validates a shot sequence, then relays the trail to the rest of the room.
   * Observers receive the server-clamped origin, never the forged client muzzle.
   * The sender already drew its own trail, so it gets no echo.
   */
  function handleShot(socket: Socket, message: ShotMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      sendError(socket, 'invalid_message', 'Join a room before firing.');
      return;
    }
    if (message.playerId !== playerId) {
      return;
    }

    const room = registry.getRoom(roomCode);
    if (room === undefined) {
      return;
    }
    const world = worlds.get(room.code);
    if (world === undefined || world.ended) {
      return;
    }
    const player = room.players.get(playerId);
    if (player === undefined) {
      return;
    }
    const shooter = ensurePlayer(world, playerId);
    const origin = clampShotOrigin({ x: message.x, y: message.y }, { x: player.x, y: player.y });
    if (!registerShot(world, playerId, message.seq, origin)) {
      return;
    }

    // Dawn Bell is an area weapon: the server resolves damage, slow, and the
    // cooldown, then tells the whole room to draw the ring and apply the heal.
    if (statsFor(shooter.loadout, CARDS, shooter.weaponId).weaponKind === 'pulse') {
      const pulse = resolveBellPulse(world, playerId, origin, Date.now());
      for (const hit of pulse.hits) {
        send(socket, {
          type: 'hitResult',
          seq: message.seq,
          enemyId: hit.enemyId,
          accepted: hit.outcome.accepted,
          enemyHp: hit.outcome.enemyHp,
          killed: hit.outcome.accepted ? hit.outcome.killed : false,
        });
      }
      if (pulse.reason !== undefined && pulse.reason !== 'weapon') {
        return;
      }
      broadcastBellPulse(room.code, {
        type: 'bellPulse',
        playerId,
        seq: message.seq,
        x: origin.x,
        y: origin.y,
        radius: pulse.radius,
        healAmount: pulse.healAmount,
      });
      return;
    }

    // Cone weapons resolve every struck body on the shot tick; the client never
    // reports these hits itself, so the shooter gets one HitResult per target.
    const cone = resolveConeShot(world, playerId, origin, message.aim, Date.now());
    for (const hit of cone.hits) {
      send(socket, {
        type: 'hitResult',
        seq: message.seq,
        enemyId: hit.enemyId,
        accepted: hit.outcome.accepted,
        enemyHp: hit.outcome.enemyHp,
        killed: hit.outcome.accepted ? hit.outcome.killed : false,
      });
    }

    // A refused cone tick must not fan out VFX and audio to other players.
    // Non-cone weapons report reason 'weapon' and still broadcast normally.
    if (cone.reason !== undefined && cone.reason !== 'weapon') {
      return;
    }

    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size <= 1) {
      return;
    }

    const event: ShotEventMessage = {
      type: 'shotEvent',
      playerId,
      seq: message.seq,
      x: origin.x,
      y: origin.y,
      aim: message.aim,
      weaponId: wireIdFor(shooter),
    };
    let frame: Uint8Array;
    try {
      frame = encodeMessage(event);
    } catch (error) {
      console.error(`Could not encode a shot for room ${room.code}:`, error);
      return;
    }

    for (const other of sockets) {
      if (other === socket) {
        continue;
      }
      try {
        other.send(frame);
      } catch (error) {
        console.warn(`Dropped a shot for room ${room.code}:`, error);
      }
    }
  }

  /**
   * Runs a hit report through the simulation validator and always answers the
   * reporter with exactly one verdict, accepted or not.
   */
  function handleHit(socket: Socket, message: HitMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      sendError(socket, 'invalid_message', 'Join a room before reporting a hit.');
      return;
    }
    if (message.playerId !== playerId) {
      return;
    }

    const room = registry.getRoom(roomCode);
    const player = room?.players.get(playerId);
    const world = room === undefined ? undefined : worlds.get(room.code);
    if (room === undefined || player === undefined || world === undefined) {
      send(socket, {
        type: 'hitResult',
        seq: message.seq,
        enemyId: message.enemyId,
        accepted: false,
        enemyHp: 0,
        killed: false,
      });
      return;
    }

    const outcome = acceptHit(
      world,
      playerId,
      message.enemyId,
      message.damage,
      { x: player.x, y: player.y },
      Date.now(),
      message.seq,
    );
    const result: HitResultMessage = outcome.accepted
      ? {
          type: 'hitResult',
          seq: message.seq,
          enemyId: message.enemyId,
          accepted: true,
          enemyHp: outcome.enemyHp,
          killed: outcome.killed,
        }
      : {
          type: 'hitResult',
          seq: message.seq,
          enemyId: message.enemyId,
          accepted: false,
          enemyHp: outcome.enemyHp,
          killed: false,
        };
    send(socket, result);

    // Chain Spark jumps are resolved with the primary hit; each secondary body
    // gets its own verdict and the room receives the ordered arc when it hopped.
    for (const chainHit of outcome.chainHits ?? []) {
      send(socket, {
        type: 'hitResult',
        seq: message.seq,
        enemyId: chainHit.enemyId,
        accepted: chainHit.outcome.accepted,
        enemyHp: chainHit.outcome.enemyHp,
        killed: chainHit.outcome.accepted ? chainHit.outcome.killed : false,
      });
    }
    if (outcome.chainArc !== undefined) {
      broadcastChainArc(room, outcome.chainArc);
    }
  }

  /** Applies one private dawn pick and answers with the new loadout. */
  function handlePick(socket: Socket, message: PickMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      sendError(socket, 'invalid_message', 'Join a room before picking a card.');
      return;
    }
    if (message.playerId !== playerId) {
      sendError(socket, 'invalid_message', 'That pick belongs to another player.');
      return;
    }

    const room = registry.getRoom(roomCode);
    const world = room === undefined ? undefined : worlds.get(roomCode);
    if (room === undefined || world === undefined) {
      sendError(socket, 'invalid_message', 'That pick has no room to land in.');
      return;
    }

    if (world.phase !== NIGHT_PHASE.dawn || !pickCard(world, playerId, message.cardId)) {
      sendError(socket, 'invalid_message', 'That card is not in this dawn offer.');
      return;
    }

    sendLoadout(socket, world, playerId);
    if ((world.players.get(playerId)?.picksRemaining ?? 0) > 0) {
      beginDawnOffer(world, playerId);
      sendOffer(socket, world, playerId);
    }
  }

  /** Marks a player ready; when the whole room is ready, dawn ends next tick. */
  function handleReady(socket: Socket, message: ReadyMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      sendError(socket, 'invalid_message', 'Join a room before readying up.');
      return;
    }
    if (message.playerId !== playerId) {
      sendError(socket, 'invalid_message', 'That ready flag belongs to another player.');
      return;
    }

    const room = registry.getRoom(roomCode);
    const world = room === undefined ? undefined : worlds.get(roomCode);
    if (room === undefined || world === undefined) {
      return;
    }

    setPlayerReady(world, playerId, message.ready);
    if (message.ready && allPlayersReady(world, room.players.values())) {
      world.dawnRemainingMs = 0;
    }
  }

  /**
   * Validates one revive intent and, when it holds, tells the target they are up
   * and broadcasts the burst to the room. A refusal is silent: the requester's
   * own channel progress simply never completes.
   */
  function handleRevive(socket: Socket, message: ReviveMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      return;
    }
    const room = registry.getRoom(roomCode);
    const world = room === undefined ? undefined : worlds.get(room.code);
    const requester = room?.players.get(playerId);
    if (room === undefined || world === undefined || requester === undefined) {
      return;
    }
    if (message.targetId === playerId) {
      return;
    }

    const positions = new Map<string, { x: number; y: number }>();
    for (const player of room.players.values()) {
      positions.set(player.id, { x: player.x, y: player.y });
    }

    const outcome = revivePlayer(world, playerId, message.targetId, positions);
    if (!outcome.ok) {
      return;
    }

    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined) {
      return;
    }

    const revived: RevivedMessage = {
      type: 'revived',
      byId: playerId,
      byName: requester.displayName,
      hp: outcome.hp,
      shield: clampShield(outcome.shield),
    };
    for (const target of sockets) {
      if (target.data.playerId === message.targetId) {
        send(target, revived);
        break;
      }
    }

    const burst: ReviveBurstMessage = {
      type: 'reviveBurst',
      byId: playerId,
      targetId: message.targetId,
      shield: clampShield(outcome.reviverShield),
    };
    let frame: Uint8Array;
    try {
      frame = encodeMessage(burst);
    } catch (error) {
      console.error(`Could not encode a revive burst for room ${room.code}:`, error);
      return;
    }
    for (const recipient of sockets) {
      try {
        recipient.send(frame);
      } catch (error) {
        console.warn(`Dropped a revive burst for room ${room.code}:`, error);
      }
    }
  }

  /**
   * Broadcasts a downed player's Help ping. Only a wisp may ping, one per
   * `revive.pingCooldownMs`, and the room position is the server's, never the
   * payload's.
   */
  function handleHelpPing(socket: Socket): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      return;
    }
    const room = registry.getRoom(roomCode);
    const world = room === undefined ? undefined : worlds.get(room.code);
    if (room === undefined || world === undefined) {
      return;
    }
    const player = room.players.get(playerId);
    const state = world.players.get(playerId);
    if (player === undefined || state === undefined || !state.downed) {
      return;
    }
    if (
      state.lastHelpPingAtMs !== 0 &&
      world.simTimeMs - state.lastHelpPingAtMs < world.revive.pingCooldownMs
    ) {
      return;
    }
    state.lastHelpPingAtMs = world.simTimeMs;

    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }

    let frame: Uint8Array;
    try {
      frame = encodeMessage({
        type: 'helpPingEvent',
        playerId,
        x: player.x,
        y: player.y,
      });
    } catch (error) {
      console.error(`Could not encode a help ping for room ${room.code}:`, error);
      return;
    }
    for (const recipient of sockets) {
      try {
        recipient.send(frame);
      } catch (error) {
        console.warn(`Dropped a help ping for room ${room.code}:`, error);
      }
    }
  }

  /**
   * Restarts the finished run in place for the whole room. Any attached player
   * may ask, including one who is downed or spectating; there is no host vote.
   */
  function handleRestart(socket: Socket): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      sendError(socket, 'invalid_message', 'Join a room before restarting.');
      return;
    }
    const room = registry.getRoom(roomCode);
    const world = room === undefined ? undefined : worlds.get(room.code);
    if (room === undefined || world === undefined) {
      sendError(socket, 'invalid_message', 'Join a room before restarting.');
      return;
    }
    if (!world.ended) {
      if (restartedRooms.has(room.code) && world.simTimeMs < REVIVE_STALE_REPORT_GRACE_MS) {
        // A second press (or another player's press) inside the grace of a
        // restart that already landed: no-op, and re-broadcast nothing.
        return;
      }
      restartedRooms.delete(room.code);
      sendError(socket, 'invalid_phase', 'The run has not ended yet.');
      return;
    }

    restartRun(world, room.players.values());
    // Arm the idempotent window: a second press a moment later must not error.
    restartedRooms.add(room.code);
    broadcastSnapshot(room, Date.now());

    const sockets = socketsByRoom.get(room.code);
    if (sockets === undefined || sockets.size === 0) {
      return;
    }
    let frame: Uint8Array;
    try {
      frame = encodeMessage({ type: 'runRestarted' });
    } catch (error) {
      console.error(`Could not encode a run restart for room ${room.code}:`, error);
      return;
    }
    for (const recipient of sockets) {
      try {
        recipient.send(frame);
      } catch (error) {
        console.warn(`Dropped a run restart for room ${room.code}:`, error);
      }
    }
  }

  /** Leaves the room through the disconnect path, then closes the socket. */
  function handleLeave(socket: Socket): void {
    handleDisconnect(socket);
    socket.close();
  }

  function handleClientMessage(socket: Socket, message: ProtocolMessage): void {
    switch (message.type) {
      case 'join':
        handleJoin(socket, message);
        return;
      case 'state':
        handleState(socket, message);
        return;
      case 'shot':
        handleShot(socket, message);
        return;
      case 'hit':
        handleHit(socket, message);
        return;
      case 'pick':
        handlePick(socket, message);
        return;
      case 'ready':
        handleReady(socket, message);
        return;
      case 'revive':
        handleRevive(socket, message);
        return;
      case 'helpPing':
        handleHelpPing(socket);
        return;
      case 'restart':
        handleRestart(socket);
        return;
      case 'leave':
        handleLeave(socket);
        return;
      case 'ping':
        send(socket, { type: 'pong', nonce: message.nonce });
        return;
      case 'pong':
        // The server does not probe clients in M0; an echo is harmless.
        return;
      case 'stoke':
        handleStoke(socket, message);
        return;
      default:
        sendError(socket, 'invalid_message', 'The server does not accept that message.');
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
    result: { readonly ok: boolean; readonly error?: string },
  ): void {
    // A sender with no room has no transcript yet; nothing to attribute it to.
    if (roomCode === null) {
      return;
    }
    devLogFor(roomCode).record({
      at: new Date().toISOString(),
      playerId,
      verb,
      ok: result.ok,
      ...(result.error === undefined ? {} : { error: result.error }),
    });
  }

  /**
   * Handles the dev-only JSON channel. Reachable only when the gate is set at
   * creation; every attempt gets exactly one `devResult` text frame, and no
   * malformed frame may throw out of the socket handler (NFR-2).
   */
  function handleDevText(socket: Socket, raw: string): void {
    const parsed = parseDevFrame(raw);
    if (!parsed.ok) {
      sendDevResult(socket, {
        ok: false,
        error: parsed.error,
        message: parsed.message,
        ...(parsed.requestId === undefined ? {} : { requestId: parsed.requestId }),
      });
      // A parse failure is still attributed when the sender is known.
      if (socket.data.playerId !== null) {
        recordDevAttempt(socket.data.roomCode, socket.data.playerId, '', parsed);
      }
      return;
    }

    const { command, requestId } = parsed.request;
    const verb = devVerb(command);
    const { playerId, roomCode } = socket.data;

    if (playerId === null || roomCode === null) {
      sendDevResult(socket, {
        ok: false,
        error: 'not_joined',
        message: 'Join a room before running dev commands.',
        requestId,
      });
      return;
    }

    const room = registry.getRoom(roomCode);
    const world = room === undefined ? undefined : worlds.get(room.code);
    if (room === undefined || world === undefined) {
      const result: DevResult = {
        ok: false,
        error: 'no_room',
        message: 'That room is no longer active.',
      };
      sendDevResult(socket, { ...result, requestId });
      recordDevAttempt(roomCode, playerId, verb, result);
      return;
    }

    let result: DevResult;
    try {
      result = executeDevCommand(command, {
        playerId,
        roomCode: room.code,
        room,
        world,
        log: devLogFor(room.code),
      });
    } catch (error) {
      console.error(`Dev command "${verb}" failed in room ${room.code}:`, error);
      result = {
        ok: false,
        error: 'server_error',
        message: 'The dev command could not be completed.',
      };
    }

    sendDevResult(socket, { ...result, requestId });
    recordDevAttempt(room.code, playerId, verb, result);

    // A dev transition out of dawn auto-picks any outstanding card, and card
    // and weapon edits change the private loadout; push it as the dawn path does.
    if (
      result.ok &&
      (verb === 'skip' ||
        verb === 'phase' ||
        verb === 'card' ||
        verb === 'clearCards' ||
        verb === 'restart' ||
        verb === 'weapon')
    ) {
      sendRoomLoadouts(room, world);
    }

    // A weapon edit also changes a public combat field, so push a fresh snapshot.
    if (result.ok && (verb === 'restart' || verb === 'weapon')) {
      broadcastSnapshot(room, Date.now());
    }

    // The invulnerability switch is the one dev edit every client should see,
    // so it travels as a JSON event alongside the ordinary result.
    if (result.ok && verb === 'invuln') {
      const data = result.data as
        { readonly playerId?: unknown; readonly on?: unknown } | undefined;
      const targetId = data?.playerId;
      const on = data?.on;
      if (typeof targetId === 'string' && typeof on === 'boolean') {
        broadcastDevEvent(room, { event: 'invulnerable', playerId: targetId, on });
      }
    }
  }

  function handleFrame(socket: Socket, raw: string | Uint8Array): void {
    if (typeof raw === 'string') {
      if (devTools) {
        handleDevText(socket, raw);
        return;
      }
      sendError(socket, 'protocol_error', 'Frames must be binary.');
      return;
    }

    const decoded = decodeMessage(raw);
    if (!decoded.ok) {
      // Surface the codec's own code (`version_mismatch`, `invalid_payload`, …)
      // so peers can tell a stale protocol from a malformed frame.
      sendError(socket, decoded.error.code, decoded.error.message);
      return;
    }

    try {
      handleClientMessage(socket, decoded.message);
    } catch (error) {
      // A bad frame must never take down the socket or the server.
      console.error('Unhandled error while handling a client message:', error);
      sendError(socket, 'server_error', 'The server could not handle that message.');
    }
  }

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

    const room = registry.leaveRoom(roomCode, playerId, Date.now());
    if (room !== undefined) {
      const world = worlds.get(room.code);
      if (world !== undefined) {
        removePlayer(world, playerId);
        evaluateEnd(world, room.players.values());
      }
      broadcastSnapshot(room, Date.now());
    }
  }

  /** Removes rooms idle past the TTL, including their dev logs and combat state. */
  function sweepRooms(nowMs: number = Date.now()): string[] {
    const swept: string[] = [];
    for (const code of registry.sweep(nowMs)) {
      socketsByRoom.delete(code);
      worlds.delete(code);
      devLogs.delete(code);
      restartedRooms.delete(code);
      swept.push(code);
    }
    return swept;
  }

  const server = Bun.serve<SocketData>({
    port: options.port ?? 3000,
    async fetch(request, self) {
      const { pathname } = new URL(request.url);

      if (pathname === '/health') {
        return Response.json({
          status: 'ok',
          rooms: registry.roomCount,
          players: registry.playerCount,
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
        handleFrame(socket, raw);
      },
      close(socket) {
        handleDisconnect(socket);
      },
    },
  });

  const tickTimer = setInterval(() => {
    tick = (tick + 1) >>> 0;
    const nowMs = Date.now();
    for (const room of registry.all()) {
      const world = worlds.get(room.code);
      if (world !== undefined) {
        // Resolve any pending picks just before dawn closes so the timeout pick
        // is recorded in the loadout the player keeps into the next night.
        if (!world.paused && world.phase === NIGHT_PHASE.dawn && world.dawnRemainingMs <= TICK_MS) {
          autoPickPending(world, room.players.values());
          sendRoomLoadouts(room, world);
        }

        const contacts = stepWorld(world, room.players.values(), nowMs, TICK_MS * world.timeScale);
        if (contacts.length > 0) {
          broadcastContacts(room, contacts);
        }

        if (world.lastFlare !== null) {
          const flare = world.lastFlare;
          world.lastFlare = null;
          broadcastFlare(room, flare);
        }

        if (world.lastBossAttack !== null) {
          const attack = world.lastBossAttack;
          world.lastBossAttack = null;
          broadcastBossAttack(room, attack, nowMs, world.simTimeMs);
        }

        // A new dawn sends one private offer per socket, never a broadcast.
        if (world.phase === NIGHT_PHASE.dawn && !world.offersIssued) {
          const sockets = socketsByRoom.get(room.code);
          if (sockets !== undefined) {
            for (const socket of sockets) {
              const playerId = socket.data.playerId;
              if (playerId !== null) {
                beginDawnOffer(world, playerId);
                sendOffer(socket, world, playerId);
              }
            }
          }
          world.offersIssued = true;
        }
      }
      broadcastSnapshot(room, nowMs);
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
