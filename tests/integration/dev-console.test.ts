import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NIGHT_PHASE } from '@emberfall/shared';

import { TestClient, asError, asWelcome, startServer, type RunningServer } from './helpers.ts';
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
