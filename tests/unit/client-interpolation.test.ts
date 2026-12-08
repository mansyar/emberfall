import { describe, expect, it } from 'vitest';

import { INTERPOLATION_DELAY_MS, MAX_EXTRAPOLATION_MS } from '../../client/src/game/constants.ts';
import {
  SnapshotTimeline,
  type InterpolatedPlayer,
  type SnapshotFrame,
} from '../../client/src/game/interpolation.ts';
import type { SnapshotEnemy, SnapshotPlayer } from '@emberfall/shared';

function player(id: string, x: number, y = 0, aim = 0): SnapshotPlayer {
  return {
    id,
    name: id.toUpperCase(),
    x,
    y,
    aim,
    hp: 100,
    downed: false,
    kills: 0,
    embers: 0,
    tag: 0,
    bleedoutMs: 0,
    revives: 0,
    weaponId: 1,
    shield: 0,
  };
}

function enemy(id: number, x: number, y = 0, hp = 24, kind = 1, maxHp = 24): SnapshotEnemy {
  return { id, kind, x, y, hp, maxHp, burning: false, slowed: false };
}

function frame(
  tick: number,
  receivedAtMs: number,
  players: readonly SnapshotPlayer[],
  enemies: readonly SnapshotEnemy[] = [],
): SnapshotFrame {
  return { tick, receivedAtMs, players, enemies };
}

function samples(
  timeline: SnapshotTimeline,
  nowMs: number,
  localPlayerId: string | null = null,
): Map<string, InterpolatedPlayer> {
  return new Map(timeline.sample(nowMs, localPlayerId).map((entry) => [entry.id, entry]));
}

describe('snapshot interpolation', () => {
  it('returns nothing for an empty timeline', () => {
    const timeline = new SnapshotTimeline();

    expect(timeline.sample(1000, null)).toEqual([]);
  });

  it('returns the newest frame when only one has arrived', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 12, 24, 0.5)]));

    const result = timeline.sample(5000, null);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: 'p1', x: 12, y: 24, aim: 0.5 });
  });

  it('renders 100 ms behind the newest arrival', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0)]));
    timeline.push(frame(2, 1100, [player('p1', 100)]));

    const atDelay = samples(timeline, 1100);
    const halfway = samples(timeline, 1100 + INTERPOLATION_DELAY_MS / 2);

    expect(atDelay.get('p1')?.x).toBeCloseTo(0);
    expect(halfway.get('p1')?.x).toBeCloseTo(50);
  });

  it('clamps to the oldest frame when the target is older than it', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 40)]));
    timeline.push(frame(2, 1100, [player('p1', 140)]));

    expect(samples(timeline, 500).get('p1')?.x).toBeCloseTo(40);
  });

  it('lands exactly on a frame at its arrival time', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 10)]));
    timeline.push(frame(2, 1100, [player('p1', 110)]));

    expect(samples(timeline, 1000 + INTERPOLATION_DELAY_MS).get('p1')?.x).toBeCloseTo(10);
    expect(samples(timeline, 1100 + INTERPOLATION_DELAY_MS).get('p1')?.x).toBeCloseTo(110);
  });

  it('extrapolates past the newest frame for at most 250 ms', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0)]));
    timeline.push(frame(2, 1050, [player('p1', 50)]));

    const capped = samples(timeline, 1050 + INTERPOLATION_DELAY_MS + MAX_EXTRAPOLATION_MS);
    const farFuture = samples(timeline, 60_000);

    expect(capped.get('p1')?.x).toBeCloseTo(300);
    expect(farFuture.get('p1')?.x).toBeCloseTo(300);
  });

  it('omits a player who is missing from the newer frame', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0), player('p2', 5)]));
    timeline.push(frame(2, 1100, [player('p1', 100)]));

    const result = samples(timeline, 1150);

    expect(result.has('p1')).toBe(true);
    expect(result.has('p2')).toBe(false);
  });

  it('omits a player who is missing from the older frame', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0)]));
    timeline.push(frame(2, 1100, [player('p1', 100), player('p2', 200)]));

    const result = samples(timeline, 1150);

    expect(result.has('p1')).toBe(true);
    expect(result.has('p2')).toBe(false);
  });

  it('interpolates aim between the bracketing frames', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0, 0, 0)]));
    timeline.push(frame(2, 1100, [player('p1', 0, 0, Math.PI / 2)]));

    expect(samples(timeline, 1150).get('p1')?.aim).toBeCloseTo(Math.PI / 4);
  });

  it('takes the shortest arc across the angle wrap', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0, 0, (3 * Math.PI) / 4)]));
    timeline.push(frame(2, 1100, [player('p1', 0, 0, (-3 * Math.PI) / 4)]));

    const aim = samples(timeline, 1150).get('p1')?.aim ?? 0;
    expect(Math.abs(Math.abs(aim) - Math.PI)).toBeLessThan(1e-9);
  });

  it('skips the local player id', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('me', 0), player('p2', 10)]));
    timeline.push(frame(2, 1100, [player('me', 100), player('p2', 110)]));

    const result = samples(timeline, 1150, 'me');

    expect(result.has('me')).toBe(false);
    expect(result.get('p2')?.x).toBeCloseTo(60);
  });

  it('keeps frames in tick order when they arrive out of order', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(2, 1100, [player('p1', 100)]));
    timeline.push(frame(1, 1000, [player('p1', 0)]));

    expect(timeline.frameCount).toBe(2);
    expect(samples(timeline, 1150).get('p1')?.x).toBeCloseTo(50);
  });

  it('replaces a frame with a duplicate tick instead of appending it', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0)]));
    timeline.push(frame(2, 1100, [player('p1', 100)]));
    timeline.push(frame(2, 1100, [player('p1', 200)]));

    expect(timeline.frameCount).toBe(2);
    expect(samples(timeline, 1200).get('p1')?.x).toBeCloseTo(200);
  });

  it('interpolates enemy positions on the same 100 ms delay', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [], [enemy(7, 0, 0, 24)]));
    timeline.push(frame(2, 1100, [], [enemy(7, 100, 10, 16)]));

    const atDelay = timeline.sampleEnemies(1100);
    const halfway = timeline.sampleEnemies(1150);

    expect(atDelay[0]?.x).toBeCloseTo(0);
    expect(halfway[0]?.x).toBeCloseTo(50);
    expect(halfway[0]?.y).toBeCloseTo(5);
    // HP and kind come from the newer frame, never interpolated.
    expect(halfway[0]?.hp).toBe(16);
    expect(halfway[0]?.kind).toBe(1);
  });

  it('draws an enemy missing from the older frame at its current position', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [], []));
    timeline.push(frame(2, 1100, [], [enemy(9, 200, 80)]));

    const result = timeline.sampleEnemies(1150);

    expect(result).toHaveLength(1);
    expect(result[0]?.x).toBeCloseTo(200);
    expect(result[0]?.y).toBeCloseTo(80);
  });

  it('removes an enemy missing from the newer frame', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [], [enemy(4, 10, 10)]));
    timeline.push(frame(2, 1100, [], []));

    expect(timeline.sampleEnemies(1150)).toEqual([]);
  });

  it('caps enemy extrapolation at 250 ms', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [], [enemy(3, 0, 0, 24)]));
    timeline.push(frame(2, 1050, [], [enemy(3, 50, 0, 24)]));

    const capped = timeline.sampleEnemies(1050 + INTERPOLATION_DELAY_MS + MAX_EXTRAPOLATION_MS);
    const farFuture = timeline.sampleEnemies(60_000);

    expect(capped[0]?.x).toBeCloseTo(300);
    expect(farFuture[0]?.x).toBeCloseTo(300);
  });

  it('drops every pre-restart frame but keeps the newest as the anchor', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0)]));
    timeline.push(frame(2, 1100, [player('p1', 500)], [enemy(1, 10, 10)]));

    timeline.reset(1150);

    expect(timeline.frameCount).toBe(1);
    expect(samples(timeline, 1150).get('p1')?.x).toBeCloseTo(500);
    expect(timeline.sampleEnemies(1150)[0]?.x).toBeCloseTo(10);
  });

  it('keeps the newest frame when the reset boundary is after every arrival', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0)]));
    // The server sends the restart snapshot just before `runRestarted`, and
    // `Game.resetRun` resets at `performance.now()` a moment after it arrived.
    timeline.push(frame(2, 1040, [player('p1', 400)], [enemy(5, 60, 70)]));

    timeline.reset(1045);

    expect(timeline.frameCount).toBe(1);
    expect(samples(timeline, 1045).get('p1')?.x).toBeCloseTo(400);
    expect(timeline.sampleEnemies(1045)[0]?.x).toBeCloseTo(60);
  });

  it('keeps frames from the reset onwards so pre-restart positions cannot bracket', () => {
    const timeline = new SnapshotTimeline();
    timeline.push(frame(1, 1000, [player('p1', 0)]));
    timeline.push(frame(2, 1200, [player('p1', 400)]));

    timeline.reset(1100);
    expect(timeline.frameCount).toBe(1);

    timeline.push(frame(3, 1250, [player('p1', 500)]));
    expect(timeline.frameCount).toBe(2);
    // With the 1000 ms frame dropped, the target clamps to the oldest kept frame.
    expect(samples(timeline, 1150).get('p1')?.x).toBeCloseTo(400);
  });
});
