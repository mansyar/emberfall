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
import type { SnapshotEnemy, SnapshotPlayer } from '@emberfall/shared';

import { INTERPOLATION_DELAY_MS, MAX_EXTRAPOLATION_MS } from './constants';

export interface SnapshotFrame {
  readonly tick: number;
  /** `performance.now()` when the frame reached this client. */
  readonly receivedAtMs: number;
  readonly players: readonly SnapshotPlayer[];
  /** Server-owned Shades; optional so older callers still type-check. */
  readonly enemies?: readonly SnapshotEnemy[];
}

export interface InterpolatedPlayer {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
}

export interface InterpolatedEnemy {
  readonly id: number;
  readonly kind: number;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  /** The server's scaled max, used for the HP bar ratio. */
  readonly maxHp: number;
  /** Set while the Shade is ignited; drives rising ember VFX. */
  readonly burning: boolean;
  /** Set while the enemy is slowed by the Dawn Bell's purple flame. */
  readonly slowed: boolean;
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

function findEnemy(enemies: readonly SnapshotEnemy[], id: number): SnapshotEnemy | undefined {
  return enemies.find((enemy) => enemy.id === id);
}

function projectEnemies(enemies: readonly SnapshotEnemy[] | undefined): InterpolatedEnemy[] {
  const result: InterpolatedEnemy[] = [];
  for (const enemy of enemies ?? []) {
    result.push({
      id: enemy.id,
      kind: enemy.kind,
      x: enemy.x,
      y: enemy.y,
      hp: enemy.hp,
      maxHp: enemy.maxHp,
      burning: enemy.burning,
      slowed: enemy.slowed,
    });
  }
  return result;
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
 * Shades present in both frames interpolate; a Shade that first appears in the
 * newer frame is drawn at its current position, and one missing from the newer
 * frame disappears immediately.
 */
function interpolateEnemies(
  older: SnapshotFrame,
  newer: SnapshotFrame,
  targetMs: number,
): InterpolatedEnemy[] {
  const spanMs = newer.receivedAtMs - older.receivedAtMs;
  const alpha = spanMs > 0 ? clamp((targetMs - older.receivedAtMs) / spanMs, 0, 1) : 1;
  const result: InterpolatedEnemy[] = [];

  for (const current of newer.enemies ?? []) {
    const prior = findEnemy(older.enemies ?? [], current.id);
    if (prior === undefined) {
      result.push({
        id: current.id,
        kind: current.kind,
        x: current.x,
        y: current.y,
        hp: current.hp,
        maxHp: current.maxHp,
        burning: current.burning,
        slowed: current.slowed,
      });
      continue;
    }
    result.push({
      id: current.id,
      kind: current.kind,
      x: lerp(prior.x, current.x, alpha),
      y: lerp(prior.y, current.y, alpha),
      hp: current.hp,
      maxHp: current.maxHp,
      burning: current.burning,
      slowed: current.slowed,
    });
  }

  return result;
}

function extrapolateEnemies(
  previous: SnapshotFrame,
  newest: SnapshotFrame,
  targetMs: number,
): InterpolatedEnemy[] {
  const spanMs = newest.receivedAtMs - previous.receivedAtMs;
  const elapsedMs = clamp(targetMs - newest.receivedAtMs, 0, MAX_EXTRAPOLATION_MS);
  const ratio = spanMs > 0 ? elapsedMs / spanMs : 0;
  const result: InterpolatedEnemy[] = [];

  for (const current of newest.enemies ?? []) {
    const prior = findEnemy(previous.enemies ?? [], current.id);
    if (prior === undefined) {
      result.push({
        id: current.id,
        kind: current.kind,
        x: current.x,
        y: current.y,
        hp: current.hp,
        maxHp: current.maxHp,
        burning: current.burning,
        slowed: current.slowed,
      });
      continue;
    }
    result.push({
      id: current.id,
      kind: current.kind,
      x: current.x + (current.x - prior.x) * ratio,
      y: current.y + (current.y - prior.y) * ratio,
      hp: current.hp,
      maxHp: current.maxHp,
      burning: current.burning,
      slowed: current.slowed,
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

  /**
   * Drops every frame that arrived before `nowMs`, so a restarted run cannot
   * interpolate from pre-restart positions. When nothing is newer than the
   * boundary — the normal order, since `resetRun` runs just after the restart
   * snapshot arrived — the newest frame is kept as the anchor instead of being
   * dropped, or remote avatars would freeze until the next snapshot.
   */
  reset(nowMs: number): void {
    const firstKept = this.frames.findIndex((frame) => frame.receivedAtMs >= nowMs);
    if (firstKept === -1) {
      if (this.frames.length > 1) {
        this.frames.splice(0, this.frames.length - 1);
      }
      return;
    }
    if (firstKept > 0) {
      this.frames.splice(0, firstKept);
    }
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

  /** Server-owned Shades to draw at `nowMs`, same delay and cap as players. */
  sampleEnemies(nowMs: number): InterpolatedEnemy[] {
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
      return projectEnemies(oldest.enemies);
    }

    if (targetMs >= newest.receivedAtMs) {
      const previous = this.frames[count - 2];
      if (previous === undefined) {
        return projectEnemies(newest.enemies);
      }
      return extrapolateEnemies(previous, newest, targetMs);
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
      return projectEnemies(newest.enemies);
    }

    return interpolateEnemies(older, newer, targetMs);
  }

  private trim(): void {
    while (this.frames.length > MAX_BUFFERED_FRAMES) {
      this.frames.shift();
    }
  }
}
