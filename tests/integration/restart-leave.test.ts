/**
 * End-of-run actions over real sockets: restart the finished run in place and
 * leave the room for the lobby.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EMBER_PISTOL, SCATTER } from '@emberfall/content';
import {
  BASE_MAX_HP,
  type ErrorMessage,
  type ProtocolMessage,
  type SnapshotMessage,
} from '@emberfall/shared';

import {
  TestClient,
  asError,
  asSnapshot,
  asWelcome,
  startServer,
  type RunningServer,
} from './helpers.ts';

/** Grace is 1000 ms of sim time; give a starved tick loop room to advance it. */
const POST_GRACE_TIMEOUT_MS = 12_000;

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

function playerIn(snapshot: SnapshotMessage, playerId: string) {
  return snapshot.players.find((player) => player.id === playerId);
}

function asErrorFrame(message: ProtocolMessage): ErrorMessage {
  return asError(message);
}

/** Runs one dev command and waits for its JSON result. */
async function dev(client: TestClient, command: string): Promise<void> {
  client.sendText(JSON.stringify({ type: 'dev', command }));
  await client.waitForText((text) => text.includes('"devResult"'));
}

async function twoPlayerRoom(ada: TestClient): Promise<void> {
  await ada.waitFor((message) => message.type === 'snapshot' && message.players.length === 2);
}

/** Downs every player and reports from one of them so the defeat is evaluated. */
async function endRun(
  driver: TestClient,
  players: ReadonlyArray<{ readonly client: TestClient; readonly id: string }>,
): Promise<void> {
  for (const player of players) {
    await dev(driver, `down ${player.id}`);
  }
  const [first] = players;
  if (first === undefined) {
    throw new Error('The run needs a player.');
  }
  reportState(first.client, first.id, { hp: 0, downed: true });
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

describe('restarting a finished run (FR-6, FR-7, AC-6, AC-7)', () => {
  it('restarts from a downed player and returns both to night one at full HP', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    await twoPlayerRoom(ada.client);

    const adaId = ada.welcome.playerId;
    const boId = bo.welcome.playerId;
    await dev(ada.client, 'card w_scatter');
    const equipped = await snapshotWhere(
      ada.client,
      (snapshot) =>
        snapshot.players.find((player) => player.id === adaId)?.weaponId === SCATTER.wireId,
    );
    expect(playerIn(equipped, adaId)?.weaponId).toBe(SCATTER.wireId);

    await endRun(ada.client, [
      { client: ada.client, id: adaId },
      { client: bo.client, id: boId },
    ]);
    const ended = await snapshotWhere(ada.client, (snapshot) => snapshot.ended);

    const restartedOnAda = ada.client.waitForType('runRestarted');
    const restartedOnBo = bo.client.waitForType('runRestarted');
    // Bo is downed and the run is over; any player may still restart.
    bo.client.send({ type: 'restart' });

    expect((await restartedOnAda).type).toBe('runRestarted');
    expect((await restartedOnBo).type).toBe('runRestarted');

    const fresh = await snapshotWhere(
      ada.client,
      (snapshot) =>
        snapshot.tick > ended.tick &&
        !snapshot.ended &&
        snapshot.night === 1 &&
        snapshot.players.length === 2 &&
        snapshot.players.every((player) => !player.downed && player.hp === BASE_MAX_HP),
    );

    expect(fresh.roomCode).toBe(ada.welcome.roomCode);
    expect(playerIn(fresh, adaId)?.downed).toBe(false);
    expect(playerIn(fresh, boId)?.downed).toBe(false);
    expect(playerIn(fresh, adaId)?.hp).toBe(BASE_MAX_HP);
    expect(playerIn(fresh, boId)?.hp).toBe(BASE_MAX_HP);
    expect(playerIn(fresh, adaId)?.weaponId).toBe(EMBER_PISTOL.wireId);
  });

  it('also restarts from a player who is spectating', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    await twoPlayerRoom(ada.client);

    const boId = bo.welcome.playerId;
    await endRun(ada.client, [
      { client: ada.client, id: ada.welcome.playerId },
      { client: bo.client, id: boId },
    ]);
    const ended = await snapshotWhere(ada.client, (snapshot) => snapshot.ended);
    await dev(ada.client, `bleedout 0 ${boId}`);
    const spectating = await snapshotWhere(
      ada.client,
      (snapshot) => snapshot.ended && playerIn(snapshot, boId)?.bleedoutMs === 0,
    );
    expect(playerIn(spectating, boId)?.downed).toBe(true);

    const restarted = ada.client.waitForType('runRestarted');
    bo.client.send({ type: 'restart' });
    await restarted;

    const fresh = await snapshotWhere(
      ada.client,
      (snapshot) =>
        snapshot.tick > ended.tick &&
        !snapshot.ended &&
        snapshot.night === 1 &&
        playerIn(snapshot, boId)?.downed === false,
    );
    expect(playerIn(fresh, boId)?.hp).toBe(BASE_MAX_HP);
  });

  it('refuses a restart before the run has ended and changes nothing', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    await twoPlayerRoom(ada.client);

    const error = ada.client.waitForType('error');
    ada.client.send({ type: 'restart' });

    expect(asErrorFrame(await error)).toMatchObject({
      code: 'invalid_phase',
      message: 'The run has not ended yet.',
    });

    const snapshot = await snapshotWhere(ada.client, (frame) => frame.players.length === 2);
    expect(snapshot.night).toBe(1);
    expect(snapshot.ended).toBe(false);
    expect(playerIn(snapshot, bo.welcome.playerId)?.hp).toBe(BASE_MAX_HP);
  });

  it('treats a restart inside the post-restart grace as an idempotent no-op', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    await twoPlayerRoom(ada.client);

    await endRun(ada.client, [
      { client: ada.client, id: ada.welcome.playerId },
      { client: bo.client, id: bo.welcome.playerId },
    ]);
    const ended = await snapshotWhere(ada.client, (snapshot) => snapshot.ended);

    const restarted = ada.client.waitForType('runRestarted');
    ada.client.send({ type: 'restart' });
    await restarted;
    const fresh = await snapshotWhere(
      ada.client,
      (snapshot) => snapshot.tick > ended.tick && !snapshot.ended && snapshot.night === 1,
    );

    // The double press lands while restartRun's stale-report grace is armed.
    ada.client.send({ type: 'restart' });

    const next = await snapshotWhere(ada.client, (snapshot) => snapshot.tick > fresh.tick);
    expect(next.ended).toBe(false);
    expect(next.night).toBe(1);
    expect(playerIn(next, ada.welcome.playerId)?.downed).toBe(false);
    await expect(ada.client.waitForType('error', 300)).rejects.toThrow();
    await expect(ada.client.waitForType('runRestarted', 300)).rejects.toThrow();
  });
});

describe('restart stale-report grace (FR-7, FR-10, NFR-5)', () => {
  it('absorbs an in-flight downed report and still applies a fresh down after the grace', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    await twoPlayerRoom(ada.client);

    const adaId = ada.welcome.playerId;
    const boId = bo.welcome.playerId;
    await endRun(ada.client, [
      { client: ada.client, id: adaId },
      { client: bo.client, id: boId },
    ]);
    const ended = await snapshotWhere(ada.client, (snapshot) => snapshot.ended);

    const restarted = ada.client.waitForType('runRestarted');
    ada.client.send({ type: 'restart' });
    await restarted;
    await snapshotWhere(
      ada.client,
      (snapshot) => snapshot.tick > ended.tick && !snapshot.ended && snapshot.night === 1,
    );

    // A report sent by the old downed client is already in flight.
    reportState(ada.client, adaId, { x: 321, y: 240, hp: 0, downed: true });
    const afterStale = await snapshotWhere(
      ada.client,
      (snapshot) => playerIn(snapshot, adaId)?.x === 321,
    );
    expect(playerIn(afterStale, adaId)?.downed).toBe(false);
    expect(playerIn(afterStale, adaId)?.hp).toBe(BASE_MAX_HP);

    // The grace is measured on the server's sim clock, which lags wall time when
    // the tick loop is starved. Re-report until the downed flag actually flips:
    // a report absorbed during grace has no later effect, so only a fresh report
    // after the grace can arm bleedout.
    const graceDeadlineMs = Date.now() + POST_GRACE_TIMEOUT_MS;
    let afterGrace: SnapshotMessage | undefined;
    while (afterGrace === undefined) {
      reportState(ada.client, adaId, { x: 322, y: 240, hp: 0, downed: true });
      const candidate = await snapshotWhere(
        ada.client,
        (snapshot) => playerIn(snapshot, adaId)?.x === 322,
      );
      if (playerIn(candidate, adaId)?.downed === true) {
        afterGrace = candidate;
      } else if (Date.now() >= graceDeadlineMs) {
        throw new Error(`The downed flag never flipped within ${POST_GRACE_TIMEOUT_MS} ms`);
      }
    }
    expect(playerIn(afterGrace, adaId)?.downed).toBe(true);
    expect(playerIn(afterGrace, adaId)?.bleedoutMs).toBeGreaterThan(0);
    expect(playerIn(afterGrace, boId)?.downed).toBe(false);
  });
});

describe('leaving the room (FR-8, AC-8)', () => {
  it('removes the leaver, broadcasts the smaller roster, and closes the socket', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    await twoPlayerRoom(ada.client);

    const closed = bo.client.closed();
    bo.client.send({ type: 'leave' });

    const remaining = await snapshotWhere(ada.client, (snapshot) => snapshot.players.length === 1);
    expect(remaining.players.map((player) => player.id)).toEqual([ada.welcome.playerId]);
    await expect(closed).resolves.toBeUndefined();
  });

  it('closes the last player without broadcasting or throwing', async () => {
    const ada = await join('Ada');
    await snapshotWhere(ada.client, (snapshot) => snapshot.players.length === 1);

    const closed = ada.client.closed();
    ada.client.send({ type: 'leave' });

    await expect(closed).resolves.toBeUndefined();
  });

  it('closes a socket that leaves before joining', async () => {
    const stranger = await connect();
    const closed = stranger.closed();
    stranger.send({ type: 'leave' });

    await expect(closed).resolves.toBeUndefined();
  });
});
