import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  MAX_PLAYERS,
  MESSAGE_TAG,
  PROTOCOL_VERSION,
  type ProtocolMessage,
} from '@emberfall/shared';

import {
  TestClient,
  asError,
  asPong,
  asSnapshot,
  asWelcome,
  delay,
  startServer,
  type RunningServer,
} from './helpers.ts';

/** Room codes exclude I, O, 0, and 1. */
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}$/;

/** Builds a state frame whose floats bypass the encoder's validation. */
function rawStateFrame(playerId: string, x: number): Uint8Array {
  const id = new TextEncoder().encode(playerId);
  const body = new Uint8Array(2 + 2 + id.byteLength + 20);
  const view = new DataView(body.buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, MESSAGE_TAG.state);
  view.setUint16(2, id.byteLength, true);
  body.set(id, 4);

  let offset = 4 + id.byteLength;
  for (const value of [x, 0, 0, 0, 0]) {
    view.setFloat32(offset, value, true);
    offset += 4;
  }

  const frame = new Uint8Array(4 + body.byteLength);
  new DataView(frame.buffer).setUint32(0, body.byteLength, true);
  frame.set(body, 4);
  return frame;
}

let harness: RunningServer;
const clients: TestClient[] = [];

async function connect(): Promise<TestClient> {
  const client = await TestClient.connect(harness.port);
  clients.push(client);
  return client;
}

async function join(displayName: string, roomCode = '') {
  const client = await connect();
  client.send({ type: 'join', roomCode, displayName });
  const welcome = asWelcome(await client.waitForType('welcome'));
  return { client, welcome };
}

interface HealthCounts {
  readonly rooms: number;
  readonly players: number;
}

function toHealthCounts(value: unknown): HealthCounts {
  if (typeof value !== 'object' || value === null) {
    throw new Error('/health did not return an object');
  }
  const rooms = Reflect.get(value, 'rooms');
  const players = Reflect.get(value, 'players');
  if (typeof rooms !== 'number' || typeof players !== 'number') {
    throw new Error('/health is missing its room and player counts');
  }
  return { rooms, players };
}

async function readHealth(): Promise<HealthCounts> {
  const response = await fetch(`${harness.origin}/health`);
  expect(response.status).toBe(200);
  return toHealthCounts(await response.json());
}

/** Polls because a socket close reaches the server a moment after the client. */
async function waitForHealth(expected: HealthCounts): Promise<HealthCounts> {
  const deadline = Date.now() + 2000;
  let last: HealthCounts = { rooms: -1, players: -1 };

  while (Date.now() < deadline) {
    last = await readHealth();
    if (last.rooms === expected.rooms && last.players === expected.players) {
      return last;
    }
    await delay(25);
  }

  expect(last).toEqual(expected);
  return last;
}

/** Matches a snapshot whose roster has exactly `size` players. */
function rosterOfSize(size: number): (message: ProtocolMessage) => boolean {
  return (message) => message.type === 'snapshot' && message.players.length === size;
}

beforeEach(async () => {
  harness = await startServer();
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
});

describe('health and static routes', () => {
  it('serves /health as JSON with empty counts', async () => {
    const response = await fetch(`${harness.origin}/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');

    const body = await response.json();
    expect(body).toMatchObject({ status: 'ok', rooms: 0, players: 0 });
    expect(body).toHaveProperty('uptimeSeconds');
  });

  it('serves the Emberfall root page', async () => {
    const response = await fetch(`${harness.origin}/`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Emberfall');
  });

  it('returns 404 for an unknown path', async () => {
    const response = await fetch(`${harness.origin}/nope`);
    expect(response.status).toBe(404);
  });

  it('rejects a plain GET to /ws', async () => {
    const response = await fetch(`${harness.origin}/ws`);
    expect(response.status).toBe(426);
  });

  it('counts live rooms and players', async () => {
    await join('Ada');
    expect(await readHealth()).toMatchObject({ rooms: 1, players: 1 });
  });
});

describe('creating and joining rooms', () => {
  it('creates a room with a generated code and welcomes the creator', async () => {
    const { welcome } = await join('Ada');

    expect(welcome.roomCode).toMatch(ROOM_CODE_PATTERN);
    expect(welcome.playerId).toHaveLength(36);
    expect(welcome.roster).toEqual([{ id: welcome.playerId, displayName: 'Ada', isHost: true }]);
  });

  it('sends a snapshot to the creator immediately', async () => {
    const { client, welcome } = await join('Ada');

    const snapshot = asSnapshot(await client.waitForType('snapshot'));
    expect(snapshot.roomCode).toBe(welcome.roomCode);
    expect(snapshot.players.map((player) => player.id)).toEqual([welcome.playerId]);
    expect(snapshot.players[0]?.name).toBe('Ada');
  });

  it('trims the display name', async () => {
    const { welcome } = await join('  Ada  ');
    expect(welcome.roster[0]?.displayName).toBe('Ada');
  });

  it('joins an existing room case-insensitively and lists both players', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode.toLowerCase());

    expect(second.welcome.roomCode).toBe(first.welcome.roomCode);
    expect(second.welcome.roster.map((entry) => entry.displayName)).toEqual(['Ada', 'Bo']);

    const snapshot = asSnapshot(await first.client.waitFor(rosterOfSize(2)));
    expect(snapshot.players.map((player) => player.name)).toEqual(['Ada', 'Bo']);
  });

  it('allows duplicate display names', async () => {
    const first = await join('Ada');
    const second = await join('Ada', first.welcome.roomCode);

    expect(second.welcome.roster.map((entry) => entry.displayName)).toEqual(['Ada', 'Ada']);
    expect(second.welcome.playerId).not.toBe(first.welcome.playerId);
  });

  it('keeps rooms isolated', async () => {
    const first = await join('Ada');
    const other = await join('Bo');
    const cy = await join('Cy', first.welcome.roomCode);

    const shared = asSnapshot(await cy.client.waitFor(rosterOfSize(2)));

    const afterJoin = asSnapshot(
      await other.client.waitFor(
        (message) => message.type === 'snapshot' && message.tick >= shared.tick,
      ),
    );
    expect(afterJoin.roomCode).toBe(other.welcome.roomCode);
    expect(afterJoin.players.map((player) => player.name)).toEqual(['Bo']);
  });

  it('rejects an unknown room code', async () => {
    const client = await connect();
    client.send({ type: 'join', roomCode: 'ZZZZ', displayName: 'Ada' });

    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('room_not_found');
    expect(await readHealth()).toMatchObject({ rooms: 0, players: 0 });
  });

  it('rejects invalid join payloads', async () => {
    const cases = [
      { roomCode: '', displayName: '' },
      { roomCode: '', displayName: '   ' },
      { roomCode: '', displayName: 'x'.repeat(17) },
      { roomCode: 'ABC', displayName: 'Ada' },
      { roomCode: 'ABCDE', displayName: 'Ada' },
    ];

    for (const payload of cases) {
      const client = await connect();
      client.send({ type: 'join', ...payload });
      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('invalid_join');
    }

    expect(await readHealth()).toMatchObject({ rooms: 0, players: 0 });
  });

  it('rejects a second join on the same connection', async () => {
    const { client } = await join('Ada');
    client.send({ type: 'join', roomCode: '', displayName: 'Ada again' });

    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('invalid_message');
  });

  it('rejects a fifth player with room_full', async () => {
    const first = await join('Ada');
    const roomCode = first.welcome.roomCode;

    for (let index = 2; index <= MAX_PLAYERS; index += 1) {
      await join(`Player ${index}`, roomCode);
    }

    const fifth = await connect();
    fifth.send({ type: 'join', roomCode, displayName: 'Fifth' });
    const error = asError(await fifth.waitForType('error'));
    expect(error.code).toBe('room_full');

    expect(await readHealth()).toMatchObject({ rooms: 1, players: MAX_PLAYERS });
  });
});

describe('difficulty presets', () => {
  it('creates a room locked to the creator preset on welcome and snapshot', async () => {
    const client = await connect();
    client.send({ type: 'join', roomCode: '', displayName: 'Ada', preset: 'ember' });

    const welcome = asWelcome(await client.waitForType('welcome'));
    expect(welcome.preset).toBe('ember');

    const snapshot = asSnapshot(await client.waitForType('snapshot'));
    expect(snapshot.preset).toBe('ember');
    expect(snapshot.fireMaxHp).toBe(150);
  });

  it('defaults a create with no preset to Blaze', async () => {
    const { welcome } = await join('Ada');

    expect(welcome.preset).toBe('blaze');
  });

  it('ignores a preset sent when joining by code', async () => {
    const creator = await connect();
    creator.send({ type: 'join', roomCode: '', displayName: 'Ada', preset: 'inferno' });
    const created = asWelcome(await creator.waitForType('welcome'));
    expect(created.preset).toBe('inferno');

    const guest = await connect();
    guest.send({
      type: 'join',
      roomCode: created.roomCode,
      displayName: 'Bo',
      preset: 'ember',
    });
    const welcomed = asWelcome(await guest.waitForType('welcome'));
    expect(welcomed.preset).toBe('inferno');

    const snapshot = asSnapshot(await guest.waitForType('snapshot'));
    expect(snapshot.preset).toBe('inferno');
    expect(snapshot.fireMaxHp).toBe(75);
  });

  it('rejects an unknown preset byte and creates no room', async () => {
    const writer = (value: string) => {
      const encoded = new TextEncoder().encode(value);
      return [encoded.length & 0xff, encoded.length >> 8, ...encoded];
    };
    const body = new Uint8Array([
      PROTOCOL_VERSION,
      MESSAGE_TAG.join,
      ...writer(''),
      ...writer('Ada'),
      ...writer(''),
      9,
    ]);
    const frame = new Uint8Array(4 + body.byteLength);
    new DataView(frame.buffer).setUint32(0, body.byteLength, true);
    frame.set(body, 4);

    const client = await connect();
    client.sendRaw(frame);
    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('invalid_payload');
    expect(await readHealth()).toMatchObject({ rooms: 0, players: 0 });
  });
});

describe('leaving a room', () => {
  it('broadcasts a smaller roster when a player disconnects', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);

    await first.client.waitFor(rosterOfSize(2));
    second.client.close();

    const snapshot = asSnapshot(await first.client.waitFor(rosterOfSize(1)));
    expect(snapshot.players.map((player) => player.id)).toEqual([first.welcome.playerId]);
  });

  it('keeps the room joinable after the last player leaves', async () => {
    const first = await join('Ada');
    const roomCode = first.welcome.roomCode;

    first.client.close();
    await waitForHealth({ rooms: 1, players: 0 });

    const rejoin = await join('Bo', roomCode);
    expect(rejoin.welcome.roomCode).toBe(roomCode);
    // The dropped seat is held away (not blocking joins), so the welcome
    // roster lists it flagged away beside the new joiner.
    expect(rejoin.welcome.roster.map((entry) => entry.displayName)).toEqual(['Ada', 'Bo']);
    expect(rejoin.welcome.roster.find((entry) => entry.displayName === 'Ada')?.away).toBe(true);
  });
});

describe('client state', () => {
  it('relays the last reported position in snapshots', async () => {
    const { client, welcome } = await join('Ada');

    client.send({
      type: 'state',
      playerId: welcome.playerId,
      x: 120.5,
      y: 240.25,
      aim: 1.25,
      vx: 150,
      vy: 0,
      hp: 100,
      downed: false,
      shield: 0,
    });

    const snapshot = asSnapshot(
      await client.waitFor(
        (message) =>
          message.type === 'snapshot' &&
          message.players.some((player) => player.x === 120.5 && player.y === 240.25),
      ),
    );
    expect(snapshot.players[0]?.aim).toBeCloseTo(1.25, 5);
  });

  it('rejects state before a join', async () => {
    const client = await connect();
    client.send({
      type: 'state',
      playerId: 'nobody',
      x: 1,
      y: 2,
      aim: 0,
      vx: 0,
      vy: 0,
      hp: 100,
      downed: false,
      shield: 0,
    });

    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('invalid_message');
  });

  it('ignores state sent under another player id', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);
    const before = asSnapshot(
      await first.client.waitFor(
        (message) => message.type === 'snapshot' && message.players.length === 2,
      ),
    );

    second.client.send({
      type: 'state',
      playerId: first.welcome.playerId,
      x: 999,
      y: 999,
      aim: 0,
      vx: 0,
      vy: 0,
      hp: 100,
      downed: false,
      shield: 0,
    });

    const after = asSnapshot(
      await first.client.waitFor(
        (message) => message.type === 'snapshot' && message.tick > before.tick,
      ),
    );
    const forged = after.players.find((player) => player.id === first.welcome.playerId);
    expect(forged?.x).toBe(0);
  });
});

describe('the 20 Hz tick', () => {
  it('advances the tick and broadcasts to every player', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);

    const shared = asSnapshot(await first.client.waitFor(rosterOfSize(2)));
    const forSecond = asSnapshot(await second.client.waitFor(rosterOfSize(2)));
    expect(forSecond.tick).toBeGreaterThanOrEqual(shared.tick);
    expect(forSecond.roomCode).toBe(first.welcome.roomCode);

    const later = asSnapshot(
      await first.client.waitFor(
        (message) => message.type === 'snapshot' && message.tick > shared.tick,
      ),
    );
    expect(later.players).toHaveLength(2);
  });

  it('broadcasts roughly twenty snapshots a second', async () => {
    const { client } = await join('Ada');
    const ticks: number[] = [];
    const deadline = Date.now() + 400;

    while (Date.now() < deadline) {
      ticks.push(asSnapshot(await client.waitForType('snapshot')).tick);
    }

    expect(ticks.length).toBeGreaterThanOrEqual(6);
    expect(ticks.length).toBeLessThanOrEqual(12);
    for (let index = 1; index < ticks.length; index += 1) {
      expect(ticks[index]).toBeGreaterThan(ticks[index - 1] ?? 0);
    }
  });

  it('rejects a non-finite state frame and keeps broadcasting', async () => {
    const { client, welcome } = await join('Ada');
    const before = asSnapshot(await client.waitForType('snapshot'));

    client.sendRaw(rawStateFrame(welcome.playerId, Number.NaN));
    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('invalid_payload');

    const after = asSnapshot(await client.waitForType('snapshot'));
    expect(after.tick).toBeGreaterThan(before.tick);
    for (const player of after.players) {
      expect(Number.isFinite(player.x)).toBe(true);
      expect(Number.isFinite(player.y)).toBe(true);
      expect(Number.isFinite(player.aim)).toBe(true);
    }
  });

  it('answers ping with the same nonce', async () => {
    const client = await connect();
    client.send({ type: 'ping', nonce: 42 });

    const pong = asPong(await client.waitForType('pong'));
    expect(pong.nonce).toBe(42);
  });
});

describe('protocol safety', () => {
  it('rejects an undecodable frame and keeps the socket open', async () => {
    const client = await connect();
    client.sendRaw(new Uint8Array([1, 2, 3]));

    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('truncated');

    client.send({ type: 'ping', nonce: 7 });
    expect(asPong(await client.waitForType('pong')).nonce).toBe(7);
  });

  it('answers a v2 frame with version_mismatch, then a v3 client still joins and syncs', async () => {
    const client = await connect();
    const body = new Uint8Array([2, MESSAGE_TAG.join]);
    const frame = new Uint8Array(4 + body.byteLength);
    new DataView(frame.buffer).setUint32(0, body.byteLength, true);
    frame.set(body, 4);

    client.sendRaw(frame);
    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('version_mismatch');

    client.send({ type: 'join', roomCode: '', displayName: 'Ada' });
    const welcome = asWelcome(await client.waitForType('welcome'));
    expect(welcome.playerId).not.toBe('');

    const snapshot = asSnapshot(await client.waitForType('snapshot'));
    expect(snapshot.tick).toBeGreaterThanOrEqual(0);
    expect(snapshot.players.some((player) => player.id === welcome.playerId)).toBe(true);
  });

  it('rejects a text frame', async () => {
    const client = await connect();
    client.sendText('{"type":"ping"}');

    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('protocol_error');
  });

  it('rejects a server-only message from a client', async () => {
    const client = await connect();
    client.sendUnchecked({ type: 'welcome', playerId: 'p1', roomCode: 'ABCD', roster: [] });

    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('invalid_message');
  });
});
