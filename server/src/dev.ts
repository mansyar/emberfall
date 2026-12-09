/**
 * Dev-only command channel (`DEV_TOOLS=1`).
 *
 * The module is server-only but socket-free: `parseDevFrame` and
 * `executeDevCommand` can be tested with a plain `Room` and `WorldState`, and
 * `server.ts` only owns the transport, attribution, and broadcasts. Commands are
 * an explicit allowlist command table: there is no `eval`, dynamic import, shell, or
 * filesystem path, and an unknown verb is a structured error (NFR-2, FR-13).
 *
 * The binary protocol is untouched. Dev requests and results are JSON text
 * frames on the existing `/ws`, so `PROTOCOL_VERSION` stays the same.
 */
import {
  CARDS,
  DEFAULT_WEAPON_ID,
  EMBER,
  ENEMIES,
  WARDEN,
  WEAPONS,
  arenaById,
  enemyByKind,
  weaponById,
  type Arena,
  type Enemy,
} from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  DEV_COMMAND_MAX,
  type BossAttackKind,
  MAX_BOSS_HP,
  MAX_ENEMIES,
  MAX_HP,
  NIGHT_PHASE,
  circleIntersectsRect,
  clampCircleToArena,
  createRng,
  seedFromString,
} from '@emberfall/shared';

import type { Room, RoomPlayer } from './rooms.ts';
import { statsFor } from './sim/loadout.ts';
import {
  applyPickedCard,
  autoPickPending,
  clearEnemies,
  endNight,
  ensurePlayer,
  jumpToNight,
  killEnemy,
  restartRun,
  spawnBoss,
  spawnEnemy,
  spawnEnemyAt,
  startBossAttack,
  startNextNight,
  PLAYER_RADIUS_PX,
  type BossEntity,
  type EnemyState,
  type PlayerCombatState,
  type WorldState,
} from './sim/world.ts';

/** Longest dev frame accepted, in UTF-8 bytes. */
export const DEV_FRAME_MAX_BYTES = 4096;

/** How many commands the server keeps for `log`. */
export const DEV_LOG_CAP = 50;

/** Longest command line accepted, in characters. */
export { DEV_COMMAND_MAX };

/** The night the Warden guards; `boss warden` jumps straight here. */
const WARDEN_NIGHT = 5;

/** The longest request id that may be echoed back. */
const DEV_REQUEST_ID_MAX = 64;

/** Highest enemy count `spawn` accepts in one command. */
const SPAWN_COUNT_MAX = 40;

/** The boss arguments accepted by `boss`; `gaunt` stays unsupported. */
const BOSS_ARGUMENTS = ['warden', 'hp', 'phase', 'attack', 'weakpoint'] as const;

/** The four Warden attacks a dev command may force. */
const BOSS_ATTACKS = ['bash', 'wall', 'slam', 'summon'] as const;

/** Exact usage echoed for malformed boss commands. */
const BOSS_USAGE =
  'Usage: boss <warden|hp <n>|phase <1|2>|attack <bash|wall|slam|summon>|weakpoint <on|off>>.';

/** The wire attack kind each allowlisted boss attack token drives. */
const BOSS_ATTACK_KIND_BY_TOKEN: Readonly<Record<(typeof BOSS_ATTACKS)[number], BossAttackKind>> = {
  bash: BOSS_ATTACK_KIND.bash,
  wall: BOSS_ATTACK_KIND.wall,
  slam: BOSS_ATTACK_KIND.slam,
  summon: BOSS_ATTACK_KIND.summon,
};

/** Longest seed code a dev command may set. */
const SEED_CODE_MAX = 64;

/** The largest valid card tag. */
const CARD_TAG_MAX = 4;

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

/** The arena dev commands act in; an unpicked room falls back to the campsite. */
function arenaOfWorld(world: WorldState): Arena {
  return arenaById(world.arenaId);
}

/** The outcome of one command; failures never throw. */
export interface DevResult {
  ok: boolean;
  output?: string;
  data?: unknown;
  error?: string;
  message?: string;
}

/** Handler for one dev verb; `tokens` is the full command split, verb first. */
type DevCommandHandler = (context: DevContext, tokens: readonly string[]) => DevResult;

/** One entry in the stable `help` verb table that Phase 4 autocompletes from. */
interface DevCommand {
  readonly usage: string;
  readonly summary: string;
  readonly run: DevCommandHandler;
}

/** Every dev verb, keyed by verb in the order `help` lists them. */
const DEV_COMMANDS: Readonly<Record<string, DevCommand>> = {
  help: {
    usage: 'help',
    summary: 'List the dev commands implemented so far.',
    run: helpResult,
  },
  state: {
    usage: 'state',
    summary: 'Show the clock, fire, players, and entities.',
    run: stateCommand,
  },
  players: {
    usage: 'players',
    summary: 'List players with combat state and loadout.',
    run: playersCommand,
  },
  enemies: {
    usage: 'enemies',
    summary: 'List every live enemy.',
    run: enemiesCommand,
  },
  cards: {
    usage: 'cards',
    summary: 'List every dawn card.',
    run: cardsCommand,
  },
  loadout: {
    usage: 'loadout',
    summary: 'Show each loadout, tag, and picks.',
    run: loadoutCommand,
  },
  log: {
    usage: 'log',
    summary: 'Show the last 50 dev commands.',
    run: logCommand,
  },
  night: {
    usage: 'night <1-10>',
    summary: 'Jump straight to a night.',
    run: nightCommand,
  },
  skip: {
    usage: 'skip',
    summary: 'End the night, or leave dawn for the next one.',
    run: skipCommand,
  },
  phase: {
    usage: 'phase <night|dawn>',
    summary: 'Force the run into night or dawn.',
    run: phaseCommand,
  },
  clock: {
    usage: 'clock <seconds>',
    summary: 'Set the running phase timer.',
    run: clockCommand,
  },
  pause: {
    usage: 'pause <on|off>',
    summary: 'Freeze or resume the simulation.',
    run: pauseCommand,
  },
  timescale: {
    usage: 'timescale <0.25-4>',
    summary: 'Scale how fast the sim advances.',
    run: timescaleCommand,
  },
  spawn: {
    usage: 'spawn <kind> <count>',
    summary: 'Spawn 1-40 enemies at legal edge points.',
    run: spawnCommand,
  },
  spawnAt: {
    usage: 'spawnAt <kind> <x> <y>',
    summary: 'Spawn one enemy at an exact clear point.',
    run: spawnAtCommand,
  },
  clear: {
    usage: 'clear',
    summary: 'Remove every enemy, queued spawn, and enemy glob.',
    run: clearCommand,
  },
  boss: {
    usage: 'boss <warden|hp|phase|attack|weakpoint>',
    summary: 'Drive the night-five Warden (not the Gaunt).',
    run: bossCommand,
  },
  set: {
    usage: 'set <player|enemy|fire> <id|-> <field> <value>',
    summary: 'Edit one live field.',
    run: setField,
  },
  heal: {
    usage: 'heal [target]',
    summary: 'Restore a player to full loadout HP.',
    run: healCommand,
  },
  down: {
    usage: 'down [target]',
    summary: 'Down a player.',
    run: downCommand,
  },
  revive: {
    usage: 'revive [target]',
    summary: 'Revive a player at half HP.',
    run: reviveCommand,
  },
  bleedout: {
    usage: 'bleedout <0-20> [target]',
    summary: "Set a player's remaining bleedout seconds.",
    run: bleedoutCommand,
  },
  hp: {
    usage: 'hp <0-200> [target]',
    summary: 'Set a player HP; 0 downs them.',
    run: hpCommand,
  },
  teleport: {
    usage: 'teleport <x> <y> [target]',
    summary: 'Move an avatar inside the arena.',
    run: teleportCommand,
  },
  invuln: {
    usage: 'invuln <on|off> [target]',
    summary: 'Ignore reported HP and downed changes.',
    run: invulnCommand,
  },
  card: {
    usage: 'card <id> [target]',
    summary: 'Grant one stack of a known card.',
    run: cardCommand,
  },
  weapon: {
    usage: 'weapon <id>',
    summary: 'Equip a known weapon immediately for the calling player.',
    run: weaponCommand,
  },
  clearCards: {
    usage: 'clearCards [target]',
    summary: 'Clear a loadout, tag, offer, and picks.',
    run: clearCardsCommand,
  },
  embers: {
    usage: 'embers <n> [target]',
    summary: 'Set carried embers within the cap.',
    run: embersCommand,
  },
  collision: {
    usage: 'collision <on|off>',
    summary: 'Gate obstacle resolution for movement.',
    run: collisionCommand,
  },
  seed: {
    usage: 'seed <code>',
    summary: 'Reseed future random draws.',
    run: seedCommand,
  },
  restart: {
    usage: 'restart [seed]',
    summary: 'Reset the run in place at night one.',
    run: restartCommand,
  },
  charge: {
    usage: 'charge <0-100>',
    summary: 'Set the dawn flare charge.',
    run: chargeCommand,
  },
};

/** One player as `players`, `loadout`, and `state` report them. */
interface PlayerSummary {
  id: string;
  name: string;
  x: number;
  y: number;
  aim: number;
  hp: number;
  downed: boolean;
  invulnerable: boolean;
  kills: number;
  embers: number;
  loadout: Record<string, number>;
  weaponId: string;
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

/** The clock facts every progression command reports back. */
interface ClockData {
  night: number;
  phase: number;
  remainingMs: number;
  ended: boolean;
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
      invulnerable: combat?.invulnerable === true,
      kills: combat?.kills ?? 0,
      embers: combat?.embers ?? 0,
      loadout: { ...combat?.loadout },
      weaponId: combat?.weaponId ?? DEFAULT_WEAPON_ID,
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

/** The player edit facts a verb reports back, so a caller can assert the effect. */
interface PlayerEditData {
  playerId: string;
  name: string;
  hp: number;
  downed: boolean;
  bleedoutMs: number;
  revives: number;
  invulnerable: boolean;
}

function playerEditData(player: RoomPlayer, state: PlayerCombatState): PlayerEditData {
  return {
    playerId: player.id,
    name: player.displayName,
    hp: state.hp,
    downed: state.downed,
    bleedoutMs: state.bleedoutMs,
    revives: state.revives,
    invulnerable: state.invulnerable === true,
  };
}

/**
 * Downs a player for QA. Clearing the post-revive grace is what makes the down
 * stick: an in-flight alive report from before the revive would otherwise be
 * absorbed and silently undo the command.
 */
function forceDown(state: PlayerCombatState, bleedoutMs: number): void {
  state.hp = 0;
  state.downed = true;
  state.bleedoutMs = bleedoutMs;
  state.reviveGraceUntilMs = 0;
}

type TargetResult =
  | { readonly ok: true; readonly player: RoomPlayer }
  | { readonly ok: false; readonly result: DevResult };

/**
 * Resolves a player target: `-` or an omitted token means the caller, then an
 * exact id, then a case-insensitive display name. A name that matches more than
 * one player is refused rather than guessed.
 */
function resolveTarget(context: DevContext, token: string | undefined): TargetResult {
  const wanted = token ?? '-';
  if (wanted === '-') {
    const caller = context.room.players.get(context.playerId);
    return caller === undefined
      ? { ok: false, result: invalidArgs('The calling player is not in the room.') }
      : { ok: true, player: caller };
  }

  const byId = context.room.players.get(wanted);
  if (byId !== undefined) {
    return { ok: true, player: byId };
  }

  const lower = wanted.toLowerCase();
  const matches = [...context.room.players.values()].filter(
    (player) => player.displayName.toLowerCase() === lower,
  );
  const [match] = matches;
  if (matches.length === 1 && match !== undefined) {
    return { ok: true, player: match };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      result: invalidArgs(`"${wanted}" matches more than one player; use an id.`),
    };
  }
  return { ok: false, result: invalidArgs(`No player matches "${wanted}".`) };
}

/** Resolves a kind token as the numeric kind or a case-insensitive content id. */
function enemyForToken(token: string | undefined): Enemy | undefined {
  if (token === undefined) {
    return undefined;
  }
  const numeric = parseIntegerToken(token);
  if (numeric !== null) {
    return enemyByKind(numeric);
  }
  const lower = token.toLowerCase();
  return ENEMIES.find((enemy) => enemy.id.toLowerCase() === lower);
}

/** The live boss as dev-visible timers, matching the snapshot field names. */
function bossData(world: WorldState): Record<string, unknown> | null {
  const boss = world.boss;
  if (boss === null) {
    return null;
  }
  return {
    id: boss.id,
    kind: boss.kind,
    x: boss.x,
    y: boss.y,
    hp: boss.hp,
    maxHp: boss.maxHp,
    phase: boss.phase,
    state: boss.state,
    shieldUp: boss.shieldUp,
    weakPointMs: Math.max(0, boss.weakPointUntilMs - world.simTimeMs),
    enrageMs: boss.enraged ? 0 : Math.max(0, boss.enragedAtMs - world.simTimeMs),
    warningMs: Math.max(0, boss.warningUntilMs - world.simTimeMs),
    attackKind: boss.attackKind,
    attackId: boss.attackId,
    attackStartedAtMs: boss.attackStartedAtMs,
    attackImpactMs: boss.attackImpactMs,
    simTimeMs: world.simTimeMs,
    facingRad: boss.facingRad,
  };
}

/** Dev-only phase-two transition; mirrors the sim's stagger/weak-point seam. */
function forcePhaseTwo(world: WorldState, boss: BossEntity, simNowMs: number): void {
  boss.phase = BOSS_PHASE.two;
  boss.state = BOSS_STATE.staggered;
  boss.shieldUp = false;
  boss.staggerUntilMs = simNowMs + WARDEN.staggerMs;
  boss.weakPointUntilMs = simNowMs + WARDEN.weakPointMs;
  const summon = WARDEN.attacks.find((attack) => attack.id === 'summon');
  if (summon?.phase2CooldownMs !== undefined) {
    const nextSummonAtMs = simNowMs + summon.phase2CooldownMs;
    boss.nextSummonAtMs = nextSummonAtMs;
    boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.summon] = nextSummonAtMs;
  }
  clearBossAttack(boss);
  boss.nextAttackAtMs = boss.staggerUntilMs;
  world.boss = boss;
}

/** Dev-only phase-one reset so the fight can be replayed from a clean state. */
function forcePhaseOne(world: WorldState, boss: BossEntity, simNowMs: number): void {
  boss.phase = BOSS_PHASE.one;
  boss.state = BOSS_STATE.active;
  boss.hp = boss.maxHp;
  boss.shieldUp = true;
  boss.weakPointUntilMs = 0;
  boss.staggerUntilMs = 0;
  boss.warningUntilMs = 0;
  boss.enraged = false;
  boss.enragedAtMs = simNowMs + WARDEN.enrage.atMs;
  boss.nextSummonAtMs = 0;
  boss.rewardsPaid = false;
  boss.attackCooldownUntilMs = [0, 0, 0, 0, 0];
  clearBossAttack(boss);
  world.boss = boss;
}

/** Clears the attack fields shared by both dev phase switches. */
function clearBossAttack(boss: BossEntity): void {
  boss.attackKind = BOSS_ATTACK_KIND.none;
  boss.attackUntilMs = 0;
  boss.attackImpactMs = 0;
  boss.attackStartedAtMs = 0;
  boss.attackResolved = false;
  boss.attackId = 0;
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
    flareCharge: world.flareCharge,
    lightRadius: world.lightRadius,
    ended: world.ended,
    started: world.started,
    paused: world.paused,
    timeScale: world.timeScale,
    collisionEnabled: world.collisionEnabled,
    seed: world.seed,
    carriedPoints: world.carriedPoints,
    spawnQueue: [...world.spawnQueue],
    players: playerSummaries(context),
    enemies: world.enemies.map(enemySummary),
    boss: bossData(world),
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
  const output = Object.values(DEV_COMMANDS)
    .map((command) => `${command.usage.padEnd(10)} ${command.summary}`)
    .join('\n');
  return {
    ok: true,
    output,
    data: {
      commands: Object.entries(DEV_COMMANDS).map(([verb, command]) => ({
        verb,
        usage: command.usage,
        summary: command.summary,
      })),
    },
  };
}

function spawnResult(
  world: WorldState,
  config: Enemy,
  spawned: number,
  skipped: number,
): DevResult {
  return {
    ok: true,
    output: `Spawned ${spawned} ${config.id} enemy/enemies (${skipped} skipped).`,
    data: {
      kind: config.id,
      kindNumber: config.kind,
      spawned,
      skipped,
      liveEnemies: world.enemies.length,
    },
  };
}

function setPlayerField(
  context: DevContext,
  targetToken: string | undefined,
  field: string,
  valueToken: string,
): DevResult {
  const target = resolveTarget(context, targetToken);
  if (!target.ok) {
    return target.result;
  }

  switch (field) {
    case 'hp': {
      const value = parseNumberToken(valueToken);
      if (value === null || value < 0 || value > MAX_HP) {
        return invalidArgs(`player hp must be a number from 0 to ${MAX_HP}.`);
      }
      const state = ensurePlayer(context.world, target.player.id);
      if (value <= 0) {
        forceDown(state, context.world.revive.bleedoutMs);
      } else {
        state.hp = value;
        state.downed = false;
        state.bleedoutMs = 0;
      }
      return {
        ok: true,
        output: `${target.player.displayName} hp ${state.hp}.`,
        data: playerEditData(target.player, state),
      };
    }
    case 'embers': {
      const value = parseIntegerToken(valueToken);
      if (value === null || value > EMBER.carryCap) {
        return invalidArgs(`player embers must be an integer from 0 to ${EMBER.carryCap}.`);
      }
      const state = ensurePlayer(context.world, target.player.id);
      state.embers = value;
      return {
        ok: true,
        output: `${target.player.displayName} carries ${state.embers} ember(s).`,
        data: playerEditData(target.player, state),
      };
    }
    case 'kills': {
      const value = parseIntegerToken(valueToken);
      if (value === null) {
        return invalidArgs('player kills must be a non-negative integer.');
      }
      const state = ensurePlayer(context.world, target.player.id);
      state.kills = value;
      return {
        ok: true,
        output: `${target.player.displayName} kills ${state.kills}.`,
        data: playerEditData(target.player, state),
      };
    }
    case 'tag': {
      const value = parseIntegerToken(valueToken);
      if (value === null || value > CARD_TAG_MAX) {
        return invalidArgs(`player tag must be an integer from 0 to ${CARD_TAG_MAX}.`);
      }
      const state = ensurePlayer(context.world, target.player.id);
      state.tag = value;
      return {
        ok: true,
        output: `${target.player.displayName} tag ${state.tag}.`,
        data: playerEditData(target.player, state),
      };
    }
    default:
      return invalidArgs('player field must be one of hp, embers, kills, tag.');
  }
}

function setEnemyField(
  context: DevContext,
  idToken: string,
  field: string,
  valueToken: string,
): DevResult {
  const id = parseIntegerToken(idToken);
  if (id === null) {
    return invalidArgs('enemy id must be an integer.');
  }
  const enemy = context.world.enemies.find((candidate) => candidate.id === id);
  if (enemy === undefined) {
    return invalidArgs(`No enemy has id ${id}.`);
  }

  switch (field) {
    case 'hp': {
      const value = parseNumberToken(valueToken);
      if (value === null || value < 0 || value > enemy.maxHp) {
        return invalidArgs(`enemy hp must be a number from 0 to ${enemy.maxHp}.`);
      }
      if (value <= 0) {
        killEnemy(context.world, enemy.id);
        return {
          ok: true,
          output: `Enemy ${enemy.id} destroyed.`,
          data: { enemyId: enemy.id, killed: true },
        };
      }
      enemy.hp = value;
      return {
        ok: true,
        output: `Enemy ${enemy.id} hp ${enemy.hp}.`,
        data: { enemyId: enemy.id, hp: enemy.hp, maxHp: enemy.maxHp, killed: false },
      };
    }
    case 'x':
    case 'y': {
      const value = parseNumberToken(valueToken);
      if (value === null) {
        return invalidArgs(`enemy ${field} must be a number.`);
      }
      const arena = arenaOfWorld(context.world);
      if (field === 'x') {
        enemy.x = Math.min(arena.width, Math.max(0, value));
      } else {
        enemy.y = Math.min(arena.height, Math.max(0, value));
      }
      return {
        ok: true,
        output: `Enemy ${enemy.id} at ${enemy.x}, ${enemy.y}.`,
        data: { enemyId: enemy.id, x: enemy.x, y: enemy.y },
      };
    }
    default:
      return invalidArgs('enemy field must be one of hp, x, y.');
  }
}

function setFireField(
  context: DevContext,
  idToken: string,
  field: string,
  valueToken: string,
): DevResult {
  if (idToken !== '-') {
    return invalidArgs('fire has no id; use "-".');
  }
  if (field !== 'hp') {
    return invalidArgs('fire field must be hp.');
  }

  const value = parseNumberToken(valueToken);
  if (value === null || value < 0 || value > context.world.fireMaxHp) {
    return invalidArgs(`fire hp must be a number from 0 to ${context.world.fireMaxHp}.`);
  }

  context.world.fireHp = value;
  return {
    ok: true,
    output: `Fire hp ${context.world.fireHp}.`,
    data: { fireHp: context.world.fireHp, fireMaxHp: context.world.fireMaxHp },
  };
}

function setField(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length !== 5) {
    return invalidArgs('Usage: set <player|enemy|fire> <id|-> <field> <value>.');
  }

  const subject = tokens[1];
  const idToken = tokens[2] ?? '';
  const field = tokens[3] ?? '';
  const valueToken = tokens[4] ?? '';

  if (subject === 'player') {
    return setPlayerField(context, idToken, field, valueToken);
  }
  if (subject === 'enemy') {
    return setEnemyField(context, idToken, field, valueToken);
  }
  if (subject === 'fire') {
    return setFireField(context, idToken, field, valueToken);
  }
  return invalidArgs('set subject must be player, enemy, or fire.');
}

function validSeedCode(code: string): boolean {
  return code.length > 0 && code.length <= SEED_CODE_MAX;
}

function reseed(world: WorldState, code: string): void {
  world.seed = code;
  world.random = createRng(seedFromString(code));
}

function stateCommand(context: DevContext, _tokens: readonly string[]): DevResult {
  return { ok: true, output: 'Room state.', data: stateData(context) };
}
function playersCommand(context: DevContext, _tokens: readonly string[]): DevResult {
  const players = playerSummaries(context);
  return { ok: true, output: `${players.length} player(s).`, data: { players } };
}
function enemiesCommand(context: DevContext, _tokens: readonly string[]): DevResult {
  const enemies = context.world.enemies.map(enemySummary);
  return { ok: true, output: `${enemies.length} enemy/enemies.`, data: { enemies } };
}
function cardsCommand(_context: DevContext, _tokens: readonly string[]): DevResult {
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
}
function loadoutCommand(context: DevContext, _tokens: readonly string[]): DevResult {
  const players = playerSummaries(context).map((player) => ({
    id: player.id,
    loadout: player.loadout,
    weaponId: player.weaponId,
    tag: player.tag,
    picksRemaining: player.picksRemaining,
    ready: player.ready,
    stats: statsFor(player.loadout, CARDS, player.weaponId),
  }));
  return { ok: true, output: `${players.length} loadout(s).`, data: { players } };
}
function logCommand(context: DevContext, _tokens: readonly string[]): DevResult {
  return {
    ok: true,
    output: `${context.log.entries().length} log entr(y/ies).`,
    data: { entries: context.log.entries() },
  };
}
function nightCommand(context: DevContext, tokens: readonly string[]): DevResult {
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
function skipCommand(context: DevContext, tokens: readonly string[]): DevResult {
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
function phaseCommand(context: DevContext, tokens: readonly string[]): DevResult {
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
function clockCommand(context: DevContext, tokens: readonly string[]): DevResult {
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
function pauseCommand(context: DevContext, tokens: readonly string[]): DevResult {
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
function timescaleCommand(context: DevContext, tokens: readonly string[]): DevResult {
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
function spawnCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length !== 3) {
    return invalidArgs('Usage: spawn <kind> <count>.');
  }
  const config = enemyForToken(tokens[1]);
  if (config === undefined) {
    return invalidArgs(`Unknown enemy kind "${tokens[1]}".`);
  }
  const count = parseIntegerToken(tokens[2]);
  if (count === null || count < 1 || count > SPAWN_COUNT_MAX) {
    return invalidArgs(`spawn count must be an integer from 1 to ${SPAWN_COUNT_MAX}.`);
  }

  const roster = [...context.room.players.values()];
  let spawned = 0;
  while (spawned < count) {
    if (spawnEnemy(context.world, config.kind, roster) === null) {
      break;
    }
    spawned += 1;
  }
  return spawnResult(context.world, config, spawned, count - spawned);
}
function spawnAtCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length !== 4) {
    return invalidArgs('Usage: spawnAt <kind> <x> <y>.');
  }
  const config = enemyForToken(tokens[1]);
  if (config === undefined) {
    return invalidArgs(`Unknown enemy kind "${tokens[1]}".`);
  }
  const x = parseNumberToken(tokens[2]);
  const y = parseNumberToken(tokens[3]);
  const arena = arenaOfWorld(context.world);
  if (x === null || y === null || x < 0 || y < 0 || x > arena.width || y > arena.height) {
    return invalidArgs(
      `spawnAt must be inside the arena (0..${arena.width}, 0..${arena.height}).`,
    );
  }
  const blocked = arena.obstacles.some((obstacle) =>
    circleIntersectsRect({ x, y }, config.radius, obstacle),
  );
  if (blocked) {
    return invalidArgs('spawnAt must not be inside an obstacle.');
  }
  if (context.world.enemies.length >= MAX_ENEMIES) {
    return invalidPhase(`The enemy cap of ${MAX_ENEMIES} is reached.`);
  }

  const enemy = spawnEnemyAt(context.world, config.kind, { x, y }, [
    ...context.room.players.values(),
  ]);
  if (enemy === null) {
    return invalidPhase('Could not spawn that enemy.');
  }
  return {
    ok: true,
    output: `Spawned ${config.id} at ${enemy.x}, ${enemy.y}.`,
    data: {
      enemyId: enemy.id,
      kind: config.id,
      kindNumber: config.kind,
      x: enemy.x,
      y: enemy.y,
      hp: enemy.hp,
      maxHp: enemy.maxHp,
    },
  };
}
function clearCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length !== 1) {
    return invalidArgs('Usage: clear.');
  }
  const before = {
    enemies: context.world.enemies.length,
    queued: context.world.spawnQueue.length,
    projectiles: context.world.projectiles.length,
  };
  clearEnemies(context.world);
  return {
    ok: true,
    output: `Cleared ${before.enemies} enemy/enemies and ${before.projectiles} glob(s).`,
    data: { ...before, enemies: 0, queued: 0, projectiles: 0 },
  };
}
function bossCommand(context: DevContext, tokens: readonly string[]): DevResult {
  const argument = tokens[1];
  if (argument === 'gaunt') {
    return { ok: false, error: 'unsupported', message: 'The Gaunt arrives in RM-5.' };
  }
  if (tokens.length < 2 || !BOSS_ARGUMENTS.some((allowed) => allowed === argument)) {
    return invalidArgs(BOSS_USAGE);
  }
  const { world } = context;
  if (world.ended) {
    return invalidPhase('The run has ended.');
  }
  const boss = world.boss;

  switch (argument) {
    case 'warden': {
      if (tokens.length !== 2) {
        return invalidArgs(BOSS_USAGE);
      }
      if (world.night !== WARDEN_NIGHT) {
        if (!jumpToNight(world, WARDEN_NIGHT)) {
          return invalidPhase('The Warden cannot enter this run.');
        }
      } else if (boss === null && spawnBoss(world, WARDEN, world.simTimeMs) === null) {
        return invalidPhase('No clear spawn point for the Warden.');
      }
      return {
        ok: true,
        output: 'Warden spawned.',
        data: { night: world.night, boss: bossData(world) },
      };
    }

    case 'hp': {
      if (tokens.length !== 3) {
        return invalidArgs(BOSS_USAGE);
      }
      if (boss === null) {
        return invalidPhase('There is no boss in this room.');
      }
      const hp = parseIntegerToken(tokens[2]);
      if (hp === null || hp < 1 || hp > MAX_BOSS_HP) {
        return invalidArgs(`boss hp must be an integer from 1 to ${MAX_BOSS_HP}.`);
      }
      boss.hp = Math.min(hp, boss.maxHp);
      // The sim normally applies the threshold on an accepted hit; a dev HP
      // edit has no hit, so apply the same crossing here.
      if (boss.phase === BOSS_PHASE.one && boss.hp <= boss.maxHp * WARDEN.phase2AtPct) {
        forcePhaseTwo(world, boss, world.simTimeMs);
      }
      return {
        ok: true,
        output: `Warden HP ${boss.hp}.`,
        data: { hp: boss.hp, boss: bossData(world) },
      };
    }

    case 'phase': {
      if (tokens.length !== 3) {
        return invalidArgs(BOSS_USAGE);
      }
      if (boss === null) {
        return invalidPhase('There is no boss in this room.');
      }
      const phase = tokens[2];
      if (phase !== '1' && phase !== '2') {
        return invalidArgs('boss phase must be "1" or "2".');
      }
      if (phase === '2') {
        forcePhaseTwo(world, boss, world.simTimeMs);
      } else {
        forcePhaseOne(world, boss, world.simTimeMs);
      }
      return {
        ok: true,
        output: `Warden phase ${phase}.`,
        data: { boss: bossData(world) },
      };
    }

    case 'attack': {
      if (tokens.length !== 3) {
        return invalidArgs(BOSS_USAGE);
      }
      const token = tokens[2];
      const kind = BOSS_ATTACKS.find((allowed) => allowed === token);
      if (kind === undefined) {
        return invalidArgs(`boss attack must be one of ${BOSS_ATTACKS.join(', ')}.`);
      }
      if (boss === null) {
        return invalidPhase('There is no boss in this room.');
      }
      if (!startBossAttack(world, BOSS_ATTACK_KIND_BY_TOKEN[kind], world.simTimeMs)) {
        return invalidPhase('The Warden cannot start that attack now.');
      }
      return {
        ok: true,
        output: `Warden ${kind} attack started.`,
        data: {
          attackId: boss.attackId,
          attackKind: boss.attackKind,
          boss: bossData(world),
        },
      };
    }

    case 'weakpoint': {
      if (tokens.length !== 3) {
        return invalidArgs(BOSS_USAGE);
      }
      const mode = tokens[2];
      if (mode !== 'on' && mode !== 'off') {
        return invalidArgs('boss weakpoint must be "on" or "off".');
      }
      if (boss === null) {
        return invalidPhase('There is no boss in this room.');
      }
      boss.weakPointUntilMs = mode === 'on' ? world.simTimeMs + WARDEN.weakPointMs : 0;
      return {
        ok: true,
        output: mode === 'on' ? 'Weak point exposed.' : 'Weak point closed.',
        data: { boss: bossData(world) },
      };
    }

    default:
      return invalidArgs(BOSS_USAGE);
  }
}
function healCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length > 2) {
    return invalidArgs('Usage: heal [target].');
  }
  const target = resolveTarget(context, tokens[1]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  state.hp = statsFor(state.loadout, CARDS, state.weaponId).maxHp;
  state.downed = false;
  state.bleedoutMs = 0;
  return {
    ok: true,
    output: `${target.player.displayName} healed to ${state.hp} HP.`,
    data: playerEditData(target.player, state),
  };
}
function downCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length > 2) {
    return invalidArgs('Usage: down [target].');
  }
  const target = resolveTarget(context, tokens[1]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  forceDown(state, context.world.revive.bleedoutMs);
  return {
    ok: true,
    output: `${target.player.displayName} downed.`,
    data: playerEditData(target.player, state),
  };
}
function reviveCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length > 2) {
    return invalidArgs('Usage: revive [target].');
  }
  const target = resolveTarget(context, tokens[1]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  state.downed = false;
  state.hp = Math.floor(
    statsFor(state.loadout, CARDS, state.weaponId).maxHp * context.world.run.reviveHpPercent,
  );
  state.bleedoutMs = 0;
  return {
    ok: true,
    output: `${target.player.displayName} revived at ${state.hp} HP.`,
    data: playerEditData(target.player, state),
  };
}
function bleedoutCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length < 2 || tokens.length > 3) {
    return invalidArgs('Usage: bleedout <0-20> [target].');
  }
  const seconds = parseNumberToken(tokens[1]);
  if (seconds === null || seconds < 0 || seconds > 20) {
    return invalidArgs('bleedout must be a number of seconds from 0 to 20.');
  }
  const target = resolveTarget(context, tokens[2]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  if (seconds > 0) {
    forceDown(state, Math.round(seconds * 1000));
  } else {
    state.bleedoutMs = 0;
  }
  return {
    ok: true,
    output: `${target.player.displayName} bleedout ${state.bleedoutMs} ms.`,
    data: playerEditData(target.player, state),
  };
}
function hpCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length < 2 || tokens.length > 3) {
    return invalidArgs(`Usage: hp <0-${MAX_HP}> [target].`);
  }
  const value = parseNumberToken(tokens[1]);
  if (value === null || value < 0 || value > MAX_HP) {
    return invalidArgs(`hp must be a number from 0 to ${MAX_HP}.`);
  }
  const target = resolveTarget(context, tokens[2]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  if (value <= 0) {
    forceDown(state, context.world.revive.bleedoutMs);
  } else {
    state.hp = value;
    state.downed = false;
    state.bleedoutMs = 0;
  }
  return {
    ok: true,
    output: `${target.player.displayName} hp ${state.hp}.`,
    data: playerEditData(target.player, state),
  };
}
function teleportCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length < 3 || tokens.length > 4) {
    return invalidArgs('Usage: teleport <x> <y> [target].');
  }
  const x = parseNumberToken(tokens[1]);
  const y = parseNumberToken(tokens[2]);
  if (x === null || y === null) {
    return invalidArgs('teleport coordinates must be numbers.');
  }
  const target = resolveTarget(context, tokens[3]);
  if (!target.ok) {
    return target.result;
  }

  const arena = arenaOfWorld(context.world);
  const point = clampCircleToArena({ x, y }, PLAYER_RADIUS_PX, arena.width, arena.height);
  target.player.x = point.x;
  target.player.y = point.y;
  return {
    ok: true,
    output: `${target.player.displayName} moved to ${point.x}, ${point.y}.`,
    data: { playerId: target.player.id, x: point.x, y: point.y },
  };
}
function invulnCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length < 2 || tokens.length > 3) {
    return invalidArgs('Usage: invuln <on|off> [target].');
  }
  const mode = tokens[1];
  if (mode !== 'on' && mode !== 'off') {
    return invalidArgs('invuln must be "on" or "off".');
  }
  const target = resolveTarget(context, tokens[2]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  const on = mode === 'on';
  state.invulnerable = on;
  return {
    ok: true,
    output: `${target.player.displayName} invulnerable ${on ? 'on' : 'off'}.`,
    data: { ...playerEditData(target.player, state), on },
  };
}
function cardCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length < 2 || tokens.length > 3) {
    return invalidArgs('Usage: card <id> [target].');
  }
  const card = CARDS.find((candidate) => candidate.id === tokens[1]);
  if (card === undefined) {
    return invalidArgs(`Unknown card "${tokens[1]}".`);
  }
  const target = resolveTarget(context, tokens[2]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  const stacks = state.loadout[card.id] ?? 0;
  if (stacks >= card.maxStacks) {
    return invalidPhase(`${card.id} is already at ${card.maxStacks} stack(s).`);
  }
  if (!applyPickedCard(state, card.id)) {
    return invalidPhase(`${card.id} could not be applied.`);
  }
  return {
    ok: true,
    output: `${target.player.displayName} gained ${card.id} (${stacks + 1}/${card.maxStacks}).`,
    data: {
      playerId: target.player.id,
      cardId: card.id,
      stacks: stacks + 1,
      tag: card.tag,
    },
  };
}
function weaponCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length !== 2) {
    return invalidArgs('Usage: weapon <id>.');
  }
  const weaponId = tokens[1] ?? '';
  const weapon = weaponById(weaponId);
  if (weapon === undefined) {
    const ids = WEAPONS.map((candidate) => candidate.id).join(', ');
    return invalidArgs(`Unknown weapon "${weaponId}". Valid weapon IDs: ${ids}.`);
  }
  const player = context.room.players.get(context.playerId);
  if (player === undefined) {
    return invalidArgs('The calling player is not in the room.');
  }
  const state = ensurePlayer(context.world, player.id);
  state.weaponId = weapon.id;
  return {
    ok: true,
    output: `${player.displayName} equipped ${weapon.id}.`,
    data: {
      playerId: player.id,
      weaponId: weapon.id,
      wireId: weapon.wireId,
      name: weapon.name,
    },
  };
}
function clearCardsCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length > 2) {
    return invalidArgs('Usage: clearCards [target].');
  }
  const target = resolveTarget(context, tokens[1]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  state.loadout = {};
  state.weaponId = DEFAULT_WEAPON_ID;
  state.tag = 0;
  state.offer = [];
  state.picksRemaining = 0;
  state.ready = false;
  return {
    ok: true,
    output: `${target.player.displayName} loadout cleared.`,
    data: playerEditData(target.player, state),
  };
}
function embersCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length < 2 || tokens.length > 3) {
    return invalidArgs(`Usage: embers <0-${EMBER.carryCap}> [target].`);
  }
  const value = parseIntegerToken(tokens[1]);
  if (value === null || value > EMBER.carryCap) {
    return invalidArgs(`embers must be an integer from 0 to ${EMBER.carryCap}.`);
  }
  const target = resolveTarget(context, tokens[2]);
  if (!target.ok) {
    return target.result;
  }
  const state = ensurePlayer(context.world, target.player.id);
  state.embers = value;
  return {
    ok: true,
    output: `${target.player.displayName} carries ${state.embers} ember(s).`,
    data: playerEditData(target.player, state),
  };
}
function collisionCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length !== 2) {
    return invalidArgs('Usage: collision <on|off>.');
  }
  const mode = tokens[1];
  if (mode !== 'on' && mode !== 'off') {
    return invalidArgs('collision must be "on" or "off".');
  }
  context.world.collisionEnabled = mode === 'on';
  return {
    ok: true,
    output: `Collision ${mode}.`,
    data: { collisionEnabled: context.world.collisionEnabled },
  };
}
function seedCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length !== 2) {
    return invalidArgs('Usage: seed <code>.');
  }
  const code = tokens[1] ?? '';
  if (!validSeedCode(code)) {
    return invalidArgs(`seed must be 1 to ${SEED_CODE_MAX} characters.`);
  }
  reseed(context.world, code);
  return {
    ok: true,
    output: `Seed "${code}".`,
    data: { seed: context.world.seed },
  };
}
function chargeCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length !== 2) {
    return invalidArgs('Usage: charge <0-100>.');
  }
  const charge = parseIntegerToken(tokens[1]);
  if (charge === null || charge < 0 || charge > 100) {
    return invalidArgs('charge must be an integer from 0 to 100.');
  }
  context.world.flareCharge = charge;
  context.world.flareLastStokerId = null;
  return {
    ok: true,
    output: `Charge set to ${charge}.`,
    data: { flareCharge: charge },
  };
}
function restartCommand(context: DevContext, tokens: readonly string[]): DevResult {
  if (tokens.length > 2) {
    return invalidArgs('Usage: restart [seed].');
  }
  const code = tokens.length === 2 ? (tokens[1] ?? '') : context.world.seed;
  if (!validSeedCode(code)) {
    return invalidArgs(`restart seed must be 1 to ${SEED_CODE_MAX} characters.`);
  }

  reseed(context.world, code);
  restartRun(context.world, [...context.room.players.values()]);
  return {
    ok: true,
    output: `Restarted at night 1 on seed "${code}".`,
    data: { ...clockData(context.world), seed: code },
  };
}

/**
 * Runs one allowlisted command against live server state via the verb-keyed
 * `DEV_COMMANDS` table. Every implemented verb returns `data`; an unknown
 * verb returns `unknown_command` and never mutates the world.
 */
export function executeDevCommand(command: string, context: DevContext): DevResult {
  const tokens = commandTokens(command);
  const verb = tokens[0] ?? '';

  const run = DEV_COMMANDS[verb]?.run;
  if (run === undefined) {
    return {
      ok: false,
      error: 'unknown_command',
      message: `Unknown dev command "${verb}". Run "help" for the list.`,
    };
  }
  return run(context, tokens);
}
