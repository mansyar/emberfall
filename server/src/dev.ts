/**
 * Dev-only command channel (`DEV_TOOLS=1`).
 *
 * The module is server-only but socket-free: `parseDevFrame` and
 * `executeDevCommand` can be tested with a plain `Room` and `WorldState`, and
 * `server.ts` only owns the transport and attribution. Commands are an explicit
 * allowlist switch: there is no `eval`, dynamic import, shell, or filesystem
 * path, and an unknown verb is a structured error (NFR-2, FR-13).
 *
 * The binary protocol is untouched. Dev requests and results are JSON text
 * frames on the existing `/ws`, so `PROTOCOL_VERSION` stays the same.
 */
import { CARDS } from '@emberfall/content';
import { NIGHT_PHASE } from '@emberfall/shared';

import type { Room } from './rooms.ts';
import {
  autoPickPending,
  endNight,
  jumpToNight,
  startNextNight,
  type EnemyState,
  type WorldState,
} from './sim/world.ts';

/** Longest dev frame accepted, in UTF-8 bytes. */
export const DEV_FRAME_MAX_BYTES = 4096;

/** How many commands the server keeps for `log`. */
export const DEV_LOG_CAP = 50;

/** Longest command line accepted, in characters. */
export const DEV_COMMAND_MAX = 512;

/** The longest request id that may be echoed back. */
const DEV_REQUEST_ID_MAX = 64;

/** One parsed, validated request. */
export interface DevRequest {
  readonly command: string;
  readonly requestId?: string;
}

/** The outcome of parsing one text frame. */
export type DevParse =
  | { readonly ok: true; readonly request: DevRequest }
  | {
      readonly ok: false;
      readonly error: string;
      readonly message: string;
      readonly requestId?: string;
    };

/** One attributed command attempt, accepted or rejected. */
export interface DevLogEntry {
  at: string;
  playerId: string;
  verb: string;
  ok: boolean;
  error?: string;
}

/**
 * A bounded, ordered command history. The oldest entry is dropped once the cap
 * is reached, so memory cannot grow with a runaway client (NFR-5).
 */
export class DevLog {
  private readonly history: DevLogEntry[] = [];

  record(entry: DevLogEntry): void {
    // Copy, so a caller that reuses its entry object cannot rewrite history.
    this.history.push({ ...entry });
    while (this.history.length > DEV_LOG_CAP) {
      this.history.shift();
    }
  }

  /** Oldest first, so `log` reads like a transcript. */
  entries(): readonly DevLogEntry[] {
    return this.history.slice();
  }
}

/** Everything a command may read, passed in so the dispatcher stays testable. */
export interface DevContext {
  readonly playerId: string;
  readonly roomCode: string;
  readonly room: Room;
  readonly world: WorldState;
  readonly log: DevLog;
}

/** The outcome of one command; failures never throw. */
export interface DevResult {
  ok: boolean;
  output?: string;
  data?: unknown;
  error?: string;
  message?: string;
}

/** One entry in the stable `help` verb table that Phase 4 autocompletes from. */
interface DevCommandInfo {
  readonly verb: string;
  readonly usage: string;
  readonly summary: string;
}

const DEV_COMMANDS: readonly DevCommandInfo[] = [
  { verb: 'help', usage: 'help', summary: 'List the dev commands implemented so far.' },
  { verb: 'state', usage: 'state', summary: 'Show the clock, fire, players, and entities.' },
  { verb: 'players', usage: 'players', summary: 'List players with combat state and loadout.' },
  { verb: 'enemies', usage: 'enemies', summary: 'List every live enemy.' },
  { verb: 'cards', usage: 'cards', summary: 'List every dawn card.' },
  { verb: 'loadout', usage: 'loadout', summary: 'Show each loadout, tag, and picks.' },
  { verb: 'log', usage: 'log', summary: 'Show the last 50 dev commands.' },
  { verb: 'night', usage: 'night <1-10>', summary: 'Jump straight to a night.' },
  { verb: 'skip', usage: 'skip', summary: 'End the night, or leave dawn for the next one.' },
  { verb: 'phase', usage: 'phase <night|dawn>', summary: 'Force the run into night or dawn.' },
  { verb: 'clock', usage: 'clock <seconds>', summary: 'Set the running phase timer.' },
  { verb: 'pause', usage: 'pause <on|off>', summary: 'Freeze or resume the simulation.' },
  { verb: 'timescale', usage: 'timescale <0.25-4>', summary: 'Scale how fast the sim advances.' },
];

/** One player as `players`, `loadout`, and `state` report them. */
interface PlayerSummary {
  id: string;
  name: string;
  x: number;
  y: number;
  aim: number;
  hp: number;
  downed: boolean;
  kills: number;
  embers: number;
  loadout: Record<string, number>;
  tag: number;
  picksRemaining: number;
  ready: boolean;
}

/** One enemy as `enemies` and `state` report it. */
interface EnemySummary {
  id: number;
  kind: number;
  behavior: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
}

const textEncoder = new TextEncoder();

function failure(error: string, message: string, requestId?: string): DevParse {
  return { ok: false, error, message, ...(requestId === undefined ? {} : { requestId }) };
}

/**
 * Parses one JSON text frame. The byte cap is checked first so an oversized
 * frame cannot spend time in `JSON.parse`; request ids that arrived intact are
 * echoed on every failure so a caller can match its own error.
 */
export function parseDevFrame(raw: string): DevParse {
  if (textEncoder.encode(raw).byteLength > DEV_FRAME_MAX_BYTES) {
    return failure('too_large', `Dev frames are at most ${DEV_FRAME_MAX_BYTES} bytes.`);
  }

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return failure('invalid_json', 'Dev frames must be valid JSON.');
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return failure('invalid_request', 'A dev frame must be a JSON object.');
  }

  const frame = value as Record<string, unknown>;

  let requestId: string | undefined;
  if (frame.requestId !== undefined) {
    if (typeof frame.requestId !== 'string' || frame.requestId.length > DEV_REQUEST_ID_MAX) {
      return failure(
        'invalid_request',
        `requestId must be a string of at most ${DEV_REQUEST_ID_MAX} characters.`,
      );
    }
    requestId = frame.requestId;
  }

  if (frame.type !== undefined && frame.type !== 'dev') {
    return failure('invalid_request', 'Only "dev" frames are accepted.', requestId);
  }

  if (typeof frame.command !== 'string') {
    return failure('invalid_request', 'A dev frame needs a string command.', requestId);
  }

  const command = frame.command.trim();
  if (command.length === 0) {
    return failure('invalid_request', 'A dev command is required.', requestId);
  }
  if (command.length > DEV_COMMAND_MAX) {
    return failure(
      'command_too_long',
      `Dev commands are at most ${DEV_COMMAND_MAX} characters.`,
      requestId,
    );
  }

  return {
    ok: true,
    request: requestId === undefined ? { command } : { command, requestId },
  };
}

/** The first whitespace-delimited token, or the empty string. */
export function devVerb(command: string): string {
  const tokens = command.trim().split(/\s+/);
  return tokens[0] ?? '';
}

function playerSummaries(context: DevContext): PlayerSummary[] {
  const players: PlayerSummary[] = [];
  for (const player of context.room.players.values()) {
    const combat = context.world.players.get(player.id);
    players.push({
      id: player.id,
      name: player.displayName,
      x: player.x,
      y: player.y,
      aim: player.aim,
      hp: combat?.hp ?? 0,
      downed: combat?.downed ?? false,
      kills: combat?.kills ?? 0,
      embers: combat?.embers ?? 0,
      loadout: { ...combat?.loadout },
      tag: combat?.tag ?? 0,
      picksRemaining: combat?.picksRemaining ?? 0,
      ready: combat?.ready ?? false,
    });
  }
  return players;
}

function enemySummary(enemy: EnemyState): EnemySummary {
  return {
    id: enemy.id,
    kind: enemy.kind,
    behavior: enemy.behavior,
    x: enemy.x,
    y: enemy.y,
    hp: enemy.hp,
    maxHp: enemy.maxHp,
  };
}

/** The phase timer that is running, rounded up like a snapshot. */
function remainingMs(world: WorldState): number {
  if (world.phase === NIGHT_PHASE.night) {
    return Math.max(0, Math.ceil(world.nightRemainingMs));
  }
  if (world.phase === NIGHT_PHASE.dawn) {
    return Math.max(0, Math.ceil(world.dawnRemainingMs));
  }
  return 0;
}

/** The clock facts every progression command reports back. */
interface ClockData {
  night: number;
  phase: number;
  remainingMs: number;
  ended: boolean;
}

function clockData(world: WorldState): ClockData {
  return {
    night: world.night,
    phase: world.phase,
    remainingMs: remainingMs(world),
    ended: world.ended,
  };
}

const PHASE_LABELS: Readonly<Record<number, string>> = {
  [NIGHT_PHASE.night]: 'night',
  [NIGHT_PHASE.dawn]: 'dawn',
  [NIGHT_PHASE.victory]: 'victory',
  [NIGHT_PHASE.defeat]: 'defeat',
};

/** A readable one-line description of where a transition left the run. */
function skipOutput(world: WorldState): string {
  const label = PHASE_LABELS[world.phase] ?? `phase ${world.phase}`;
  if (world.ended) {
    return `Night ${world.night} ended (${label}).`;
  }
  return `Night ${world.night}, ${label}.`;
}

/** A wrong arity or unparseable token, with no state touched. */
function invalidArgs(message: string): DevResult {
  return { ok: false, error: 'invalid_args', message };
}

/** A command that is not legal in the room's current phase. */
function invalidPhase(message: string): DevResult {
  return { ok: false, error: 'invalid_phase', message };
}

const INTEGER_TOKEN = /^\d+$/;
const NUMBER_TOKEN = /^-?\d+(?:\.\d+)?$/;

/** Parses one unsigned integer token, or null when it is not a plain integer. */
function parseIntegerToken(token: string | undefined): number | null {
  if (token === undefined || !INTEGER_TOKEN.test(token)) {
    return null;
  }
  const value = Number(token);
  return Number.isSafeInteger(value) ? value : null;
}

/** Parses one decimal token, or null when it is not a plain number. */
function parseNumberToken(token: string | undefined): number | null {
  if (token === undefined || !NUMBER_TOKEN.test(token)) {
    return null;
  }
  const value = Number(token);
  return Number.isFinite(value) ? value : null;
}

/** The tokens of a command, verb first. */
function commandTokens(command: string): string[] {
  return command.trim().split(/\s+/);
}

function stateData(context: DevContext): unknown {
  const { world } = context;
  return {
    roomCode: context.roomCode,
    night: world.night,
    phase: world.phase,
    remainingMs: remainingMs(world),
    fireHp: world.fireHp,
    fireMaxHp: world.fireMaxHp,
    lightRadius: world.lightRadius,
    ended: world.ended,
    started: world.started,
    paused: world.paused,
    timeScale: world.timeScale,
    carriedPoints: world.carriedPoints,
    spawnQueue: [...world.spawnQueue],
    players: playerSummaries(context),
    enemies: world.enemies.map(enemySummary),
    projectiles: world.projectiles.map((projectile) => ({
      id: projectile.id,
      kind: projectile.kind,
      x: projectile.x,
      y: projectile.y,
      radius: projectile.radius,
    })),
    droppedEmbers: world.droppedEmbers.map((ember) => ({
      id: ember.id,
      x: ember.x,
      y: ember.y,
    })),
  };
}

function helpResult(): DevResult {
  const output = DEV_COMMANDS.map(
    (command) => `${command.usage.padEnd(10)} ${command.summary}`,
  ).join('\n');
  return {
    ok: true,
    output,
    data: {
      commands: DEV_COMMANDS.map((command) => ({
        verb: command.verb,
        usage: command.usage,
        summary: command.summary,
      })),
    },
  };
}

/**
 * Runs one allowlisted command against live server state. Every implemented
 * verb returns `data`; an unknown verb returns `unknown_command` and never
 * mutates the world.
 */
export function executeDevCommand(command: string, context: DevContext): DevResult {
  const tokens = commandTokens(command);
  const verb = tokens[0] ?? '';

  switch (verb) {
    case 'help':
      return helpResult();

    case 'state':
      return { ok: true, output: 'Room state.', data: stateData(context) };

    case 'players': {
      const players = playerSummaries(context);
      return { ok: true, output: `${players.length} player(s).`, data: { players } };
    }

    case 'enemies': {
      const enemies = context.world.enemies.map(enemySummary);
      return { ok: true, output: `${enemies.length} enemy/enemies.`, data: { enemies } };
    }

    case 'cards':
      return {
        ok: true,
        output: `${CARDS.length} card(s).`,
        data: {
          cards: CARDS.map((card) => ({
            id: card.id,
            name: card.name,
            tag: card.tag,
            maxStacks: card.maxStacks,
            description: card.description,
          })),
        },
      };

    case 'loadout': {
      const players = playerSummaries(context).map((player) => ({
        id: player.id,
        loadout: player.loadout,
        tag: player.tag,
        picksRemaining: player.picksRemaining,
        ready: player.ready,
      }));
      return { ok: true, output: `${players.length} loadout(s).`, data: { players } };
    }

    case 'log':
      return {
        ok: true,
        output: `${context.log.entries().length} log entr(y/ies).`,
        data: { entries: context.log.entries() },
      };

    case 'night': {
      if (tokens.length !== 2) {
        return invalidArgs('Usage: night <1-10>.');
      }
      const { world } = context;
      const night = parseIntegerToken(tokens[1]);
      if (night === null || night < 1 || night > world.nights.length) {
        return invalidArgs(`night must be an integer from 1 to ${world.nights.length}.`);
      }
      if (!jumpToNight(world, night)) {
        return invalidPhase('The run has ended; start a new one first.');
      }
      return { ok: true, output: `Night ${night}.`, data: clockData(world) };
    }

    case 'skip': {
      if (tokens.length !== 1) {
        return invalidArgs('Usage: skip.');
      }
      const { world } = context;
      if (world.ended) {
        return invalidPhase('The run has ended.');
      }
      if (world.phase === NIGHT_PHASE.night) {
        endNight(world);
      } else if (world.phase === NIGHT_PHASE.dawn) {
        autoPickPending(world, context.room.players.values());
        startNextNight(world);
      } else {
        return invalidPhase('The run is not in a skippable phase.');
      }
      return { ok: true, output: skipOutput(world), data: clockData(world) };
    }

    case 'phase': {
      if (tokens.length !== 2) {
        return invalidArgs('Usage: phase <night|dawn>.');
      }
      const target = tokens[1];
      if (target !== 'night' && target !== 'dawn') {
        return invalidArgs('phase must be "night" or "dawn".');
      }

      const { world } = context;
      if (world.ended) {
        return invalidPhase('The run has ended.');
      }

      if (target === 'dawn') {
        if (world.phase === NIGHT_PHASE.night) {
          endNight(world);
        } else if (world.phase !== NIGHT_PHASE.dawn) {
          return invalidPhase('The run is not in a phase that can become dawn.');
        }
      } else if (world.phase === NIGHT_PHASE.dawn) {
        autoPickPending(world, context.room.players.values());
        startNextNight(world);
      } else if (world.phase !== NIGHT_PHASE.night) {
        return invalidPhase('The run is not in a phase that can become night.');
      }

      return { ok: true, output: skipOutput(world), data: clockData(world) };
    }

    case 'clock': {
      if (tokens.length !== 2) {
        return invalidArgs('Usage: clock <seconds>.');
      }
      const seconds = parseNumberToken(tokens[1]);
      if (seconds === null || seconds < 0 || seconds > 3600) {
        return invalidArgs('clock must be a number of seconds from 0 to 3600.');
      }

      const { world } = context;
      if (world.ended) {
        return invalidPhase('The run has ended.');
      }
      if (world.phase === NIGHT_PHASE.night) {
        world.nightRemainingMs = seconds * 1000;
      } else if (world.phase === NIGHT_PHASE.dawn) {
        world.dawnRemainingMs = seconds * 1000;
      } else {
        return invalidPhase('No clock is running in this phase.');
      }

      return {
        ok: true,
        output: `Clock set to ${Math.round(seconds * 1000)} ms.`,
        data: clockData(world),
      };
    }

    case 'pause': {
      if (tokens.length !== 2) {
        return invalidArgs('Usage: pause <on|off>.');
      }
      const mode = tokens[1];
      if (mode !== 'on' && mode !== 'off') {
        return invalidArgs('pause must be "on" or "off".');
      }

      context.world.paused = mode === 'on';
      return {
        ok: true,
        output: context.world.paused ? 'Paused.' : 'Running.',
        data: { paused: context.world.paused },
      };
    }

    case 'timescale': {
      if (tokens.length !== 2) {
        return invalidArgs('Usage: timescale <0.25-4>.');
      }
      const scale = parseNumberToken(tokens[1]);
      if (scale === null || scale < 0.25 || scale > 4) {
        return invalidArgs('timescale must be a number from 0.25 to 4.');
      }

      context.world.timeScale = scale;
      return {
        ok: true,
        output: `Time scale ${scale}.`,
        data: { timeScale: scale },
      };
    }

    default:
      return {
        ok: false,
        error: 'unknown_command',
        message: `Unknown dev command "${verb}". Run "help" for the list.`,
      };
  }
}
