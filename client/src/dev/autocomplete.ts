/**
 * Pure Tab completion for the dev console. The verb list mirrors the server's
 * stable `help` table; card and enemy ids come from the real content package,
 * so no suggestion can name something the game does not have.
 */
import { CARDS, ENEMIES } from '@emberfall/content';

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
  'clearCards',
  'embers',
  'collision',
  'seed',
  'restart',
];

const CARD_IDS = CARDS.map((card) => card.id);
const ENEMY_IDS = ENEMIES.map((enemy) => enemy.id);

function firstMatch(candidates: readonly string[], prefix: string): string | null {
  return candidates.find((candidate) => candidate.startsWith(prefix)) ?? null;
}

/**
 * Completes the token under the cursor:
 *
 * - the first token against the verb table,
 * - the argument of `card` against card ids,
 * - the `spawn`/`spawnAt` kind against enemy ids.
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

  const argument = endsWithSpace ? '' : (tokens[1] ?? '');

  if (verb === 'card') {
    const cardId = firstMatch(CARD_IDS, argument);
    return cardId === null ? null : `card ${cardId}`;
  }

  if (verb === 'spawn' || verb === 'spawnAt') {
    const enemyId = firstMatch(ENEMY_IDS, argument);
    return enemyId === null ? null : `${verb} ${enemyId}`;
  }

  return null;
}
