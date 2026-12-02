import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NIGHT_PHASE, type SnapshotMessage } from '@emberfall/shared';

import {
  TestClient,
  asError,
  asSnapshot,
  asWelcome,
  startServer,
  type RunningServer,
} from './helpers.ts';
import { DEV_FRAME_MAX_BYTES } from '../../server/src/dev.ts';

interface DevResponse {
  type: string;
  ok: boolean;
  requestId?: string;
  output?: string;
  data?: {
    roomCode?: string;
    night?: number;
    phase?: number;
    remainingMs?: number;
    ended?: boolean;
    paused?: boolean;
    timeScale?: number;
    players?: unknown[];
    enemies?: unknown[];
    cards?: unknown[];
    entries?: Array<{ playerId: string; verb: string; ok: boolean }>;
    commands?: unknown[];
  };
  error?: string;
  message?: string;
}

function parseDevText(text: string): DevResponse | null {
  try {
    return JSON.parse(text) as DevResponse;
  } catch {
    return null;
  }
}

async function expectDevResult(promise: Promise<string>): Promise<DevResponse> {
  const parsed = parseDevText(await promise);
  if (parsed === null) {
    throw new Error('The server sent a text frame that was not dev JSON');
  }
  return parsed;
}

let harness: RunningServer;
const clients: TestClient[] = [];

async function connect(server: RunningServer = harness): Promise<TestClient> {
  const client = await TestClient.connect(server.port);
  clients.push(client);
  return client;
}

async function join(
  displayName: string,
  roomCode = '',
): Promise<{ client: TestClient; playerId: string; roomCode: string }> {
  const client = await connect();
  client.send({ type: 'join', roomCode, displayName });
  const welcome = asWelcome(await client.waitForType('welcome'));
  return { client, playerId: welcome.playerId, roomCode: welcome.roomCode };
}

async function dev(client: TestClient, command: string, requestId?: string): Promise<DevResponse> {
  client.sendText(
    JSON.stringify(
      requestId === undefined ? { type: 'dev', command } : { type: 'dev', command, requestId },
    ),
  );
  return expectDevResult(
    client.waitForText(
      (text) => requestId === undefined || parseDevText(text)?.requestId === requestId,
    ),
  );
}

async function sendDevRaw(client: TestClient, raw: string): Promise<DevResponse> {
  client.sendText(raw);
  return expectDevResult(client.waitForText(() => true));
}

/** Waits for the next snapshot that satisfies `predicate`, within `timeoutMs`. */
function snapshotMatching(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
  timeoutMs = 2000,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message) => message.type === 'snapshot' && predicate(message as SnapshotMessage),
      timeoutMs,
    )
    .then(asSnapshot);
}

beforeEach(async () => {
  harness = await startServer('server/src/index.ts', { DEV_TOOLS: '1' });
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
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
      (snapshot) => snapshot.tick !== frozen.tick,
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
});

describe('dev console production gate (AC-1)', () => {
  it('rejects a text frame when DEV_TOOLS is unset', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.sendText('{"type":"dev","command":"state"}');

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');

      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');
    } finally {
      await production.close();
    }
  });
});
