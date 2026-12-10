/**
 * In-memory room state for the Emberfall server.
 *
 * Rooms are the only durable thing the server owns in M0: a code, the players in
 * it, and the position each client last reported. Nothing here touches the
 * network, so it can be tested without sockets.
 *
 * Time is always passed in as `nowMs`; this module never reads the clock, which
 * keeps the sweep deterministic under test.
 */
import {
  DEFAULT_ARENA_ID,
  DEFAULT_DIFFICULTY_PRESET,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_PLAYERS,
  ROOM_CODE_LENGTH,
  isArenaId,
  isDifficultyPreset,
  type ArenaId,
  type DifficultyPreset,
} from '@emberfall/shared';

/** Contract values re-exported for existing importers; declared in `@emberfall/shared`. */
export { MAX_DISPLAY_NAME_LENGTH, ROOM_CODE_LENGTH };

/** Room codes avoid I, O, 0, and 1 so they cannot be misread aloud. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** An empty room is reaped after ten minutes; the server sweeps once a minute. */
export const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

/** Bounded retry so a nearly full code space fails loudly instead of spinning. */
const ROOM_CODE_ATTEMPTS = 100;

/** One player as the server tracks them. Position is client-owned (GDD §16). */
export interface RoomPlayer {
  readonly id: string;
  readonly displayName: string;
  x: number;
  y: number;
  aim: number;
  /**
   * Per-room join sequence (creator is 1); the deterministic promotion order.
   * Optional only so hand-built test fixtures stay valid — the registry always
   * assigns one.
   */
  readonly joinSeq?: number;
  /**
   * Run-history identity (the D103 token from the client's join), set once
   * when the seat is created from the join intake. Absent means the seat is
   * not recorded in run history. Mutable so intake can assign it after
   * `createPlayer`; a rejoin never overwrites it.
   */
  identityToken?: string;
}

export interface Room {
  readonly code: string;
  /** Difficulty preset locked at creation; inherited by joiners and restarts. */
  readonly preset: DifficultyPreset;
  /**
   * Arena locked at creation; inherited by joiners and restarts. Optional only
   * for hand-built test fixtures — the registry always assigns one.
   */
  readonly arenaId?: ArenaId;
  /** Insertion order is join order, which is the roster order clients see. */
  readonly players: Map<string, RoomPlayer>;
  /** Wall-clock ms when the last player left, or null while someone is present. */
  emptySinceMs: number | null;
  /**
   * The current host's player id, or null while the room is hostless (empty).
   * The creator starts as host; on leave/expiry the earliest-joined remaining
   * seat-holder succeeds. Optional only for hand-built test fixtures — the
   * registry always maintains it.
   */
  hostId?: string | null;
  /** Next join sequence to hand out; see {@link RoomPlayer.joinSeq}. */
  nextJoinSeq?: number;
}

export type JoinRoomResult =
  | { readonly ok: true; readonly room: Room; readonly player: RoomPlayer }
  | { readonly ok: false; readonly reason: 'room_not_found' | 'room_full' };

export type JoinValidation =
  | { readonly ok: true; readonly roomCode: string; readonly displayName: string }
  | { readonly ok: false; readonly message: string };

/**
 * Normalizes a requested room code. An empty string means "create a room", so it
 * stays empty; anything else is trimmed and uppercased for lookup.
 */
export function normalizeRoomCode(roomCode: string): string {
  return roomCode.trim().toUpperCase();
}

/** Validates a join request before it reaches the registry. */
export function validateJoin(roomCode: string, displayName: string): JoinValidation {
  const name = displayName.trim();
  if (name.length === 0) {
    return { ok: false, message: 'A display name is required.' };
  }
  if (name.length > MAX_DISPLAY_NAME_LENGTH) {
    return { ok: false, message: 'Display names are at most 16 characters.' };
  }

  const code = normalizeRoomCode(roomCode);
  if (code.length !== 0 && code.length !== ROOM_CODE_LENGTH) {
    return { ok: false, message: 'Room codes are 4 characters, or empty to create.' };
  }

  return { ok: true, roomCode: code, displayName: name };
}

/** Builds an unbiased code: 256 is a multiple of the 32-symbol alphabet. */
function randomRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  let code = '';
  for (const byte of bytes) {
    code += ROOM_CODE_ALPHABET.charAt(byte % ROOM_CODE_ALPHABET.length);
  }
  return code;
}

function createPlayer(id: string, displayName: string, joinSeq: number): RoomPlayer {
  return { id, displayName, x: 0, y: 0, aim: 0, joinSeq };
}

/**
 * The earliest-joined remaining seat-holder, by join sequence (insertion
 * order breaks ties for players without one). Away seats still in the room
 * count: they hold their slot until their window expires and they forfeit.
 */
function earliestJoined(room: Room): RoomPlayer | undefined {
  let best: RoomPlayer | undefined;
  for (const player of room.players.values()) {
    if (best === undefined) {
      best = player;
      continue;
    }
    const candidateSeq = player.joinSeq ?? Number.POSITIVE_INFINITY;
    const bestSeq = best.joinSeq ?? Number.POSITIVE_INFINITY;
    if (candidateSeq < bestSeq) {
      best = player;
    }
  }
  return best;
}

/**
 * Owns every live room. Rooms stay joinable for {@link EMPTY_ROOM_TTL_MS} after
 * the last player leaves so a dropped player can rejoin the same code.
 */
export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();

  get roomCount(): number {
    return this.rooms.size;
  }

  get playerCount(): number {
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.players.size;
    }
    return total;
  }

  /** Every room, for the tick loop. */
  all(): Iterable<Room> {
    return this.rooms.values();
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(normalizeRoomCode(code));
  }

  /** Creates a room with a fresh code and puts the caller in it. */
  createRoom(
    displayName: string,
    playerId: string,
    preset: DifficultyPreset = DEFAULT_DIFFICULTY_PRESET,
    arenaId: ArenaId = DEFAULT_ARENA_ID,
  ): { readonly room: Room; readonly player: RoomPlayer } {
    if (!isDifficultyPreset(preset)) {
      throw new Error(
        `Unknown difficulty preset ${String(preset)}; expected ember, blaze, or inferno`,
      );
    }
    if (!isArenaId(arenaId)) {
      throw new Error(`Unknown arena ${String(arenaId)}; expected campsite, chapel, or pond`);
    }
    for (let attempt = 0; attempt < ROOM_CODE_ATTEMPTS; attempt += 1) {
      const code = randomRoomCode();
      if (this.rooms.has(code)) {
        continue;
      }

      const player = createPlayer(playerId, displayName, 1);
      const room: Room = {
        code,
        preset,
        arenaId,
        players: new Map([[playerId, player]]),
        emptySinceMs: null,
        hostId: playerId,
        nextJoinSeq: 2,
      };
      this.rooms.set(code, room);
      return { room, player };
    }

    throw new Error(`Could not allocate a room code in ${ROOM_CODE_ATTEMPTS} attempts`);
  }

  joinRoom(code: string, playerId: string, displayName: string): JoinRoomResult {
    const room = this.rooms.get(normalizeRoomCode(code));
    if (room === undefined) {
      return { ok: false, reason: 'room_not_found' };
    }
    if (room.players.size >= MAX_PLAYERS) {
      return { ok: false, reason: 'room_full' };
    }

    const joinSeq = room.nextJoinSeq ?? room.players.size + 1;
    room.nextJoinSeq = joinSeq + 1;
    const player = createPlayer(playerId, displayName, joinSeq);
    room.players.set(playerId, player);
    room.emptySinceMs = null;
    // Joining a hostless room (emptied earlier, or a hand-built fixture)
    // makes the joiner the host; a live host — even an away one — is kept.
    if (room.hostId == null || !room.players.has(room.hostId)) {
      room.hostId = playerId;
    }
    return { ok: true, room, player };
  }

  /** Removes a player. The room itself stays until the sweep reaps it. */
  leaveRoom(code: string, playerId: string, nowMs: number): Room | undefined {
    const room = this.rooms.get(normalizeRoomCode(code));
    if (room === undefined) {
      return undefined;
    }

    room.players.delete(playerId);
    if (room.players.size === 0) {
      room.emptySinceMs = nowMs;
      room.hostId = null;
    } else if (
      room.hostId === playerId ||
      (room.hostId != null && !room.players.has(room.hostId))
    ) {
      // The host left (explicit leave or window expiry — both funnel here):
      // the earliest-joined remaining seat-holder succeeds. A rejoin later
      // never reclaims, because hostId only moves forward to a seat-holder.
      room.hostId = earliestJoined(room)?.id ?? null;
    }
    return room;
  }

  /** Drops rooms that have been empty for the TTL; returns the removed codes. */
  sweep(nowMs: number): string[] {
    const removed: string[] = [];
    for (const [code, room] of this.rooms) {
      if (room.emptySinceMs === null) {
        continue;
      }
      if (nowMs - room.emptySinceMs < EMPTY_ROOM_TTL_MS) {
        continue;
      }
      this.rooms.delete(code);
      removed.push(code);
    }
    return removed;
  }
}
