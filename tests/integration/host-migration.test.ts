/**
 * Host migration over real sockets: the creator starts as host, leaving or
 * window expiry promotes the earliest-joined remaining seat-holder, a drop
 * inside the reconnect window keeps the host, and a former host never
 * reclaims the role (FR-1..FR-5, FR-7; AC-1..AC-4, AC-6).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ProtocolMessage, SnapshotMessage, WelcomeMessage } from '@emberfall/shared';

import { parseDevText } from './dev-console-fixtures.ts';
import {
  TestClient,
  asError,
  asSnapshot,
  asWelcome,
  startServer,
  type RunningServer,
} from './helpers.ts';

const SHORT_WINDOW_ENTRY = 'tests/integration/reconnect-entry.ts';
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
): Promise<SnapshotMessage> {
  return client
    .waitFor((message: ProtocolMessage) => message.type === 'snapshot' && predicate(message))
    .then(asSnapshot);
}

function playerIn(snapshot: SnapshotMessage, playerId: string) {
  return snapshot.players.find((player) => player.id === playerId);
}

function hostIds(snapshot: SnapshotMessage): string[] {
  return snapshot.players.filter((player) => player.isHost === true).map((player) => player.id);
}

async function dev(client: TestClient, command: string): Promise<void> {
  client.sendText(JSON.stringify({ type: 'dev', command }));
  const response = parseDevText(await client.waitForText((text) => text.includes('"devResult"')));
  expect(response?.ok).toBe(true);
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

describe('host identity and promotion (FR-1..FR-5, FR-7)', () => {
  it('makes the creator the initial host and the only one', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;

    const snapshot = await snapshotWhere(
      bo.client,
      (candidate) => playerIn(candidate, adaId) !== undefined && candidate.players.length === 2,
    );
    expect(hostIds(snapshot)).toEqual([adaId]);
    expect(playerIn(snapshot, bo.welcome.playerId)?.isHost).toBeFalsy();
  });

  it('promotes the earliest-joined remaining player when the host leaves', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const cid = await join('Cid', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;
    const boId = bo.welcome.playerId;

    await snapshotWhere(
      cid.client,
      (candidate) => candidate.players.length === 3 && hostIds(candidate).length === 1,
    );

    ada.client.send({ type: 'leave' });
    await expect(ada.client.closed()).resolves.toBeUndefined();

    const promoted = await snapshotWhere(
      bo.client,
      (candidate) => playerIn(candidate, adaId) === undefined && hostIds(candidate).length === 1,
    );
    expect(hostIds(promoted)).toEqual([boId]);
    expect(playerIn(promoted, cid.welcome.playerId)?.isHost).toBeFalsy();
  });

  it('keeps the host across a disconnect inside the window and restores them on rejoin', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;
    const boId = bo.welcome.playerId;

    await snapshotWhere(
      bo.client,
      (candidate) => candidate.players.length === 2 && hostIds(candidate).length === 1,
    );

    ada.client.close();
    const away = await snapshotWhere(bo.client, (candidate) =>
      (candidate.away ?? []).some((entry) => entry.id === adaId),
    );
    // Inside the window the seat is held: Bo is not promoted.
    expect(playerIn(away, boId)?.isHost).toBeFalsy();

    const rejoined = await join('Ada', ada.welcome.roomCode, ada.welcome.token);
    expect(rejoined.welcome.playerId).toBe(adaId);

    const restored = await snapshotWhere(
      rejoined.client,
      (candidate) => playerIn(candidate, adaId) !== undefined,
    );
    expect(hostIds(restored)).toEqual([adaId]);
  });

  it('promotes on window expiry and never lets the former host reclaim', async () => {
    await harness.close();
    harness = await startServer(SHORT_WINDOW_ENTRY, { DEV_TOOLS: '1' });

    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;
    const boId = bo.welcome.playerId;

    await snapshotWhere(
      bo.client,
      (candidate) => candidate.players.length === 2 && hostIds(candidate).length === 1,
    );

    ada.client.close();
    await snapshotWhere(bo.client, (candidate) =>
      (candidate.away ?? []).some((entry) => entry.id === adaId),
    );

    const promoted = await snapshotWhere(
      bo.client,
      (candidate) =>
        !(candidate.away ?? []).some((entry) => entry.id === adaId) &&
        playerIn(candidate, boId)?.isHost === true,
    );
    expect(hostIds(promoted)).toEqual([boId]);

    // The forfeited token is dead: the old seat cannot come back that way.
    const replay = await connect();
    replay.send({
      type: 'join',
      roomCode: ada.welcome.roomCode,
      displayName: 'Ada',
      token: ada.welcome.token,
    });
    expect(asError(await replay.waitForType('error')).code).toBe('invalid_token');

    // A fresh join is a new seat at the back of the order, not the host.
    const returned = await join('Ada', ada.welcome.roomCode);
    expect(returned.welcome.playerId).not.toBe(adaId);
    const snapshot = await snapshotWhere(
      returned.client,
      (candidate) => playerIn(candidate, returned.welcome.playerId) !== undefined,
    );
    expect(hostIds(snapshot)).toEqual([boId]);
    expect(playerIn(snapshot, returned.welcome.playerId)?.isHost).toBeFalsy();
  });

  it('keeps a downed host as host', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;

    await snapshotWhere(
      bo.client,
      (candidate) => candidate.players.length === 2 && hostIds(candidate).length === 1,
    );

    await dev(ada.client, `down ${adaId}`);
    const downed = await snapshotWhere(
      bo.client,
      (candidate) =>
        playerIn(candidate, adaId)?.downed === true && playerIn(candidate, adaId)?.isHost === true,
    );
    expect(hostIds(downed)).toEqual([adaId]);
  });

  it('goes hostless when the last player leaves and the next joiner becomes host', async () => {
    const ada = await join('Ada');
    const adaId = ada.welcome.playerId;

    const solo = await snapshotWhere(
      ada.client,
      (candidate) => playerIn(candidate, adaId) !== undefined,
    );
    expect(hostIds(solo)).toEqual([adaId]);

    ada.client.send({ type: 'leave' });
    await expect(ada.client.closed()).resolves.toBeUndefined();

    const rejoined = await join('Ada', ada.welcome.roomCode);
    const snapshot = await snapshotWhere(
      rejoined.client,
      (candidate) => playerIn(candidate, rejoined.welcome.playerId) !== undefined,
    );
    expect(hostIds(snapshot)).toEqual([rejoined.welcome.playerId]);
  });
});
