/**
 * Solo pause over real sockets (FR-5/FR-6, AC-6/7/8): the server accepts a
 * pause only with exactly one active player, sim timers freeze while
 * snapshots keep flowing with `paused`, a second active player auto-unpauses,
 * a rejoin into a still-solo paused room stays paused, and co-op pause
 * requests are refused without freezing the sim.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ProtocolMessage, SnapshotMessage, WelcomeMessage } from '@emberfall/shared';

import {
  TestClient,
  asError,
  asSnapshot,
  asWelcome,
  delay,
  startServer,
  type RunningServer,
} from './helpers.ts';

const clients: TestClient[] = [];
let harness: RunningServer;

async function connect(): Promise<TestClient> {
  const client = await TestClient.connect(harness.port);
  clients.push(client);
  return client;
}

async function join(
  displayName: string,
  roomCode = '',
  token?: string,
): Promise<{ readonly client: TestClient; readonly welcome: WelcomeMessage }> {
  const client = await connect();
  client.send({ type: 'join', roomCode, displayName, ...(token === undefined ? {} : { token }) });
  return { client, welcome: asWelcome(await client.waitForType('welcome')) };
}

function snapshotWhere(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
  timeoutMs?: number,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message: ProtocolMessage) => message.type === 'snapshot' && predicate(message),
      timeoutMs,
    )
    .then(asSnapshot);
}

beforeEach(async () => {
  harness = await startServer('server/src/index.ts', {});
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
});

describe('solo pause gate (FR-5/FR-6, AC-6/7/8/13)', () => {
  it('freezes sim timers while snapshots continue with paused set', async () => {
    const solo = await join('Solo');
    await snapshotWhere(solo.client, () => true);

    solo.client.send({ type: 'pause', paused: true });
    const first = await snapshotWhere(solo.client, (snapshot) => snapshot.paused === true);
    expect(first.paused).toBe(true);

    const later = await snapshotWhere(
      solo.client,
      (snapshot) => snapshot.paused === true && snapshot.serverTimeMs > first.serverTimeMs,
    );
    expect(later.remainingMs).toBe(first.remainingMs);

    solo.client.send({ type: 'pause', paused: false });
    const resumed = await snapshotWhere(
      solo.client,
      (snapshot) => snapshot.paused !== true && snapshot.remainingMs < later.remainingMs,
    );
    expect(resumed.paused).toBeUndefined();
  });

  it('refuses a co-op pause and never freezes the sim', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    await snapshotWhere(ada.client, (snapshot) => snapshot.players.length === 2);

    ada.client.send({ type: 'pause', paused: true });
    const error = asError(await ada.client.waitForType('error'));
    expect(error.code).toBe('invalid_phase');

    const first = await snapshotWhere(
      bo.client,
      (snapshot) => snapshot.paused !== true && snapshot.players.length === 2,
    );
    const later = await snapshotWhere(
      bo.client,
      (snapshot) => snapshot.serverTimeMs > first.serverTimeMs && snapshot.paused !== true,
    );
    expect(later.remainingMs).toBeLessThan(first.remainingMs);
  });

  it('auto-unpauses when a second player joins the paused solo room', async () => {
    const solo = await join('Solo');
    solo.client.send({ type: 'pause', paused: true });
    await snapshotWhere(solo.client, (snapshot) => snapshot.paused === true);

    const second = await join('Second', solo.welcome.roomCode);
    const resumed = await snapshotWhere(
      second.client,
      (snapshot) => snapshot.players.length === 2 && snapshot.paused !== true,
    );
    expect(resumed.paused).toBeUndefined();
  });

  it('stays paused across a disconnect and a still-solo rejoin', async () => {
    const solo = await join('Solo');
    const token = solo.welcome.token;
    expect(token).toBeTruthy();

    solo.client.send({ type: 'pause', paused: true });
    const paused = await snapshotWhere(solo.client, (snapshot) => snapshot.paused === true);

    solo.client.close();
    await delay(300);

    const rejoined = await join('Solo', solo.welcome.roomCode, token);
    const after = await snapshotWhere(rejoined.client, (snapshot) => snapshot.paused === true);
    expect(after.paused).toBe(true);
    expect(after.remainingMs).toBe(paused.remainingMs);
  });
});
