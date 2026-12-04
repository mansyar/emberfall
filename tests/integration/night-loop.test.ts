import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LIGHT } from '@emberfall/content';
import { NIGHT_PHASE, type ProtocolMessage, type SnapshotMessage } from '@emberfall/shared';

import {
  FRAME_TIMEOUT_MS,
  TestClient,
  asSnapshot,
  asWelcome,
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

async function join(displayName: string, roomCode = '') {
  const client = await connect();
  client.send({ type: 'join', roomCode, displayName });
  const welcome = asWelcome(await client.waitForType('welcome'));
  return { client, welcome };
}

function snapshotWhere(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
  timeoutMs = FRAME_TIMEOUT_MS,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message: ProtocolMessage) => message.type === 'snapshot' && predicate(message),
      timeoutMs,
    )
    .then(asSnapshot);
}

beforeEach(async () => {
  harness = await startServer('tests/integration/night-entry.ts');
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
});

describe('night loop (AC-1)', () => {
  it('shows both clients the same night and dawn transition', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);
    expect(second.welcome.roomCode).toBe(first.welcome.roomCode);

    const [firstNight, secondNight] = await Promise.all([
      snapshotWhere(first.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night),
      snapshotWhere(second.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night),
    ]);
    expect(firstNight.night).toBe(secondNight.night);
    expect(firstNight.phase).toBe(secondNight.phase);
    expect(Math.abs(firstNight.remainingMs - secondNight.remainingMs)).toBeLessThanOrEqual(1000);

    const [firstDawn, secondDawn] = await Promise.all([
      snapshotWhere(first.client, (snapshot) => snapshot.phase === NIGHT_PHASE.dawn),
      snapshotWhere(second.client, (snapshot) => snapshot.phase === NIGHT_PHASE.dawn),
    ]);

    expect(firstDawn.night).toBe(1);
    expect(secondDawn.night).toBe(1);
    expect(firstDawn.enemies).toEqual([]);
    expect(secondDawn.enemies).toEqual([]);
    expect(firstDawn.projectiles).toEqual([]);
    expect(secondDawn.projectiles).toEqual([]);
    expect(Math.abs(firstDawn.remainingMs - secondDawn.remainingMs)).toBeLessThanOrEqual(1000);
    expect(firstDawn.fireHp).toBe(firstDawn.fireMaxHp);

    const [firstNext, secondNext] = await Promise.all([
      snapshotWhere(
        first.client,
        (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.night === 2,
      ),
      snapshotWhere(
        second.client,
        (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.night === 2,
      ),
    ]);

    expect(firstNext.night).toBe(secondNext.night);
    expect(Math.abs(firstNext.remainingMs - secondNext.remainingMs)).toBeLessThanOrEqual(1000);
    expect(firstNext.lightRadius).toBe(LIGHT.baseRadiusPx - LIGHT.shrinkPerNightPx);
  });
});
