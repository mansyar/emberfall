/**
 * Pure Tab completion for the dev console. The verb list mirrors the server's
 * stable `help` table; card and enemy ids come from the real content package,
 * so no suggestion can name something the game does not have.
 */
import { CARDS, ENEMIES, WEAPONS } from '@emberfall/content';

/** The verbs `help` documents. Keep this in step with server/src/dev.ts. */
export const DEV_VERBS: readonly string[] = [
  'help',
  'state',
  'players',
  'enemies',
  'cards',
  'loadout',
  'log',
  'night',
  'skip',
  'phase',
  'clock',
  'pause',
  'timescale',
  'spawn',
  'spawnAt',
  'clear',
  'boss',
  'set',
  'heal',
  'down',
  'revive',
  'hp',
  'teleport',
  'invuln',
  'card',
  'weapon',
  'clearCards',
  'embers',
  'collision',
  'seed',
  'restart',
];

const CARD_IDS = CARDS.map((card) => card.id);
const WEAPON_IDS = WEAPONS.map((weapon) => weapon.id);
const ENEMY_IDS = ENEMIES.map((enemy) => enemy.id);

/** The boss arguments the server accepts; `gaunt` is deliberately absent. */
const BOSS_ARGUMENTS = ['warden', 'hp', 'phase', 'attack', 'weakpoint'];
const BOSS_PHASES = ['1', '2'];
const BOSS_ATTACKS = ['bash', 'wall', 'slam', 'summon'];
const BOSS_WEAKPOINT_MODES = ['on', 'off'];

function firstMatch(candidates: readonly string[], prefix: string): string | null {
  return candidates.find((candidate) => candidate.startsWith(prefix)) ?? null;
}

/**
 * Completes the token under the cursor:
 *
 * - the first token against the verb table,
 * - the argument of `card` against card ids,
 * - the argument of `weapon` against weapon ids,
 * - the `spawn`/`spawnAt` kind against enemy ids,
 * - `boss` arguments against the server's allowlisted verbs and values.
 *
 * Returns the whole command with the match filled in, or null when nothing
 * matches. A trailing space means "complete the next argument".
 */
export function completeDevCommand(input: string): string | null {
  if (input.length === 0 || input.trim().length === 0) {
    return null;
  }

  const endsWithSpace = /\s$/.test(input);
  const tokens = input.trim().split(/\s+/);
  const verb = tokens[0] ?? '';

  if (!endsWithSpace && tokens.length === 1) {
    return firstMatch(DEV_VERBS, input);
  }

  const argument = tokens[endsWithSpace ? tokens.length : tokens.length - 1] ?? '';

  if (verb === 'boss') {
    if (tokens.length > 3) {
      return null;
    }
    const completingFirst = tokens.length === 1 || (!endsWithSpace && tokens.length === 2);
    if (completingFirst) {
      const match = firstMatch(BOSS_ARGUMENTS, argument);
      return match === null ? null : `boss ${match}`;
    }
    const first = tokens[1];
    const options =
      first === 'phase'
        ? BOSS_PHASES
        : first === 'attack'
          ? BOSS_ATTACKS
          : first === 'weakpoint'
            ? BOSS_WEAKPOINT_MODES
            : [];
    const match = firstMatch(options, argument);
    return match === null ? null : `boss ${first} ${match}`;
  }

  if (verb === 'card') {
    const cardId = firstMatch(CARD_IDS, argument);
    return cardId === null ? null : `card ${cardId}`;
  }

  if (verb === 'weapon') {
    const weaponId = firstMatch(WEAPON_IDS, argument);
    return weaponId === null ? null : `weapon ${weaponId}`;
  }

  if (verb === 'spawn' || verb === 'spawnAt') {
    const enemyId = firstMatch(ENEMY_IDS, argument);
    return enemyId === null ? null : `${verb} ${enemyId}`;
  }

  return null;
}
