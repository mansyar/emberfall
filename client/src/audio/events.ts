/**
 * Pure snapshot-to-audio mapping. Consecutive authoritative snapshots become
 * typed gameplay cues and adaptive-mix inputs without touching the wire or the
 * simulation (FR-5, FR-6, NFR-6). Nothing here reads the DOM or Web Audio.
 */
import {
  BOSS_PHASE,
  BOSS_STATE,
  NIGHT_PHASE,
  type SnapshotBoss,
  type SnapshotMessage,
  type SnapshotPlayer,
} from '@emberfall/shared';

import type { CueId } from './cues';
import { resolveMusicState } from './mix';
import type { DynamicMixInput, MusicState } from './types';

/** Dawn, victory and defeat jingles belong to the music controller, so the
 * mapper reports only their target bed; replaying them here would double-fire. */
export function phaseTransitionCue(previous: number, next: number): CueId | undefined {
  if (previous === next) {
    return undefined;
  }
  switch (next) {
    case NIGHT_PHASE.dawn:
      return 'progression.dawn_jingle';
    case NIGHT_PHASE.victory:
      return 'progression.victory';
    case NIGHT_PHASE.defeat:
      return 'progression.defeat';
    default:
      return undefined;
  }
}

/** Maps the wire phase (and night number) onto one of the six music beds. */
export function musicStateForSnapshot(night: number, phase: number): MusicState {
  switch (phase) {
    case NIGHT_PHASE.night:
      return resolveMusicState(night, 'night');
    case NIGHT_PHASE.dawn:
      return 'dawn';
    case NIGHT_PHASE.victory:
      return 'victory';
    case NIGHT_PHASE.defeat:
      return 'defeat';
    default:
      return 'lobby';
  }
}

export function createDynamicMixInput(): DynamicMixInput {
  return { fireHpRatio: 1, enemyCount: 0, nightNumber: 1, musicState: 'lobby' };
}

/** Writes into a caller-owned object: zero allocations on the snapshot hot path. */
export function writeDynamicMixInput(next: SnapshotMessage, out: DynamicMixInput): void {
  out.fireHpRatio = next.fireMaxHp > 0 ? next.fireHp / next.fireMaxHp : 1;
  out.enemyCount = next.enemies.length;
  out.nightNumber = next.night;
  out.musicState = musicStateForSnapshot(next.night, next.phase);
}

/** A multi-player room with one survivor and at least one teammate down. */
export function isLastEmber(players: readonly SnapshotPlayer[]): boolean {
  if (players.length < 2) {
    return false;
  }
  let alive = 0;
  let downed = 0;
  for (const player of players) {
    if (player.downed) {
      downed += 1;
    } else if (player.hp > 0) {
      alive += 1;
    }
  }
  return alive === 1 && downed >= 1;
}

function anyNewlyDowned(
  previous: readonly SnapshotPlayer[],
  next: readonly SnapshotPlayer[],
): boolean {
  for (const player of next) {
    const before = previous.find((entry) => entry.id === player.id);
    if (before !== undefined && !before.downed && player.downed) {
      return true;
    }
  }
  return false;
}

function bossCues(previous: SnapshotBoss | null, next: SnapshotBoss | null): CueId[] {
  const cues: CueId[] = [];
  if (previous === null && next !== null) {
    cues.push('boss.warden_intro');
  }
  if (previous !== null && next !== null && previous.id === next.id) {
    const weakPointBreak =
      (previous.shieldUp && !next.shieldUp) ||
      (previous.weakPointMs > 0 && next.weakPointMs <= 0) ||
      (previous.state !== BOSS_STATE.staggered && next.state === BOSS_STATE.staggered);
    if (weakPointBreak) {
      cues.push('boss.weakpoint_break');
    }
    const enraged =
      next.enrageMs <= 0 && (previous.enrageMs > 0 || previous.phase !== BOSS_PHASE.two);
    if (enraged) {
      cues.push('boss.enrage');
    }
  }
  if (previous !== null && next === null) {
    cues.push('boss.defeat');
  }
  return cues;
}

/**
 * Cues newly triggered by a transition between two snapshots. A tick that does
 * not advance marks a run reset or duplicate frame and emits nothing.
 */
export function detectSnapshotCues(
  previous: SnapshotMessage,
  next: SnapshotMessage,
  previousLastEmber: boolean,
): CueId[] {
  if (next.tick <= previous.tick) {
    return [];
  }
  const cues: CueId[] = [];
  const bothNight = previous.phase === NIGHT_PHASE.night && next.phase === NIGHT_PHASE.night;
  if (bothNight && next.fireHp < previous.fireHp) {
    cues.push('campfire.hit');
  }
  if (anyNewlyDowned(previous.players, next.players)) {
    cues.push('player.downed');
  }
  if (!previousLastEmber && isLastEmber(next.players)) {
    cues.push('player.last_ember');
  }
  if (
    next.phase === NIGHT_PHASE.night &&
    (previous.phase !== NIGHT_PHASE.night || next.night > previous.night)
  ) {
    cues.push('progression.night_start');
  }
  cues.push(...bossCues(previous.boss, next.boss));
  return cues;
}

/**
 * Stateful observer for the 20 Hz snapshot stream. `observe` writes the mix
 * input into the caller's object and returns only newly-triggered cues; call
 * `reset` on welcome, restart and room leave so a fresh run never inherits a
 * stale downed/boss/last-ember baseline.
 */
export class AudioSnapshotTracker {
  private previous: SnapshotMessage | null = null;
  private lastEmberActive = false;

  reset(): void {
    this.previous = null;
    this.lastEmberActive = false;
  }

  observe(next: SnapshotMessage, out: DynamicMixInput): readonly CueId[] {
    const previous = this.previous;
    this.previous = next;
    const cues = previous === null ? [] : detectSnapshotCues(previous, next, this.lastEmberActive);
    this.lastEmberActive = isLastEmber(next.players);
    writeDynamicMixInput(next, out);
    return cues;
  }
}
