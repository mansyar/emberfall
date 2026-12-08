import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NIGHT_PHASE } from '@emberfall/shared';
import { DEV_FRAME_MAX_BYTES } from '../../server/src/dev.ts';
import { EMPTY_ROOM_TTL_MS } from '../../server/src/rooms.ts';
import {
  startDevConsoleHarness,
  stopDevConsoleHarness,
  connect,
  join,
  dev,
  sendDevRaw,
  sweepRooms,
  waitForNoPlayers,
} from './dev-console-fixtures.ts';

beforeEach(async () => {
  await startDevConsoleHarness();
});

afterEach(async () => {
  await stopDevConsoleHarness();
});

describe('dev console inspection (AC-2, AC-9)', () => {
  it('answers state with the room truth for a joined player', async () => {
    const joined = await join('Ada');

    const response = await dev(joined.client, 'state');

    expect(response.type).toBe('devResult');
    expect(response.ok).toBe(true);
    expect(response.data?.roomCode).toBe(joined.roomCode);
    expect(response.data?.night).toBe(1);
    expect(response.data?.phase).toBe(NIGHT_PHASE.night);
    expect(response.data?.players).toHaveLength(1);
  });

  it('implements every inspection verb', async () => {
    const joined = await join('Ada');

    for (const verb of ['help', 'players', 'enemies', 'cards', 'loadout', 'log']) {
      const response = await dev(joined.client, verb, verb);
      expect(response.ok, verb).toBe(true);
      expect(response.data, verb).toBeDefined();
    }
  });

  it('attributes commands from two clients in the log', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.roomCode);

    await dev(first.client, 'state', 'first');
    await dev(second.client, 'state', 'second');

    const response = await dev(first.client, 'log', 'log');
    expect(response.ok).toBe(true);
    const entries = response.data?.entries ?? [];
    expect(
      entries.some((entry) => entry.playerId === first.playerId && entry.verb === 'state'),
    ).toBe(true);
    expect(
      entries.some((entry) => entry.playerId === second.playerId && entry.verb === 'state'),
    ).toBe(true);
  });

  it('keeps each room log isolated', async () => {
    const first = await join('Ada');
    const second = await join('Bo');
    expect(second.roomCode).not.toBe(first.roomCode);

    await dev(first.client, 'state', 'first');
    const otherLog = await dev(second.client, 'log', 'other');
    expect(otherLog.ok).toBe(true);
    const otherEntries = otherLog.data?.entries ?? [];
    expect(otherEntries.some((entry) => entry.playerId === first.playerId)).toBe(false);

    const ownLog = await dev(first.client, 'log', 'own');
    expect(ownLog.ok).toBe(true);
    expect(
      (ownLog.data?.entries ?? []).some(
        (entry) => entry.playerId === first.playerId && entry.verb === 'state',
      ),
    ).toBe(true);
  });

  it('rejects an unjoined sender', async () => {
    const client = await connect();

    const response = await dev(client, 'state', 'unjoined');

    expect(response.ok).toBe(false);
    expect(response.error).toBe('not_joined');
    expect(response.requestId).toBe('unjoined');
  });

  it('reports malformed, unknown, and oversized commands without stopping the tick', async () => {
    const joined = await join('Ada');

    const malformed = await sendDevRaw(joined.client, '{');
    expect(malformed.ok).toBe(false);
    expect(malformed.error).toBe('invalid_json');

    const unknown = await dev(joined.client, 'bogus', 'unknown');
    expect(unknown.ok).toBe(false);
    expect(unknown.error).toBe('unknown_command');

    const oversized = await sendDevRaw(
      joined.client,
      JSON.stringify({ type: 'dev', command: 'x'.repeat(DEV_FRAME_MAX_BYTES) }),
    );
    expect(oversized.ok).toBe(false);
    expect(oversized.error).toBe('too_large');

    const state = await dev(joined.client, 'state', 'after');
    expect(state.ok).toBe(true);
    expect(state.data?.players).toHaveLength(1);
  });
});

describe('dev log cleanup (FR-5, AC-5)', () => {
  it('drops the dev log of a swept empty room and ignores rooms without one', async () => {
    const joined = await join('Ada');
    await dev(joined.client, 'state', 'seed');
    const before = await dev(joined.client, 'log', 'before');
    expect(before.ok).toBe(true);
    expect(before.data?.entries?.some((entry) => entry.playerId === joined.playerId)).toBe(true);

    const plain = await join('Bo');
    expect(plain.roomCode).not.toBe(joined.roomCode);

    joined.client.close();
    plain.client.close();
    await Promise.all([joined.client.closed(), plain.client.closed()]);
    await waitForNoPlayers();

    const nowMs = Date.now();
    const live = await sweepRooms(nowMs, joined.roomCode);
    expect(live.swept).toEqual([]);
    expect(live.hasDevLog).toBe(true);

    const plainLive = await sweepRooms(nowMs, plain.roomCode);
    expect(plainLive.swept).toEqual([]);
    expect(plainLive.hasDevLog).toBe(false);

    const expiredMs = nowMs + EMPTY_ROOM_TTL_MS + 1000;
    const swept = await sweepRooms(expiredMs, joined.roomCode);
    expect(swept.swept).toContain(joined.roomCode);
    expect(swept.hasDevLog).toBe(false);

    // The same sweep is safe for a room that never had a dev log, and a second
    // sweep has no rooms left to remove.
    const again = await sweepRooms(expiredMs, plain.roomCode);
    expect(again.swept).toEqual([]);
    expect(again.hasDevLog).toBe(false);
  });
});
