import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAMPSITE } from '@emberfall/content';
import { MAX_HP, NIGHT_PHASE, type ProtocolMessage, type SnapshotMessage } from '@emberfall/shared';

import {
  TestClient,
  asError,
  asSnapshot,
  asWelcome,
  delay,
  startServer,
  type RunningServer,
} from './helpers.ts';

let harness: RunningServer;
const clients: TestClient[] = [];

async function connect(): Promise<TestClient> {
  const client = await TestClient.connect(harness.port);
  clients.push(client);
  return client;
}

async function join() {
  const client = await connect();
  client.send({ type: 'join', roomCode: '', displayName: 'Ada' });
  return { client, welcome: asWelcome(await client.waitForType('welcome')) };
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
  });
}

function snapshotWhere(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
  timeoutMs = 4000,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message: ProtocolMessage) => message.type === 'snapshot' && predicate(message),
      timeoutMs,
    )
    .then(asSnapshot);
}

beforeEach(async () => {
  harness = await startServer('tests/integration/stoke-entry.ts');
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
});

describe('stoke channel', () => {
  it('credits a real socket stop into the next snapshot', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x, CAMPSITE.fire.y);

    client.send({ type: 'stoke', phase: 'start', charge: 0 });
    await delay(150);
    client.send({ type: 'stoke', phase: 'stop', charge: 100 });

    const charged = await snapshotWhere(client, (snapshot) => snapshot.flareCharge > 0);
    expect(charged.flareCharge).toBeGreaterThan(0);
    expect(charged.flareCharge).toBeLessThanOrEqual(100);
  });

  it('does not credit a duplicate stop and echoes the credited charge', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x, CAMPSITE.fire.y);

    client.send({ type: 'stoke', phase: 'start', charge: 0 });
    await delay(120);
    client.send({ type: 'stoke', phase: 'stop', charge: 100 });

    const charged = await snapshotWhere(client, (snapshot) => snapshot.flareCharge > 0);
    const credited = charged.flareCharge;
    expect(credited).toBeGreaterThan(0);
    expect(credited).toBeLessThanOrEqual(100);

    client.send({ type: 'stoke', phase: 'stop', charge: 100 });
    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('invalid_message');

    const afterDuplicate = await snapshotWhere(
      client,
      (snapshot) => snapshot.flareCharge === credited,
    );
    expect(afterDuplicate.flareCharge).toBe(credited);
  });

  it('refuses a start reported outside the fire range', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x + 200, CAMPSITE.fire.y);

    client.send({ type: 'stoke', phase: 'start', charge: 0 });

    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('out_of_range');
  });

  it('spends the charge exactly once at dawn', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x, CAMPSITE.fire.y);

    client.send({ type: 'stoke', phase: 'start', charge: 0 });
    await delay(120);
    client.send({ type: 'stoke', phase: 'stop', charge: 100 });

    const flare = await client.waitForType('flareFired', 4000);
    expect(flare.type).toBe('flareFired');
    if (flare.type !== 'flareFired') {
      throw new Error('expected a flareFired frame');
    }
    expect(flare.charge).toBeGreaterThan(0);
    expect(flare.tier).toBeGreaterThanOrEqual(0);
    expect(flare.tier).toBeLessThanOrEqual(2);
    expect(flare.cleared).toBeGreaterThanOrEqual(0);
    expect(flare.emberHeal).toBeGreaterThanOrEqual(0);

    const afterFlare = await snapshotWhere(
      client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.dawn && snapshot.flareCharge === 0,
    );
    expect(afterFlare.flareCharge).toBe(0);

    await expect(client.waitForType('flareFired', 150)).rejects.toThrow();
  });
});
