import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SHADE, SWARMLING } from '@emberfall/content';
import { MAX_HP, type ProtocolMessage, type SnapshotMessage } from '@emberfall/shared';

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

function snapshotWhere(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
  timeoutMs = 3000,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message: ProtocolMessage) => message.type === 'snapshot' && predicate(message),
      timeoutMs,
    )
    .then(asSnapshot);
}

function reportState(client: TestClient, playerId: string, x: number, y: number): void {
  client.send({
    type: 'state',
    playerId,
    x,
    y,
    aim: 0,
    vx: 0,
    vy: 0,
    hp: MAX_HP,
    downed: false,
    shield: 0,
  });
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

describe('shade snapshots', () => {
  it('reports the same enemies to both clients on the same tick (AC-1)', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);

    const secondSnapshot = await snapshotWhere(
      second.client,
      (snapshot) => snapshot.players.length === 2 && snapshot.enemies.length > 0,
    );
    const firstSnapshot = await snapshotWhere(
      first.client,
      (snapshot) => snapshot.tick === secondSnapshot.tick,
    );

    expect(secondSnapshot.enemies.length).toBeGreaterThan(0);
    expect(firstSnapshot.enemies).toEqual(secondSnapshot.enemies);
    expect(secondSnapshot.fireHp).toBe(100);
    expect(secondSnapshot.fireMaxHp).toBe(100);
    expect(secondSnapshot.ended).toBe(false);
  });

  it('stays quiet before a join, then spawns the night-one tutorial pack', async () => {
    const client = await connect();

    await expect(client.waitForType('snapshot', 300)).rejects.toThrow();

    client.send({ type: 'join', roomCode: '', displayName: 'Ada' });
    const welcome = asWelcome(await client.waitForType('welcome'));
    const snapshot = asSnapshot(await client.waitForType('snapshot'));

    expect(snapshot.roomCode).toBe(welcome.roomCode);
    expect(snapshot.night).toBe(1);
    expect(snapshot.enemies).toHaveLength(6);
    expect(snapshot.enemies.filter((enemy) => enemy.kind === SHADE.kind)).toHaveLength(1);
    expect(snapshot.enemies.filter((enemy) => enemy.kind === SWARMLING.kind)).toHaveLength(5);
    expect(snapshot.enemies.every((enemy) => enemy.hp <= SHADE.hp)).toBe(true);
    expect(snapshot.lightRadius).toBe(160);
  });

  it('keeps enemies moving after a player reports a position', async () => {
    const { client, welcome } = await join('Ada');
    reportState(client, welcome.playerId, 640, 300);

    const firstSnapshot = await snapshotWhere(client, (snapshot) => snapshot.enemies.length > 0);
    const laterSnapshot = await snapshotWhere(
      client,
      (snapshot) => snapshot.tick > firstSnapshot.tick + 4 && snapshot.enemies.length > 0,
    );

    const firstById = new Map(firstSnapshot.enemies.map((enemy) => [enemy.id, enemy]));
    const moved = laterSnapshot.enemies.some((enemy) => {
      const earlier = firstById.get(enemy.id);
      return earlier !== undefined && (earlier.x !== enemy.x || earlier.y !== enemy.y);
    });
    expect(moved).toBe(true);
  });
});
