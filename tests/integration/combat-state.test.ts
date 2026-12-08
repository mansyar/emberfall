import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BASE_MAX_HP, type ProtocolMessage, type SnapshotMessage } from '@emberfall/shared';

import { TestClient, asSnapshot, asWelcome, startServer, type RunningServer } from './helpers.ts';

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

function reportState(
  client: TestClient,
  playerId: string,
  overrides: { x?: number; y?: number; hp?: number; downed?: boolean } = {},
): void {
  client.send({
    type: 'state',
    playerId,
    x: overrides.x ?? 640,
    y: overrides.y ?? 300,
    aim: 0,
    vx: 0,
    vy: 0,
    hp: overrides.hp ?? BASE_MAX_HP,
    downed: overrides.downed ?? false,
    shield: 0,
  });
}

function snapshotWhere(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
): Promise<SnapshotMessage> {
  return client
    .waitFor((message: ProtocolMessage) => message.type === 'snapshot' && predicate(message))
    .then(asSnapshot);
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

describe('player health over the wire', () => {
  it('relays a reported HP of 60 in the next snapshot', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);
    await first.client.waitFor(
      (message) => message.type === 'snapshot' && message.players.length === 2,
    );

    reportState(second.client, second.welcome.playerId, { x: 120, y: 40, hp: 60 });

    const snapshot = await snapshotWhere(first.client, (candidate) =>
      candidate.players.some((player) => player.id === second.welcome.playerId && player.hp === 60),
    );
    const reported = snapshot.players.find((player) => player.id === second.welcome.playerId);
    expect(reported).toMatchObject({ hp: 60, downed: false, kills: 0, x: 120, y: 40 });
    expect(snapshot.fireHp).toBe(100);
    expect(snapshot.fireMaxHp).toBe(100);
    expect(snapshot.ended).toBe(false);
  });

  it('turns a downed report into 0 HP', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);
    await first.client.waitFor(
      (message) => message.type === 'snapshot' && message.players.length === 2,
    );

    reportState(second.client, second.welcome.playerId, { hp: 40, downed: true });

    const snapshot = await snapshotWhere(first.client, (candidate) => {
      const reported = candidate.players.find((player) => player.id === second.welcome.playerId);
      return reported?.downed === true;
    });
    const reported = snapshot.players.find((player) => player.id === second.welcome.playerId);
    expect(reported).toMatchObject({ hp: 0, downed: true });
  });
});

describe('server-side arena collision', () => {
  it('clamps an out-of-bounds report to the arena', async () => {
    const { client, welcome } = await join('Ada');

    reportState(client, welcome.playerId, { x: 5000, y: -500 });

    const snapshot = await snapshotWhere(client, (candidate) => {
      const player = candidate.players.find((entry) => entry.id === welcome.playerId);
      return player?.x === 1274 && player.y === 6;
    });
    const player = snapshot.players.find((entry) => entry.id === welcome.playerId);
    expect(player).toMatchObject({ x: 1274, y: 6 });
  });

  it('pushes a report from inside a wall back outside it', async () => {
    const { client, welcome } = await join('Ada');

    // Obstacle at (180, 100, 180, 60) with a 6 px body: the top face is y = 94.
    reportState(client, welcome.playerId, { x: 270, y: 130 });

    const snapshot = await snapshotWhere(client, (candidate) => {
      const player = candidate.players.find((entry) => entry.id === welcome.playerId);
      return player?.x === 270 && player.y === 94;
    });
    const player = snapshot.players.find((entry) => entry.id === welcome.playerId);
    expect(player).toMatchObject({ x: 270, y: 94 });
  });
});

describe('fire and room end', () => {
  it('starts with a full fire and the room running', async () => {
    const { client } = await join('Ada');

    const snapshot = asSnapshot(await client.waitForType('snapshot'));

    expect(snapshot.fireHp).toBe(100);
    expect(snapshot.fireMaxHp).toBe(100);
    expect(snapshot.ended).toBe(false);
    expect(snapshot.players[0]).toMatchObject({ hp: BASE_MAX_HP, downed: false, kills: 0 });
  });

  it('ends once when every player is downed and stays ended', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);
    await first.client.waitFor(
      (message) => message.type === 'snapshot' && message.players.length === 2,
    );

    reportState(first.client, first.welcome.playerId, { downed: true });
    reportState(second.client, second.welcome.playerId, { downed: true });

    const ended = await snapshotWhere(
      first.client,
      (candidate) => candidate.ended && candidate.players.every((player) => player.downed),
    );
    expect(ended.fireHp).toBe(100);
    expect(ended.ended).toBe(true);

    const later = await snapshotWhere(first.client, (candidate) => candidate.tick > ended.tick);
    expect(later.ended).toBe(true);
  });
});
