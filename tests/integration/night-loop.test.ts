import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAMPSITE, LIGHT, WARDEN, bossHpForPlayers } from '@emberfall/content';
import {
  BOSS_STATE,
  MAX_HP,
  NIGHT_PHASE,
  type ProtocolMessage,
  type SnapshotMessage,
} from '@emberfall/shared';

import {
  FRAME_TIMEOUT_MS,
  TestClient,
  asSnapshot,
  asWelcome,
  delay,
  startServer,
  type RunningServer,
} from './helpers.ts';

let harness: RunningServer;
let bossHarness: RunningServer | undefined;
const clients: TestClient[] = [];

async function connect(): Promise<TestClient> {
  const client = await TestClient.connect((bossHarness ?? harness).port);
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
  await bossHarness?.close();
  bossHarness = undefined;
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

describe('boss night (AC-1, AC-10)', () => {
  async function startBossServer(): Promise<void> {
    bossHarness = await startServer('tests/integration/boss-entry.ts');
  }

  async function joinMany(count: number): Promise<Array<{ client: TestClient; playerId: string }>> {
    const first = await join('Ada');
    const joined = [{ client: first.client, playerId: first.welcome.playerId }];
    for (let index = 1; index < count; index += 1) {
      const next = await join(`P${index + 1}`, first.welcome.roomCode);
      joined.push({ client: next.client, playerId: next.welcome.playerId });
    }
    return joined;
  }

  it('spawns the Warden on night five after a warning, then makes it targetable', async () => {
    await startBossServer();
    const first = await join('Ada');

    const warning = await snapshotWhere(
      first.client,
      (snapshot) => snapshot.night === 5 && snapshot.boss !== null,
      6000,
    );
    expect(warning.boss?.kind).toBe(6);
    expect(warning.boss?.hp).toBe(bossHpForPlayers(WARDEN, 1));
    expect(warning.boss?.state).toBe(BOSS_STATE.warning);
    expect(warning.boss?.warningMs).toBeGreaterThan(0);
    expect(warning.boss?.shieldUp).toBe(true);

    const active = await snapshotWhere(
      first.client,
      (snapshot) => snapshot.night === 5 && snapshot.boss?.state === BOSS_STATE.active,
      6000,
    );
    expect(active.boss?.warningMs).toBe(0);
    expect(active.boss?.phase).toBe(1);
  }, 20_000);

  it('leaves nights four and six without a boss', async () => {
    const first = await join('Ada');
    const nightFour = await snapshotWhere(
      first.client,
      (snapshot) => snapshot.night === 4 && snapshot.phase === NIGHT_PHASE.night,
      6000,
    );
    expect(nightFour.boss).toBeNull();

    const nightSix = await snapshotWhere(
      first.client,
      (snapshot) => snapshot.night === 6 && snapshot.phase === NIGHT_PHASE.night,
      6000,
    );
    expect(nightSix.boss).toBeNull();
  });

  it('kills the boss, ends the night, and grants a banked pick', async () => {
    await startBossServer();
    const joined = await joinMany(4);
    const active = await snapshotWhere(
      joined[0]?.client ?? (await connect()),
      (snapshot) => snapshot.night === 5 && snapshot.boss?.state === BOSS_STATE.active,
      6000,
    );
    const boss = active.boss;
    if (boss === null) {
      throw new Error('Expected an active boss snapshot');
    }

    const bossX = boss.x > CAMPSITE.width / 2 ? boss.x - 30 : boss.x + 30;
    for (const player of joined) {
      player.client.send({
        type: 'state',
        playerId: player.playerId,
        x: bossX,
        y: boss.y,
        aim: 0,
        vx: 0,
        vy: 0,
        hp: MAX_HP,
        downed: false,
        shield: 0,
      });
    }
    await delay(200);

    for (let round = 0; round < 150; round += 1) {
      for (const player of joined) {
        player.client.send({
          type: 'hit',
          playerId: player.playerId,
          enemyId: boss.id,
          seq: round + 1,
          damage: 8,
        });
      }
      await delay(60);
    }

    const dawn = await snapshotWhere(
      joined[0]?.client ?? (await connect()),
      (snapshot) =>
        snapshot.night === 5 && snapshot.phase === NIGHT_PHASE.dawn && snapshot.boss === null,
      3000,
    );
    expect(dawn.boss).toBeNull();

    const offer = await (joined[0]?.client ?? (await connect())).waitFor(
      (message) => message.type === 'offer' && message.catchUp === 1,
      3000,
    );
    if (offer.type !== 'offer') {
      throw new Error('Expected a dawn offer');
    }
    expect(offer.catchUp).toBe(1);
  }, 30_000);
});
