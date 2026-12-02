/**
 * Remote-avatar interpolation (FR-6, NFR-1).
 *
 * The server stamps snapshots with ticks, not wall-clock time, so the timeline
 * records the local arrival time of each snapshot and renders 100 ms in the
 * past. That keeps rendering smooth without estimating a clock offset between
 * client and server.
 *
 * Pure: the caller passes `nowMs` and the arrival time, so tests need no timers.
 */
import type { SnapshotPlayer } from '@emberfall/shared';

import { INTERPOLATION_DELAY_MS, MAX_EXTRAPOLATION_MS } from './constants';

export interface SnapshotFrame {
  readonly tick: number;
  /** `performance.now()` when the frame reached this client. */
  readonly receivedAtMs: number;
  readonly players: readonly SnapshotPlayer[];
}

export interface InterpolatedPlayer {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
}

/** A few seconds of frames; snapshots arrive at 20 Hz. */
const MAX_BUFFERED_FRAMES = 32;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function lerp(from: number, to: number, alpha: number): number {
  return from + (to - from) * alpha;
}

/** Signed shortest rotation from one angle to another, in [-π, π]. */
function shortestAngleDelta(from: number, to: number): number {
  const fullTurn = Math.PI * 2;
  let delta = (to - from) % fullTurn;
  if (delta > Math.PI) {
    delta -= fullTurn;
  } else if (delta < -Math.PI) {
    delta += fullTurn;
  }
  return delta;
}

function findPlayer(players: readonly SnapshotPlayer[], id: string): SnapshotPlayer | undefined {
  return players.find((player) => player.id === id);
}

function project(
  players: readonly SnapshotPlayer[],
  localPlayerId: string | null,
): InterpolatedPlayer[] {
  const result: InterpolatedPlayer[] = [];
  for (const player of players) {
    if (player.id === localPlayerId) {
      continue;
    }
    result.push({ id: player.id, name: player.name, x: player.x, y: player.y, aim: player.aim });
  }
  return result;
}

/** A player is only sampled when both bracketing frames know about them. */
function interpolate(
  older: SnapshotFrame,
  newer: SnapshotFrame,
  targetMs: number,
  localPlayerId: string | null,
): InterpolatedPlayer[] {
  const spanMs = newer.receivedAtMs - older.receivedAtMs;
  const alpha = spanMs > 0 ? clamp((targetMs - older.receivedAtMs) / spanMs, 0, 1) : 1;
  const result: InterpolatedPlayer[] = [];

  for (const current of newer.players) {
    if (current.id === localPlayerId) {
      continue;
    }
    const prior = findPlayer(older.players, current.id);
    if (prior === undefined) {
      continue;
    }
    result.push({
      id: current.id,
      name: current.name,
      x: lerp(prior.x, current.x, alpha),
      y: lerp(prior.y, current.y, alpha),
      aim: prior.aim + shortestAngleDelta(prior.aim, current.aim) * alpha,
    });
  }

  return result;
}

/** Carries the last two frames forward, capped at {@link MAX_EXTRAPOLATION_MS}. */
function extrapolate(
  previous: SnapshotFrame,
  newest: SnapshotFrame,
  targetMs: number,
  localPlayerId: string | null,
): InterpolatedPlayer[] {
  const spanMs = newest.receivedAtMs - previous.receivedAtMs;
  const elapsedMs = clamp(targetMs - newest.receivedAtMs, 0, MAX_EXTRAPOLATION_MS);
  const ratio = spanMs > 0 ? elapsedMs / spanMs : 0;
  const result: InterpolatedPlayer[] = [];

  for (const current of newest.players) {
    if (current.id === localPlayerId) {
      continue;
    }
    const prior = findPlayer(previous.players, current.id);
    if (prior === undefined) {
      continue;
    }
    result.push({
      id: current.id,
      name: current.name,
      x: current.x + (current.x - prior.x) * ratio,
      y: current.y + (current.y - prior.y) * ratio,
      aim: current.aim,
    });
  }

  return result;
}

/**
 * Holds snapshots sorted by tick. The newest frame anchors extrapolation and
 * everything before it brackets the 100 ms delayed render time.
 */
export class SnapshotTimeline {
  private readonly frames: SnapshotFrame[] = [];

  get frameCount(): number {
    return this.frames.length;
  }

  /** Inserts by tick; a repeat of the newest tick replaces it. */
  push(frame: SnapshotFrame): void {
    for (let index = 0; index < this.frames.length; index += 1) {
      const existing = this.frames[index];
      if (existing === undefined) {
        continue;
      }
      if (existing.tick === frame.tick) {
        this.frames[index] = frame;
        return;
      }
      if (existing.tick > frame.tick) {
        this.frames.splice(index, 0, frame);
        this.trim();
        return;
      }
    }

    this.frames.push(frame);
    this.trim();
  }

  /** Remote players to draw at `nowMs`, 100 ms behind the newest arrival. */
  sample(nowMs: number, localPlayerId: string | null = null): InterpolatedPlayer[] {
    const count = this.frames.length;
    if (count === 0) {
      return [];
    }

    const oldest = this.frames[0];
    const newest = this.frames[count - 1];
    if (oldest === undefined || newest === undefined) {
      return [];
    }

    const targetMs = nowMs - INTERPOLATION_DELAY_MS;
    if (count === 1 || targetMs <= oldest.receivedAtMs) {
      return project(oldest.players, localPlayerId);
    }

    if (targetMs >= newest.receivedAtMs) {
      const previous = this.frames[count - 2];
      if (previous === undefined) {
        return project(newest.players, localPlayerId);
      }
      return extrapolate(previous, newest, targetMs, localPlayerId);
    }

    let newerIndex = 1;
    while (newerIndex < count) {
      const candidate = this.frames[newerIndex];
      if (candidate !== undefined && candidate.receivedAtMs >= targetMs) {
        break;
      }
      newerIndex += 1;
    }

    const newer = this.frames[newerIndex];
    const older = this.frames[newerIndex - 1];
    if (newer === undefined || older === undefined) {
      return project(newest.players, localPlayerId);
    }

    return interpolate(older, newer, targetMs, localPlayerId);
  }

  private trim(): void {
    while (this.frames.length > MAX_BUFFERED_FRAMES) {
      this.frames.shift();
    }
  }
}
