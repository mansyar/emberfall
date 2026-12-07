/** Card tags are visible to everyone; card identities are private (FR-11). */
import { CARD_TAG } from '@emberfall/shared';

const TAG_NAMES: Readonly<Record<number, string>> = {
  [CARD_TAG.fire]: 'fire',
  [CARD_TAG.pierce]: 'pierce',
  [CARD_TAG.support]: 'support',
  [CARD_TAG.greed]: 'greed',
};

export function tagName(tag: number): string {
  return TAG_NAMES[tag] ?? 'unknown';
}

/** Modifier class for a tag pill; unknown tags fall back to neutral. */
export function tagModifier(tag: number): string {
  const name = TAG_NAMES[tag];
  return name === undefined ? 'tag--neutral' : `tag--${name}`;
}

/** Weapon cards carry tag 0; they get a neutral badge, not an `unknown` tag. */
export const NEUTRAL_TAG_LABEL = 'Weapon';

export function tagLabel(tag: number): string {
  return tag === 0 ? NEUTRAL_TAG_LABEL : tagName(tag);
}

export function formatClock(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
