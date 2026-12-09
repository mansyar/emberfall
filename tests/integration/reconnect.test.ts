/**
 * Reconnect over real sockets: token-validated rejoin, latest-session-wins,
 * server-clock expiry, half-HP respawn, and full-snapshot resync (FR-3/4/5/9/10).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAMPSITE } from '@emberfall/content';
import {
  BASE_MAX_HP,
  NIGHT_PHASE,
  type ErrorMessage,
  type ProtocolMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@emberfall/shared';

import { parseDevText } from './dev-console-fixtures.ts';
import {
  TestClient,
  asError,
  asSnapshot,
  asWelcome,
  delay,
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
  timeoutMs?: number,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message: ProtocolMessage) => message.type === 'snapshot' && predicate(message),
      timeoutMs,
    )
    .then(asSnapshot);
}

function playerIn(snapshot: SnapshotMessage, playerId: string) {
  return snapshot.players.find((player) => player.id === playerId);
}

function reportState(
  client: TestClient,
  playerId: string,
  x: number,
  y: number,
  overrides: { hp?: number; downed?: boolean } = {},
): void {
  client.send({
    type: 'state',
    playerId,
    x,
    y,
    aim: 0,
    vx: 0,
    vy: 0,
    hp: overrides.hp ?? BASE_MAX_HP,
    downed: overrides.downed ?? false,
    shield: 0,
  });
}

async function dev(client: TestClient, command: string): Promise<void> {
  client.sendText(JSON.stringify({ type: 'dev', command }));
  const response = parseDevText(await client.waitForText((text) => text.includes('"devResult"')));
  expect(response?.ok).toBe(true);
}

/** The full-snapshot contract is the same on a fresh join and on a rejoin. */
function expectSameSnapshotShape(fresh: SnapshotMessage, rejoined: SnapshotMessage): void {
  expect(Object.keys(rejoined).sort()).toEqual(Object.keys(fresh).sort());
  for (const field of ['tick', 'serverTimeMs', 'roomCode', 'phase', 'night', 'fireHp'] as const) {
    expect(rejoined[field]).toBeDefined();
  }
  const player = rejoined.players[0];
  expect(player).toBeDefined();
  if (player !== undefined) {
    for (const field of [
      'id',
      'name',
      'x',
      'y',
      'aim',
      'hp',
      'downed',
      'kills',
      'embers',
    ] as const) {
      expect(player[field]).toBeDefined();
    }
  }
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

describe('reconnect rejoin and resync (FR-3/4/5/9, AC-3/5/6/7)', () => {
  it('restores the seat near the fire at half HP with a full snapshot', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;
    const fresh = await snapshotWhere(ada.client, (snapshot) => snapshot.players.length === 2);

    // Move away from the fire so the respawn position is observable.
    reportState(ada.client, adaId, 200, 200);
    await snapshotWhere(
      bo.client,
      (snapshot) => playerIn(snapshot, adaId)?.x === 200 && playerIn(snapshot, adaId)?.y === 200,
    );

    ada.client.close();
    await snapshotWhere(
      bo.client,
      (snapshot) => playerIn(snapshot, adaId) === undefined && snapshot.players.length === 1,
    );

    const rejoined = await join('Ada', ada.welcome.roomCode, ada.welcome.token);
    expect(rejoined.welcome.playerId).toBe(adaId);
    expect(rejoined.welcome.token).toBeDefined();
    expect(rejoined.welcome.token).not.toBe(ada.welcome.token);
    expect(rejoined.welcome.roster.map((entry) => entry.id).sort()).toEqual(
      [adaId, bo.welcome.playerId].sort(),
    );

    const snapshot = await snapshotWhere(
      rejoined.client,
      (candidate) => playerIn(candidate, adaId) !== undefined,
    );
    const restored = playerIn(snapshot, adaId);
    expect(restored?.hp).toBe(Math.floor(BASE_MAX_HP * 0.5));
    expect(restored?.downed).toBe(false);
    expect(restored?.x).toBe(CAMPSITE.fire.x);
    expect(restored?.y).toBe(CAMPSITE.fire.y);
    expectSameSnapshotShape(fresh, snapshot);

    // The observer sees exactly the same restored state.
    await snapshotWhere(
      bo.client,
      (candidate) =>
        playerIn(candidate, adaId)?.hp === Math.floor(BASE_MAX_HP * 0.5) &&
        playerIn(candidate, adaId)?.x === CAMPSITE.fire.x,
    );
  });

  it('gives the newest session the seat, closes the old socket, and rejects its token', async () => {
    const first = await join('Ada');
    const second = await join('Ada', first.welcome.roomCode, first.welcome.token);

    expect(second.welcome.playerId).toBe(first.welcome.playerId);
    expect(second.welcome.token).not.toBe(first.welcome.token);
    await expect(first.client.closed()).resolves.toBeUndefined();

    // The oldest token is no longer accepted for this seat.
    const replay = await connect();
    replay.send({
      type: 'join',
      roomCode: first.welcome.roomCode,
      displayName: 'Ada',
      token: first.welcome.token,
    });
    const error = asError(await replay.waitForType('error'));
    expect(error.code).toBe('invalid_token');
    await expect(replay.waitForType('welcome', 200)).rejects.toThrow();

    // The newest session still owns a working socket.
    second.client.send({ type: 'ping', nonce: 1 });
    await expect(second.client.waitForType('pong', 2000)).resolves.toBeDefined();

    const third = await join('Ada', first.welcome.roomCode, second.welcome.token);
    expect(third.welcome.playerId).toBe(first.welcome.playerId);
    await expect(second.client.closed()).resolves.toBeUndefined();
    expect(third.welcome.token).not.toBe(second.welcome.token);
  });

  it('returns a downed drop to the downed state at half HP', async () => {
    const ada = await join('Ada');
    // A second, alive seat keeps the run going while Ada is downed.
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;
    await dev(ada.client, `down ${adaId}`);
    await snapshotWhere(bo.client, (snapshot) => playerIn(snapshot, adaId)?.downed === true);

    ada.client.close();
    const rejoined = await join('Ada', ada.welcome.roomCode, ada.welcome.token);
    expect(rejoined.welcome.playerId).toBe(adaId);

    const snapshot = await snapshotWhere(
      rejoined.client,
      (candidate) => playerIn(candidate, adaId) !== undefined,
    );
    const restored = playerIn(snapshot, adaId);
    expect(restored?.downed).toBe(true);
    expect(restored?.hp).toBe(Math.floor(BASE_MAX_HP * 0.5));
  });

  it('rejects a token after the server-clock window forfeits the seat', async () => {
    await harness.close();
    harness = await startServer(SHORT_WINDOW_ENTRY, { DEV_TOOLS: '1' });

    const ada = await join('Ada');
    ada.client.close();
    await delay(500);

    const late = await connect();
    late.send({
      type: 'join',
      roomCode: ada.welcome.roomCode,
      displayName: 'Ada',
      token: ada.welcome.token,
    });
    const error: ErrorMessage = asError(await late.waitForType('error'));
    expect(error.code).toBe('invalid_token');
    await expect(late.waitForType('welcome', 200)).rejects.toThrow();
  }, 10_000);
});

describe('boss-night rejoin (FR-10, AC-11)', () => {
  it('keeps the Warden unchanged across a rejoin', async () => {
    const ada = await join('Ada');
    const adaId = ada.welcome.playerId;
    await dev(ada.client, 'boss warden');
    const before = await snapshotWhere(
      ada.client,
      (snapshot) => snapshot.boss !== null && snapshot.night === 5,
      8000,
    );
    expect(before.boss).not.toBeNull();

    ada.client.close();
    const rejoined = await join('Ada', ada.welcome.roomCode, ada.welcome.token);
    const after = await snapshotWhere(
      rejoined.client,
      (snapshot) => snapshot.boss !== null && playerIn(snapshot, adaId) !== undefined,
      8000,
    );

    expect(after.night).toBe(5);
    expect(after.boss?.id).toBe(before.boss?.id);
    expect(after.boss?.kind).toBe(before.boss?.kind);
    expect(after.boss?.maxHp).toBe(before.boss?.maxHp);
    expect(after.boss?.phase).toBe(before.boss?.phase);
    expect(playerIn(after, adaId)?.hp).toBe(Math.floor(BASE_MAX_HP * 0.5));

    // Boss state keeps advancing after the resync; rejoin did not freeze it.
    const later = await snapshotWhere(
      rejoined.client,
      (snapshot) => snapshot.boss?.id === before.boss?.id && snapshot.tick > after.tick,
      8000,
    );
    expect(later.boss).not.toBeNull();
  }, 15_000);

  it('rejoins on night 7 with the run and any boss intact', async () => {
    const ada = await join('Ada');
    const adaId = ada.welcome.playerId;
    await dev(ada.client, 'night 7');
    const before = await snapshotWhere(ada.client, (snapshot) => snapshot.night === 7);

    ada.client.close();
    const rejoined = await join('Ada', ada.welcome.roomCode, ada.welcome.token);
    const after = await snapshotWhere(
      rejoined.client,
      (snapshot) => playerIn(snapshot, adaId) !== undefined,
    );

    expect(after.night).toBe(7);
    expect(playerIn(after, adaId)?.hp).toBe(Math.floor(BASE_MAX_HP * 0.5));
    if (before.boss !== null) {
      expect(after.boss?.id).toBe(before.boss.id);
      expect(after.boss?.kind).toBe(before.boss.kind);
    }
  });
});

describe('restart token rotation (F2, FR-1)', () => {
  it('issues fresh tokens on restart and rejects pre-restart tokens', async () => {
    const ada = await join('Ada');
    const adaId = ada.welcome.playerId;
    await dev(ada.client, `down ${adaId}`);
    await snapshotWhere(ada.client, (snapshot) => snapshot.ended);

    ada.client.send({ type: 'restart' });
    const restarted = await ada.client.waitForType('runRestarted');
    if (restarted.type !== 'runRestarted') {
      throw new Error('expected a runRestarted notice');
    }
    expect(restarted.token).toMatch(/^[0-9a-f]{64}$/);
    expect(restarted.token).not.toBe(ada.welcome.token);

    // The pre-restart token no longer validates for the seat.
    const stale = await connect();
    stale.send({
      type: 'join',
      roomCode: ada.welcome.roomCode,
      displayName: 'Ada',
      token: ada.welcome.token,
    });
    expect(asError(await stale.waitForType('error')).code).toBe('invalid_token');

    // The rotated token rejoins the same seat after a drop.
    ada.client.close();
    const rejoined = await join('Ada', ada.welcome.roomCode, restarted.token);
    expect(rejoined.welcome.playerId).toBe(adaId);
  });
});

describe('explicit leave forfeits the seat (F3, FR-8)', () => {
  it('kills the token at once and frees the slot', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;

    ada.client.send({ type: 'leave' });
    await expect(ada.client.closed()).resolves.toBeUndefined();

    // No away hold: the seat is gone from players and from the away list.
    await snapshotWhere(
      bo.client,
      (snapshot) => playerIn(snapshot, adaId) === undefined && (snapshot.away ?? []).length === 0,
    );

    const replay = await connect();
    replay.send({
      type: 'join',
      roomCode: ada.welcome.roomCode,
      displayName: 'Ada',
      token: ada.welcome.token,
    });
    expect(asError(await replay.waitForType('error')).code).toBe('invalid_token');

    // A fresh joiner sees a roster without the forfeited seat.
    const cid = await join('Cid', ada.welcome.roomCode);
    expect(cid.welcome.roster.map((entry) => entry.id)).not.toContain(adaId);
  });
});

describe('server away list (F4, FR-7)', () => {
  it('lists away seats in snapshots and welcomes until the seat rejoins', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;

    ada.client.close();
    const awaySnapshot = await snapshotWhere(bo.client, (snapshot) =>
      (snapshot.away ?? []).some((entry) => entry.id === adaId),
    );
    expect(awaySnapshot.away).toContainEqual({
      id: adaId,
      displayName: 'Ada',
      away: true,
      isHost: true,
    });
    expect(playerIn(awaySnapshot, adaId)).toBeUndefined();

    // A fresh joiner also sees the held seat, flagged away, in the welcome.
    const cid = await join('Cid', ada.welcome.roomCode);
    expect(cid.welcome.roster.find((entry) => entry.id === adaId)?.away).toBe(true);
    cid.client.close();

    await join('Ada', ada.welcome.roomCode, ada.welcome.token);
    await snapshotWhere(
      bo.client,
      (snapshot) =>
        playerIn(snapshot, adaId) !== undefined &&
        !(snapshot.away ?? []).some((entry) => entry.id === adaId),
    );
  });

  it('removes the away marker when the window forfeits the seat', async () => {
    await harness.close();
    harness = await startServer(SHORT_WINDOW_ENTRY, { DEV_TOOLS: '1' });

    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;

    ada.client.close();
    await snapshotWhere(bo.client, (snapshot) =>
      (snapshot.away ?? []).some((entry) => entry.id === adaId),
    );
    await snapshotWhere(
      bo.client,
      (snapshot) => !(snapshot.away ?? []).some((entry) => entry.id === adaId),
      8000,
    );
  }, 10_000);
});

describe('away seats stay out of play (F6/F7, FR-2)', () => {
  it('skips dawn on the active seats ready alone', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;
    const boId = bo.welcome.playerId;

    await dev(ada.client, 'phase dawn');
    ada.client.close();
    await snapshotWhere(
      bo.client,
      (snapshot) =>
        snapshot.phase === NIGHT_PHASE.dawn &&
        (snapshot.away ?? []).some((entry) => entry.id === adaId),
    );

    bo.client.send({ type: 'ready', playerId: boId, ready: true });
    const skipped = await snapshotWhere(
      bo.client,
      (snapshot) => snapshot.phase !== NIGHT_PHASE.dawn,
      8000,
    );
    expect(skipped.phase).not.toBe(NIGHT_PHASE.dawn);
  });

  it('refuses to revive a player who is away', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.welcome.roomCode);
    const adaId = ada.welcome.playerId;
    await dev(ada.client, `down ${adaId}`);
    await snapshotWhere(bo.client, (snapshot) => playerIn(snapshot, adaId)?.downed === true);

    ada.client.close();
    const awaySnapshot = await snapshotWhere(bo.client, (snapshot) =>
      (snapshot.away ?? []).some((entry) => entry.id === adaId),
    );

    bo.client.send({ type: 'revive', targetId: adaId });
    const after = await snapshotWhere(bo.client, (snapshot) => snapshot.tick > awaySnapshot.tick);
    expect(playerIn(after, adaId)).toBeUndefined();

    // An away revive must not have cleared the downed state: rejoin is downed.
    const rejoined = await join('Ada', ada.welcome.roomCode, ada.welcome.token);
    const restored = await snapshotWhere(
      rejoined.client,
      (candidate) => playerIn(candidate, adaId) !== undefined,
    );
    expect(playerIn(restored, adaId)?.downed).toBe(true);
  });
});
