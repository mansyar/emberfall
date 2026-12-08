import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NIGHT_PHASE } from '@emberfall/shared';
import { delay } from './helpers.ts';
import {
  parseDevText,
  expectDevResult,
  startDevConsoleHarness,
  stopDevConsoleHarness,
  join,
  dev,
  snapshotMatching,
} from './dev-console-fixtures.ts';

beforeEach(async () => {
  await startDevConsoleHarness();
});

afterEach(async () => {
  await stopDevConsoleHarness();
});

describe('dev console progression (AC-3)', () => {
  it('shows a forced night to every client and acknowledges quickly', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.roomCode);

    first.client.sendText(JSON.stringify({ type: 'dev', command: 'night 4', requestId: 'night' }));
    const ack = await expectDevResult(
      first.client.waitForText((text) => parseDevText(text)?.requestId === 'night', 250),
    );
    expect(ack.ok).toBe(true);
    expect(ack.data?.night).toBe(4);
    expect(ack.data?.phase).toBe(NIGHT_PHASE.night);

    const [a, b] = await Promise.all([
      snapshotMatching(first.client, (snapshot) => snapshot.night === 4),
      snapshotMatching(second.client, (snapshot) => snapshot.night === 4),
    ]);
    expect(a.phase).toBe(NIGHT_PHASE.night);
    expect(b.phase).toBe(NIGHT_PHASE.night);
  });

  it('pauses and scales time while snapshots keep coming', async () => {
    const joined = await join('Ada');

    const paused = await dev(joined.client, 'pause on', 'pause');
    expect(paused.data?.paused).toBe(true);

    const scaled = await dev(joined.client, 'timescale 0.5', 'timescale');
    expect(scaled.data?.timeScale).toBe(0.5);

    const state = await dev(joined.client, 'state', 'state');
    expect(state.data?.paused).toBe(true);
    expect(state.data?.timeScale).toBe(0.5);
    const frozenMs = state.data?.remainingMs ?? -1;

    const frozen = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.remainingMs === frozenMs,
    );
    const later = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.tick > frozen.tick && snapshot.remainingMs === frozenMs,
    );
    expect(later.tick).toBeGreaterThan(frozen.tick);
    expect(later.remainingMs).toBe(frozenMs);
  });

  it('skips a night into dawn and forces a night back', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const skip = await dev(joined.client, 'skip', 'skip');
    expect(skip.ok).toBe(true);

    const dawn = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.dawn,
    );
    expect(dawn.ended).toBe(false);

    const night = await dev(joined.client, 'phase night', 'phase');
    expect(night.ok).toBe(true);

    // Leaving dawn auto-picks the outstanding offer; the server must push the
    // resulting loadout, not leave the client showing the pre-pick build.
    const loadout = await joined.client.waitFor(
      (message) => message.type === 'loadout' && message.cards.length > 0,
    );
    expect(loadout.type).toBe('loadout');

    const back = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.night === 2,
    );
    expect(back.night).toBe(2);
  });

  it('shortens the running timer with clock', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const result = await dev(joined.client, 'clock 1', 'clock');
    expect(result.ok).toBe(true);
    expect(result.data?.remainingMs).toBe(1000);

    const shortened = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.remainingMs <= 1000,
    );
    expect(shortened.remainingMs).toBeLessThanOrEqual(1000);
  });

  it('advances the night clock faster at 1x than at 0.25x', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const measureDrop = async (timeScale: number): Promise<number> => {
      const scaled = await dev(joined.client, `timescale ${timeScale}`, `scale-${timeScale}`);
      expect(scaled.data?.timeScale).toBe(timeScale);

      const reset = await dev(joined.client, 'clock 30', `clock-${timeScale}`);
      const start = reset.data?.remainingMs ?? -1;
      expect(start).toBe(30_000);

      await delay(700);

      const after = await dev(joined.client, 'state', `after-${timeScale}`);
      return start - (after.data?.remainingMs ?? start);
    };

    const atOne = await measureDrop(1);
    const atQuarter = await measureDrop(0.25);

    // Generous tolerances: the point is ordering, not an exact tick count.
    expect(atOne).toBeGreaterThan(300);
    expect(atQuarter).toBeLessThan(atOne * 0.6);
  });
});
