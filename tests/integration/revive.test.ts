import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BASE_MAX_HP,
  type HelpPingEventMessage,
  type ProtocolMessage,
  type ReviveBurstMessage,
  type RevivedMessage,
  type SnapshotMessage,
} from '@emberfall/shared';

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

function playerIn(snapshot: SnapshotMessage, playerId: string) {
  return snapshot.players.find((player) => player.id === playerId);
}

/**
 * Waits for a snapshot strictly after `sinceTick` showing the target revived at
 * half HP. `waitFor` removes only the first matching queued frame, so stale
 * pre-down snapshots (hp 100, downed false) can still sit in the harness queue
 * and satisfy a downed === false wait. The tick gate discards them: only a frame
 * produced after the downed state was observed can resolve this wait.
 */
function revivedSnapshot(
  client: TestClient,
  playerId: string,
  sinceTick: number,
): Promise<SnapshotMessage> {
  return snapshotWhere(client, (snapshot) => {
    if (snapshot.tick <= sinceTick) {
      return false;
    }
    const player = playerIn(snapshot, playerId);
    return (
      player !== undefined && player.downed === false && player.hp === Math.floor(BASE_MAX_HP * 0.5)
    );
  });
}

function asRevived(message: ProtocolMessage): RevivedMessage {
  if (message.type !== 'revived') {
    throw new Error(`Expected a revived frame, received ${message.type}`);
  }
  return message;
}

function asBurst(message: ProtocolMessage): ReviveBurstMessage {
  if (message.type !== 'reviveBurst') {
    throw new Error(`Expected a reviveBurst frame, received ${message.type}`);
  }
  return message;
}

function asPing(message: ProtocolMessage): HelpPingEventMessage {
  if (message.type !== 'helpPingEvent') {
    throw new Error(`Expected a helpPingEvent frame, received ${message.type}`);
  }
  return message;
}

/** Runs one dev command and waits for its JSON result. */
async function dev(client: TestClient, command: string): Promise<void> {
  client.sendText(JSON.stringify({ type: 'dev', command }));
  await client.waitForText((text) => text.includes('"devResult"'));
}

/** Waits until both sockets have seen the same two-player roster. */
async function twoPlayerRoom(ada: TestClient): Promise<void> {
  await ada.waitFor((message) => message.type === 'snapshot' && message.players.length === 2);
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

describe('server-authorized revive (FR-4, AC-4)', () => {
  it('grants a downed ally 50% HP, broadcasts the burst, and counts the revive', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const boId = bo.welcome.playerId;
    await twoPlayerRoom(ada.client);

    reportState(bo.client, boId, { x: 650, y: 300, hp: 0, downed: true });
    const downed = await snapshotWhere(
      ada.client,
      (snapshot) => playerIn(snapshot, boId)?.downed === true,
    );
    expect(playerIn(downed, boId)?.bleedoutMs).toBeGreaterThan(0);

    reportState(ada.client, ada.welcome.playerId, { x: 640, y: 300 });

    const revivedOnBo = bo.client.waitForType('revived');
    const burstOnAda = ada.client.waitForType('reviveBurst');
    const burstOnBo = bo.client.waitForType('reviveBurst');
    ada.client.send({ type: 'revive', targetId: boId });

    expect(asRevived(await revivedOnBo)).toMatchObject({
      byId: ada.welcome.playerId,
      byName: 'Ada',
      hp: Math.floor(BASE_MAX_HP * 0.5),
    });
    for (const burst of [asBurst(await burstOnAda), asBurst(await burstOnBo)]) {
      expect(burst).toMatchObject({ byId: ada.welcome.playerId, targetId: boId });
    }

    const standing = await revivedSnapshot(ada.client, boId, downed.tick);
    expect(playerIn(standing, boId)?.bleedoutMs).toBe(0);
    expect(playerIn(standing, ada.welcome.playerId)?.revives).toBe(1);
  });

  it('ignores a down report that was already in flight when the grant landed', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const boId = bo.welcome.playerId;
    await twoPlayerRoom(ada.client);

    reportState(bo.client, boId, { x: 650, y: 300, hp: 0, downed: true });
    const downed = await snapshotWhere(
      ada.client,
      (snapshot) => playerIn(snapshot, boId)?.downed === true,
    );
    reportState(ada.client, ada.welcome.playerId, { x: 640, y: 300 });
    ada.client.send({ type: 'revive', targetId: boId });
    await bo.client.waitForType('revived');

    reportState(bo.client, boId, { x: 650, y: 300, hp: 0, downed: true });
    await dev(bo.client, 'help');

    const stillUp = await revivedSnapshot(ada.client, boId, downed.tick);
    expect(playerIn(stillUp, boId)).toMatchObject({
      hp: Math.floor(BASE_MAX_HP * 0.5),
      bleedoutMs: 0,
    });

    reportState(bo.client, boId, { x: 650, y: 300, hp: Math.floor(BASE_MAX_HP * 0.5) });
    await dev(bo.client, 'help');

    reportState(bo.client, boId, { x: 650, y: 300, hp: 0, downed: true });
    const downAgain = await snapshotWhere(
      ada.client,
      (snapshot) => snapshot.tick > stillUp.tick && playerIn(snapshot, boId)?.downed === true,
    );
    expect(playerIn(downAgain, boId)?.bleedoutMs).toBeGreaterThan(0);
  });

  it('rejects an out-of-range revive and leaves the target downed', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const boId = bo.welcome.playerId;
    await twoPlayerRoom(ada.client);

    reportState(bo.client, boId, { x: 700, y: 300, hp: 0, downed: true });
    await snapshotWhere(ada.client, (snapshot) => playerIn(snapshot, boId)?.downed === true);
    reportState(ada.client, ada.welcome.playerId, { x: 640, y: 300 });

    const noRevive = bo.client.waitForType('revived', 300);
    ada.client.send({ type: 'revive', targetId: boId });

    await expect(noRevive).rejects.toThrow('Timed out');
    const stillDown = await snapshotWhere(
      ada.client,
      (snapshot) => playerIn(snapshot, boId)?.downed === true,
    );
    expect(playerIn(stillDown, ada.welcome.playerId)?.revives).toBe(0);
  });

  it('rejects a self revive', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    await twoPlayerRoom(ada.client);
    reportState(ada.client, ada.welcome.playerId, { x: 640, y: 300 });
    reportState(bo.client, bo.welcome.playerId, { x: 650, y: 300 });

    const noRevive = ada.client.waitForType('revived', 300);
    ada.client.send({ type: 'revive', targetId: ada.welcome.playerId });

    await expect(noRevive).rejects.toThrow('Timed out');
  });

  it('rejects an expired target', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const boId = bo.welcome.playerId;
    await twoPlayerRoom(ada.client);

    reportState(bo.client, boId, { x: 650, y: 300, hp: 0, downed: true });
    reportState(ada.client, ada.welcome.playerId, { x: 640, y: 300 });
    await snapshotWhere(ada.client, (snapshot) => playerIn(snapshot, boId)?.downed === true);
    await dev(bo.client, 'bleedout 0');

    const noRevive = bo.client.waitForType('revived', 300);
    ada.client.send({ type: 'revive', targetId: boId });

    await expect(noRevive).rejects.toThrow('Timed out');
  });
});

describe('downed Help ping (FR-8, AC-8)', () => {
  it('reaches both sockets once and rejects a second ping inside the cooldown', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const boId = bo.welcome.playerId;
    await twoPlayerRoom(ada.client);

    reportState(bo.client, boId, { x: 700, y: 320, hp: 0, downed: true });
    await snapshotWhere(ada.client, (snapshot) => playerIn(snapshot, boId)?.downed === true);

    const firstOnAda = ada.client.waitForType('helpPingEvent');
    const firstOnBo = bo.client.waitForType('helpPingEvent');
    bo.client.send({ type: 'helpPing' });

    for (const ping of [asPing(await firstOnAda), asPing(await firstOnBo)]) {
      expect(ping).toMatchObject({ playerId: boId, x: 700, y: 320 });
    }

    const secondOnAda = ada.client.waitForType('helpPingEvent', 300);
    const secondOnBo = bo.client.waitForType('helpPingEvent', 300);
    bo.client.send({ type: 'helpPing' });

    await expect(secondOnAda).rejects.toThrow('Timed out');
    await expect(secondOnBo).rejects.toThrow('Timed out');
  });

  it('ignores a Help ping from a player who is still up', async () => {
    const ada = await join('Ada');
    await join('Bo', ada.welcome.roomCode);
    await twoPlayerRoom(ada.client);

    const noPing = ada.client.waitForType('helpPingEvent', 300);
    ada.client.send({ type: 'helpPing' });

    await expect(noPing).rejects.toThrow('Timed out');
  });
});
