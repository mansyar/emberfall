/**
 * Pure adaptive-mix curve math. Every helper is allocation-free on the hot
 * path: `computeDynamicMix` writes into a caller-supplied targets object so the
 * render loop can run at 60 Hz without GC churn (FR-4, NFR-4, AC-4).
 */
import type { DynamicMixInput, DynamicMixTargets, MusicState } from './types';

/** The game phases that map onto the six `MusicState` beds. */
export type MixPhase = 'lobby' | 'night' | 'dawn' | 'victory' | 'defeat';

export const ENEMY_PULSE_CAP = 40;
export const DAWN_DUCK_GAIN = 0.35;
export const NIGHT10_START = 10;

export function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function clamp01(value: number): number {
  const finite = finiteOr(value, 0);
  return finite < 0 ? 0 : finite > 1 ? 1 : finite;
}

function smoothstep(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function ratio(value: number, max: number): number {
  return clamp01(finiteOr(value, 0) / max);
}

/** Night 10 swaps the pulsing night bed for the sunrise theme. */
export function resolveMusicState(nightNumber: number, phase: MixPhase): MusicState {
  if (phase === 'night' && finiteOr(nightNumber, 1) >= NIGHT10_START) {
    return 'night10';
  }
  return phase;
}

/** Dawn ducks the bed while the jingle plays cleanly on top. */
export function musicDuckFactor(state: MusicState): number {
  return state === 'dawn' ? DAWN_DUCK_GAIN : 1;
}

export function createDynamicMixTargets(): DynamicMixTargets {
  return { crackle: 0, wind: 0, nightPulse: 0 };
}

/**
 * Maps campfire HP, enemy count, night number and music state onto the three
 * continuous ambience/music scalars. When `out` is supplied it is mutated and
 * returned; no objects are created inside the function.
 */
export function computeDynamicMix(
  input: DynamicMixInput,
  out?: DynamicMixTargets,
): DynamicMixTargets {
  const target = out ?? createDynamicMixTargets();
  const hp = clamp01(input.fireHpRatio);
  const enemies = ratio(input.enemyCount, ENEMY_PULSE_CAP);
  const warmth = smoothstep(hp);
  const darkness = ratio(finiteOr(input.nightNumber, 1) - 1, 9);

  let crackle = 0;
  let wind = 0;
  let nightPulse = 0;

  switch (input.musicState) {
    case 'lobby':
      crackle = 0.45 + 0.2 * hp;
      wind = 0.16 + 0.1 * (1 - hp);
      break;
    case 'night':
      crackle = 0.15 + 0.75 * warmth;
      wind = 0.2 + 0.4 * (1 - hp) + 0.12 * darkness;
      nightPulse = 0.1 + 0.9 * smoothstep(enemies);
      break;
    case 'night10':
      crackle = 0.3 + 0.7 * warmth;
      wind = 0.12 + 0.22 * (1 - hp);
      nightPulse = 0.3 + 0.7 * smoothstep(enemies);
      break;
    case 'dawn':
      crackle = 0.3 + 0.3 * hp;
      wind = 0.18 + 0.12 * (1 - hp);
      break;
    case 'victory':
      crackle = 0.35 + 0.25 * hp;
      wind = 0.12;
      break;
    case 'defeat':
      crackle = 0.4 * warmth;
      wind = 0.3 + 0.2 * (1 - hp);
      break;
    default: {
      const exhaustive: never = input.musicState;
      return exhaustive;
    }
  }

  target.crackle = clamp01(crackle);
  target.wind = clamp01(wind);
  target.nightPulse = clamp01(nightPulse);
  return target;
}
