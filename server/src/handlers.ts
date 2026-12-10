/**
 * Client message handling, separated from the HTTP server and tick loop.
 *
 * `createHandlers` takes an explicit `SessionContext` instead of reaching into
 * `createServer`, so every room map and every outbound callback is visible at
 * the seam and can be replaced with a fake in a unit test. Wire format and
 * gameplay rules stay in the shared simulation; this module only sequences them.
 */
import {
  DEFAULT_ARENA_ID,
  NIGHT_PHASE,
  decodeMessage,
  encodeMessage,
  isArenaId,
  isDifficultyPreset,
  type ClearStatsMessage,
  type HitMessage,
  type HitResultMessage,
  type JoinMessage,
  type PauseMessage,
  type PickMessage,
  type ProtocolMessage,
  type ReadyMessage,
  type RecordsRequestMessage,
  type RecordsResponseMessage,
  type ReviveBurstMessage,
  type ReviveMessage,
  type RevivedMessage,
  type ShotEventMessage,
  type ShotMessage,
  type StateMessage,
  type StokeMessage,
} from '@emberfall/shared';
import { CARDS, arenaById } from '@emberfall/content';
import { devVerb, executeDevCommand, parseDevFrame, type DevResult } from './dev.ts';
import { validateJoin } from './rooms.ts';
import { statsFor } from './sim/loadout.ts';
import {
  REVIVE_STALE_REPORT_GRACE_MS,
  acceptHit,
  allPlayersReady,
  applyReport,
  beginDawnOffer,
  clampShotOrigin,
  ensurePlayer,
  evaluateEnd,
  grantCatchUp,
  pickCard,
  registerShot,
  resolveBellPulse,
  resolveConeShot,
  restartRun,
  revivePlayer,
  setPlayerReady,
  startCombat,
  startStoke,
  stopStoke,
} from './sim/world.ts';
import {
  activePlayers,
  clampShield,
  forfeitSeat,
  hashReconnectToken,
  wireIdFor,
  type SessionContext,
  type Socket,
} from './session.ts';

/** A rejoin comes back at half the seat's max HP, downed or not (GDD §16.3 D63). */
const REJOIN_HP_FRACTION = 0.5;

/** The socket-facing entry points of the session's message pipeline. */
export interface MessageHandlers {
  /** Decodes one binary or dev-text frame and dispatches it. */
  readonly handleFrame: (socket: Socket, raw: string | Uint8Array) => void;
  /** Dispatches an already-decoded client message. */
  readonly handleClientMessage: (socket: Socket, message: ProtocolMessage) => void;
  /** Leaves the room through the server-owned disconnect path, then closes. */
  readonly handleLeave: (socket: Socket) => void;
}

/** Builds the protocol handlers bound to one session context. */
export function createHandlers(ctx: SessionContext): MessageHandlers {
  /**
   * Run-history identity intake (FR-2): a new seat's identity token is
   * recorded on the seat and upserted into `players`. Invalid or oversized
   * values are silently ignored — a join is never rejected for history.
   * Rejoins never call this; a seat keeps its original identity.
   */
  function intakeIdentity(
    seat: { identityToken?: string; displayName: string },
    identityToken: string | undefined,
  ): void {
    if (identityToken === undefined || identityToken === '' || identityToken.length > 128) {
      return;
    }
    seat.identityToken = identityToken;
    try {
      ctx.store?.upsertPlayer(identityToken, seat.displayName, new Date().toISOString());
    } catch (error) {
      console.error('Could not upsert run-history player:', error);
    }
  }

  /** The caller's bearer token is usable only as a non-empty string ≤128 chars. */
  function validIdentityToken(identityToken: string): boolean {
    return identityToken !== '' && identityToken.length <= 128;
  }

  function emptyRecordsResponse(): RecordsResponseMessage {
    return {
      type: 'recordsResponse',
      runs: [],
      bests: { bestNight: 0, mostRevives: 0, fastestVictoryS: null, totalRuns: 0 },
    };
  }

  /**
   * Records fetch (FR-6): scoped strictly to the token carried in the
   * message — the lobby panel asks before any join (FR-9) — so no seat or
   * room is involved. Unknown/invalid tokens and a store-less server answer
   * empty history; a bare query never creates a `players` row.
   */
  function handleRecordsRequest(socket: Socket, message: RecordsRequestMessage): void {
    let response = emptyRecordsResponse();
    const store = ctx.store;
    if (store !== null && validIdentityToken(message.identityToken)) {
      try {
        const records = store.getRecords(message.identityToken);
        response = { type: 'recordsResponse', runs: records.runs, bests: records.bests };
      } catch (error) {
        console.error('Could not read run records:', error);
      }
    }
    ctx.send(socket, response);
  }

  /** Clear-stats (FR-7): erase the caller's footprint, then always ack. */
  function handleClearStats(socket: Socket, message: ClearStatsMessage): void {
    const store = ctx.store;
    if (store !== null && validIdentityToken(message.identityToken)) {
      try {
        store.clearPlayer(message.identityToken);
      } catch (error) {
        console.error('Could not clear run records:', error);
      }
    }
    ctx.send(socket, { type: 'recordsCleared' });
  }

  function handleJoin(socket: Socket, message: JoinMessage): void {
    const validation = validateJoin(message.roomCode, message.displayName);
    if (!validation.ok) {
      ctx.sendError(socket, 'invalid_join', validation.message);
      return;
    }
    if (socket.data.playerId !== null) {
      ctx.sendError(socket, 'invalid_message', 'This connection has already joined a room.');
      return;
    }

    const playerId = crypto.randomUUID();

    if (message.token !== undefined && message.token !== '') {
      handleRejoin(socket, validation.roomCode, message.token);
      return;
    }

    if (validation.roomCode === '') {
      // Create-only preset: an unknown value rejects the create (no room), an
      // absent one defaults to Blaze in the registry. A preset on join-by-code
      // below is ignored — the room's locked preset wins.
      if (message.preset !== undefined && !isDifficultyPreset(message.preset)) {
        ctx.sendError(socket, 'invalid_preset', 'Choose Ember, Blaze, or Inferno for a new room.');
        return;
      }
      // Create-only arena: absent or unknown (the codec already drops unknown
      // bytes) defaults to Campsite in the registry. An arenaId on join-by-code
      // below is likewise ignored — the room's locked arena wins.
      const arenaId = isArenaId(message.arenaId) ? message.arenaId : DEFAULT_ARENA_ID;
      const { room } = ctx.registry.createRoom(
        validation.displayName,
        playerId,
        message.preset,
        arenaId,
      );
      const creatorSeat = room.players.get(playerId);
      if (creatorSeat !== undefined) {
        intakeIdentity(creatorSeat, message.identityToken);
      }
      const world = ctx.worldFor(room);
      ensurePlayer(world, playerId);
      startCombat(world, room.players.values());
      const token = ctx.attach(socket, room, playerId);
      ctx.sendWelcome(socket, room, playerId, token);
      ctx.sendLoadout(socket, world, playerId);
      ctx.broadcastSnapshot(room, Date.now());
      return;
    }

    const joined = ctx.registry.joinRoom(validation.roomCode, playerId, validation.displayName);
    if (!joined.ok) {
      ctx.sendError(
        socket,
        joined.reason,
        joined.reason === 'room_full'
          ? 'That room already has four players.'
          : 'No room has that code.',
      );
      return;
    }

    const joinedSeat = joined.room.players.get(playerId);
    if (joinedSeat !== undefined) {
      intakeIdentity(joinedSeat, message.identityToken);
    }
    const world = ctx.worldFor(joined.room);
    ensurePlayer(world, playerId);
    grantCatchUp(world, playerId);
    startCombat(world, joined.room.players.values());
    const token = ctx.attach(socket, joined.room, playerId);
    // A second active player ends any solo pause (FR-6).
    if (activePlayers(ctx, joined.room).length > 1) {
      world.paused = false;
    }
    ctx.sendWelcome(socket, joined.room, playerId, token);
    ctx.sendLoadout(socket, world, playerId);
    if (world.phase === NIGHT_PHASE.dawn) {
      beginDawnOffer(world, playerId);
      ctx.sendOffer(socket, world, playerId);
    }
    ctx.broadcastSnapshot(joined.room, Date.now());
  }

  /**
   * Token-validated rejoin. Only the hash is compared, the clock is the server's,
   * and a successful rejoin retires every earlier socket on the seat before it
   * issues a fresh token — so a stolen old token cannot act again.
   */
  function handleRejoin(socket: Socket, roomCode: string, token: string): void {
    const nowMs = Date.now();
    const tokenHash = hashReconnectToken(token);
    let playerId: string | null = null;
    for (const [id, seat] of ctx.reconnects) {
      if (seat.roomCode === roomCode && seat.tokenHash === tokenHash) {
        playerId = id;
        break;
      }
    }

    const room = ctx.registry.getRoom(roomCode);
    const player = playerId === null ? undefined : room?.players.get(playerId);
    const world = room === undefined ? undefined : ctx.worlds.get(room.code);
    const seat = playerId === null ? undefined : ctx.reconnects.get(playerId);
    if (
      playerId === null ||
      room === undefined ||
      player === undefined ||
      world === undefined ||
      seat === undefined
    ) {
      ctx.sendError(socket, 'invalid_token', 'That reconnect token is not valid for this room.');
      return;
    }
    if (seat.awaySinceMs !== null && nowMs - seat.awaySinceMs >= ctx.reconnectWindowMs) {
      ctx.sendError(socket, 'expired_token', 'The reconnect window has closed.');
      return;
    }
    if (world.ended) {
      ctx.sendError(socket, 'expired_token', 'This run has already ended.');
      return;
    }

    // Clear the old socket's identity before close(): the server's disconnect
    // path would otherwise mark the freshly reactivated seat away again.
    const sockets = ctx.socketsByRoom.get(room.code);
    if (sockets !== undefined) {
      for (const previous of sockets) {
        if (previous === socket || previous.data.playerId !== playerId) {
          continue;
        }
        previous.data.playerId = null;
        previous.data.roomCode = null;
        sockets.delete(previous);
        previous.close();
      }
    }

    seat.awaySinceMs = null;
    room.emptySinceMs = null;
    // A rejoin that makes the room co-op ends any solo pause; a rejoin into a
    // still-solo paused room stays paused (FR-6).
    if (activePlayers(ctx, room).length > 1) {
      world.paused = false;
    }

    // The seat keeps its loadout and embers; only position and HP reset, and a
    // downed player stays downed with the existing bleedout clock running.
    const state = ensurePlayer(world, playerId);
    const maxHp = statsFor(state.loadout, CARDS, state.weaponId).maxHp;
    state.hp = Math.floor(maxHp * REJOIN_HP_FRACTION);
    const fire = arenaById(room.arenaId ?? DEFAULT_ARENA_ID).fire;
    state.lastPosition = { x: fire.x, y: fire.y };
    player.x = fire.x;
    player.y = fire.y;

    const freshToken = ctx.attach(socket, room, playerId);
    ctx.sendWelcome(socket, room, playerId, freshToken);
    ctx.sendLoadout(socket, world, playerId);
    // An outstanding dawn offer is restored; sendOffer no-ops when there is none.
    ctx.sendOffer(socket, world, playerId);
    ctx.broadcastSnapshot(room, nowMs);
  }

  function handleState(socket: Socket, message: StateMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before sending state.');
      return;
    }
    // A stale or forged id must never move somebody else's avatar.
    if (message.playerId !== playerId) {
      return;
    }

    const room = ctx.registry.getRoom(roomCode);
    const player = room?.players.get(playerId);
    if (room === undefined || player === undefined) {
      return;
    }
    if (
      !Number.isFinite(message.x) ||
      !Number.isFinite(message.y) ||
      !Number.isFinite(message.aim)
    ) {
      ctx.sendError(socket, 'protocol_error', 'State coordinates must be finite.');
      return;
    }

    const world = ctx.worlds.get(room.code);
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
      ctx.sendError(socket, 'invalid_message', 'Join a room before stoking.');
      return;
    }
    if (!Number.isFinite(message.charge)) {
      ctx.sendError(socket, 'invalid_message', 'Stoke charge must be finite.');
      return;
    }

    const room = ctx.registry.getRoom(roomCode);
    const world = ctx.worlds.get(roomCode);
    if (room === undefined || world === undefined || !room.players.has(playerId)) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before stoking.');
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
      ctx.sendError(socket, 'out_of_range', 'Move closer to the fire to stoke.');
    } else if (rejection === 'ended' || rejection === 'paused' || rejection === 'phase') {
      ctx.sendError(socket, 'invalid_phase', 'Stoking is not available right now.');
    } else {
      ctx.sendError(socket, 'invalid_message', 'That stoke request cannot be accepted.');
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
      ctx.sendError(socket, 'invalid_message', 'Join a room before firing.');
      return;
    }
    if (message.playerId !== playerId) {
      return;
    }

    const room = ctx.registry.getRoom(roomCode);
    if (room === undefined) {
      return;
    }
    const world = ctx.worlds.get(room.code);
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
        ctx.send(socket, {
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
      ctx.broadcastBellPulse(room.code, {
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
      ctx.send(socket, {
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

    const sockets = ctx.socketsByRoom.get(room.code);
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
    ctx.broadcastToRoom({
      roomCode: room.code,
      label: 'a shot',
      encode: () => encodeMessage(event),
      exclude: socket,
    });
  }

  /**
   * Runs a hit report through the simulation validator and always answers the
   * reporter with exactly one verdict, accepted or not.
   */
  function handleHit(socket: Socket, message: HitMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before reporting a hit.');
      return;
    }
    if (message.playerId !== playerId) {
      return;
    }

    const room = ctx.registry.getRoom(roomCode);
    const player = room?.players.get(playerId);
    const world = room === undefined ? undefined : ctx.worlds.get(room.code);
    if (room === undefined || player === undefined || world === undefined) {
      ctx.send(socket, {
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
    ctx.send(socket, result);

    // Chain Spark jumps are resolved with the primary hit; each secondary body
    // gets its own verdict and the room receives the ordered arc when it hopped.
    for (const chainHit of outcome.chainHits ?? []) {
      ctx.send(socket, {
        type: 'hitResult',
        seq: message.seq,
        enemyId: chainHit.enemyId,
        accepted: chainHit.outcome.accepted,
        enemyHp: chainHit.outcome.enemyHp,
        killed: chainHit.outcome.accepted ? chainHit.outcome.killed : false,
      });
    }
    if (outcome.chainArc !== undefined) {
      ctx.broadcastChainArc(room, outcome.chainArc);
    }
  }

  /** Applies one private dawn pick and answers with the new loadout. */
  function handlePick(socket: Socket, message: PickMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before picking a card.');
      return;
    }
    if (message.playerId !== playerId) {
      ctx.sendError(socket, 'invalid_message', 'That pick belongs to another player.');
      return;
    }

    const room = ctx.registry.getRoom(roomCode);
    const world = room === undefined ? undefined : ctx.worlds.get(roomCode);
    if (room === undefined || world === undefined) {
      ctx.sendError(socket, 'invalid_message', 'That pick has no room to land in.');
      return;
    }

    if (world.phase !== NIGHT_PHASE.dawn || !pickCard(world, playerId, message.cardId)) {
      ctx.sendError(socket, 'invalid_message', 'That card is not in this dawn offer.');
      return;
    }

    ctx.sendLoadout(socket, world, playerId);
    if ((world.players.get(playerId)?.picksRemaining ?? 0) > 0) {
      beginDawnOffer(world, playerId);
      ctx.sendOffer(socket, world, playerId);
    }
  }

  /** Marks a player ready; when the whole room is ready, dawn ends next tick. */
  function handleReady(socket: Socket, message: ReadyMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before readying up.');
      return;
    }
    if (message.playerId !== playerId) {
      ctx.sendError(socket, 'invalid_message', 'That ready flag belongs to another player.');
      return;
    }

    const room = ctx.registry.getRoom(roomCode);
    const world = room === undefined ? undefined : ctx.worlds.get(roomCode);
    if (room === undefined || world === undefined) {
      return;
    }

    setPlayerReady(world, playerId, message.ready);
    if (message.ready && allPlayersReady(world, activePlayers(ctx, room))) {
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
    const room = ctx.registry.getRoom(roomCode);
    const world = room === undefined ? undefined : ctx.worlds.get(room.code);
    const requester = room?.players.get(playerId);
    if (room === undefined || world === undefined || requester === undefined) {
      return;
    }
    if (message.targetId === playerId) {
      return;
    }

    const positions = new Map<string, { x: number; y: number }>();
    for (const player of activePlayers(ctx, room)) {
      positions.set(player.id, { x: player.x, y: player.y });
    }

    const outcome = revivePlayer(world, playerId, message.targetId, positions);
    if (!outcome.ok) {
      return;
    }

    const sockets = ctx.socketsByRoom.get(room.code);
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
        ctx.send(target, revived);
        break;
      }
    }

    const burst: ReviveBurstMessage = {
      type: 'reviveBurst',
      byId: playerId,
      targetId: message.targetId,
      shield: clampShield(outcome.reviverShield),
    };
    ctx.broadcastToRoom({
      roomCode: room.code,
      label: 'a revive burst',
      encode: () => encodeMessage(burst),
    });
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
    const room = ctx.registry.getRoom(roomCode);
    const world = room === undefined ? undefined : ctx.worlds.get(room.code);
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

    ctx.broadcastToRoom({
      roomCode: room.code,
      label: 'a help ping',
      encode: () =>
        encodeMessage({
          type: 'helpPingEvent',
          playerId,
          x: player.x,
          y: player.y,
        }),
    });
  }

  /**
   * Restarts the finished run in place for the whole room. Any attached player
   * may ask, including one who is downed or spectating; there is no host vote.
   */
  /**
   * Solo pause gate (FR-5): set semantics, accepted only with exactly one
   * active player. The sim freezes via the existing `world.paused` step skip
   * while snapshots keep flowing with the paused flag. A co-op pause intent
   * is refused and never freezes the run.
   */
  function handlePause(socket: Socket, message: PauseMessage): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before pausing.');
      return;
    }
    const room = ctx.registry.getRoom(roomCode);
    const world = room === undefined ? undefined : ctx.worlds.get(room.code);
    if (room === undefined || world === undefined || !room.players.has(playerId)) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before pausing.');
      return;
    }
    if (activePlayers(ctx, room).length !== 1) {
      if (message.paused) {
        ctx.sendError(socket, 'invalid_phase', 'Pause is only available in a solo run.');
      }
      return;
    }
    if (world.ended) {
      ctx.sendError(socket, 'invalid_phase', 'The run has already ended.');
      return;
    }
    world.paused = message.paused;
    ctx.broadcastSnapshot(room, Date.now());
  }

  function handleRestart(socket: Socket): void {
    const { playerId, roomCode } = socket.data;
    if (playerId === null || roomCode === null) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before restarting.');
      return;
    }
    const room = ctx.registry.getRoom(roomCode);
    const world = room === undefined ? undefined : ctx.worlds.get(room.code);
    if (room === undefined || world === undefined) {
      ctx.sendError(socket, 'invalid_message', 'Join a room before restarting.');
      return;
    }
    if (!world.ended) {
      if (ctx.restartedRooms.has(room.code) && world.simTimeMs < REVIVE_STALE_REPORT_GRACE_MS) {
        // A second press (or another player's press) inside the grace of a
        // restart that already landed: no-op, and re-broadcast nothing.
        return;
      }
      ctx.restartedRooms.delete(room.code);
      ctx.sendError(socket, 'invalid_phase', 'The run has not ended yet.');
      return;
    }

    restartRun(world, room.players.values(), ctx.store === null ? '' : ctx.mintRunId());
    // Arm the idempotent window: a second press a moment later must not error.
    ctx.restartedRooms.add(room.code);
    ctx.broadcastSnapshot(room, Date.now());

    // Restart re-scopes every seat's token: pre-restart tokens die here (away
    // seats keep their away clock), and each connected socket privately gets
    // its seat's fresh token on the restart notice.
    const tokens = new Map<string, string>();
    for (const seat of room.players.values()) {
      const token = ctx.rotateSeatToken(seat.id);
      if (token !== null) {
        tokens.set(seat.id, token);
      }
    }
    const sockets = ctx.socketsByRoom.get(room.code);
    if (sockets !== undefined) {
      for (const peer of sockets) {
        const peerId = peer.data.playerId;
        const token = peerId === null ? undefined : tokens.get(peerId);
        ctx.send(peer, {
          type: 'runRestarted',
          ...(token === undefined ? {} : { token }),
          ...(world.runId === '' ? {} : { runId: world.runId }),
        });
      }
    }
  }

  /**
   * Explicit leave forfeits the seat at once — token dies, slot frees — unlike
   * a drop, which goes away and may rejoin inside the window. Then close.
   */
  function handleLeave(socket: Socket): void {
    const { playerId, roomCode } = socket.data;
    if (playerId !== null && roomCode !== null) {
      forfeitSeat(ctx, playerId, Date.now());
      const sockets = ctx.socketsByRoom.get(roomCode);
      if (sockets !== undefined) {
        sockets.delete(socket);
        if (sockets.size === 0) {
          ctx.socketsByRoom.delete(roomCode);
        }
      }
      const room = ctx.registry.getRoom(roomCode);
      if (room !== undefined) {
        ctx.broadcastSnapshot(room, Date.now());
      }
    }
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
      case 'pause':
        handlePause(socket, message);
        return;
      case 'restart':
        handleRestart(socket);
        return;
      case 'leave':
        handleLeave(socket);
        return;
      case 'ping':
        ctx.send(socket, { type: 'pong', nonce: message.nonce });
        return;
      case 'pong':
        // The server does not probe clients in M0; an echo is harmless.
        return;
      case 'stoke':
        handleStoke(socket, message);
        return;
      case 'recordsRequest':
        handleRecordsRequest(socket, message);
        return;
      case 'clearStats':
        handleClearStats(socket, message);
        return;
      default:
        ctx.sendError(socket, 'invalid_message', 'The server does not accept that message.');
    }
  }

  /**
   * Handles the dev-only JSON channel. Reachable only when the gate is set at
   * creation; every attempt gets exactly one `devResult` text frame, and no
   * malformed frame may throw out of the socket handler (NFR-2).
   */
  function handleDevText(socket: Socket, raw: string): void {
    const parsed = parseDevFrame(raw);
    if (!parsed.ok) {
      ctx.sendDevResult(socket, {
        ok: false,
        error: parsed.error,
        message: parsed.message,
        ...(parsed.requestId === undefined ? {} : { requestId: parsed.requestId }),
      });
      // A parse failure is still attributed when the sender is known.
      if (socket.data.playerId !== null) {
        ctx.recordDevAttempt(socket.data.roomCode, socket.data.playerId, '', parsed);
      }
      return;
    }

    const { command, requestId } = parsed.request;
    const verb = devVerb(command);
    const { playerId, roomCode } = socket.data;

    if (playerId === null || roomCode === null) {
      ctx.sendDevResult(socket, {
        ok: false,
        error: 'not_joined',
        message: 'Join a room before running dev commands.',
        requestId,
      });
      return;
    }

    const room = ctx.registry.getRoom(roomCode);
    const world = room === undefined ? undefined : ctx.worlds.get(room.code);
    if (room === undefined || world === undefined) {
      const result: DevResult = {
        ok: false,
        error: 'no_room',
        message: 'That room is no longer active.',
      };
      ctx.sendDevResult(socket, { ...result, requestId });
      ctx.recordDevAttempt(roomCode, playerId, verb, result);
      return;
    }

    let result: DevResult;
    try {
      result = executeDevCommand(command, {
        playerId,
        roomCode: room.code,
        room,
        world,
        log: ctx.devLogFor(room.code),
      });
    } catch (error) {
      console.error(`Dev command "${verb}" failed in room ${room.code}:`, error);
      result = {
        ok: false,
        error: 'server_error',
        message: 'The dev command could not be completed.',
      };
    }

    ctx.sendDevResult(socket, { ...result, requestId });
    ctx.recordDevAttempt(room.code, playerId, verb, result);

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
      ctx.sendRoomLoadouts(room, world);
    }

    // A weapon edit also changes a public combat field, so push a fresh snapshot.
    if (result.ok && (verb === 'restart' || verb === 'weapon')) {
      ctx.broadcastSnapshot(room, Date.now());
    }

    // The invulnerability switch is the one dev edit every client should see,
    // so it travels as a JSON event alongside the ordinary result.
    if (result.ok && verb === 'invuln') {
      const data = result.data as
        { readonly playerId?: unknown; readonly on?: unknown } | undefined;
      const targetId = data?.playerId;
      const on = data?.on;
      if (typeof targetId === 'string' && typeof on === 'boolean') {
        ctx.broadcastDevEvent(room, { event: 'invulnerable', playerId: targetId, on });
      }
    }
  }

  function handleFrame(socket: Socket, raw: string | Uint8Array): void {
    if (typeof raw === 'string') {
      if (ctx.devTools) {
        handleDevText(socket, raw);
        return;
      }
      ctx.sendError(socket, 'protocol_error', 'Frames must be binary.');
      return;
    }

    const decoded = decodeMessage(raw);
    if (!decoded.ok) {
      // Surface the codec's own code (`version_mismatch`, `invalid_payload`, …)
      // so peers can tell a stale protocol from a malformed frame.
      ctx.sendError(socket, decoded.error.code, decoded.error.message);
      return;
    }

    try {
      handleClientMessage(socket, decoded.message);
    } catch (error) {
      // A bad frame must never take down the socket or the server.
      console.error('Unhandled error while handling a client message:', error);
      ctx.sendError(socket, 'server_error', 'The server could not handle that message.');
    }
  }

  return { handleFrame, handleClientMessage, handleLeave };
}
