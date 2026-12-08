/**
 * Phase 4 wire tests: Flame Wand cone shots and Chain Spark jumps travel
 * through the real server, with HitResults to the shooter and chainArc to the
 * room. Dev tools place bodies deterministically on an ephemeral server.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHAIN_SPARK, FLAME_WAND } from '@emberfall/content';
import type {
  ChainArcMessage,
  HitResultMessage,
  ProtocolMessage,
  SnapshotMessage,
} from '@emberfall/shared';

import { TestClient, asSnapshot, asWelcome, startServer, type RunningServer } from './helpers.ts';

interface Member {
  readonly client: TestClient;
  readonly playerId: string;
  readonly roomCode: string;
}

let harness: RunningServer;
const clients: TestClient[] = [];

async function join(displayName: string, roomCode = ''): Promise<Member> {
  const client = await TestClient.connect(harness.port);
  clients.push(client);
  client.send({ type: 'join', roomCode, displayName });
  const welcome = asWelcome(await client.waitForType('welcome'));
  return { client, playerId: welcome.playerId, roomCode: welcome.roomCode };
}

async function dev(client: TestClient, command: string): Promise<string> {
  const requestId = `dev-${Math.random().toString(36).slice(2)}`;
  client.sendText(JSON.stringify({ type: 'dev', command, requestId }));
  return client.waitForText((text) => text.includes(requestId));
}

async function spawnAt(client: TestClient, x: number, y: number): Promise<number> {
  const text = await dev(client, `spawnAt shade ${x} ${y}`);
  const parsed = JSON.parse(text) as { data?: { enemyId?: number } };
  const enemyId = parsed.data?.enemyId;
  expect(enemyId).toBeTypeOf('number');
  return enemyId ?? -1;
}

function snapshotMatching(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message) => message.type === 'snapshot' && predicate(message as SnapshotMessage),
      6000,
    )
    .then(asSnapshot);
}

async function placeShooter(member: Member): Promise<void> {
  member.client.send({
    type: 'state',
    playerId: member.playerId,
    x: 640,
    y: 300,
    aim: 0,
    vx: 0,
    vy: 0,
    hp: 100,
    downed: false,
    shield: 0,
  });
  await snapshotMatching(member.client, (snapshot) =>
    snapshot.players.some((player) => player.id === member.playerId && player.x === 640),
  );
}

function asHitResult(message: ProtocolMessage): HitResultMessage {
  if (message.type !== 'hitResult') {
    throw new Error(`Expected hitResult, received ${message.type}`);
  }
  return message;
}

function asChainArc(message: ProtocolMessage): ChainArcMessage {
  if (message.type !== 'chainArc') {
    throw new Error(`Expected chainArc, received ${message.type}`);
  }
  return message;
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

describe('Phase 4 shot and hit wiring', () => {
  it('resolves a Flame Wand cone shot on the server and returns one HitResult per target', async () => {
    const ada = await join('Ada');
    await placeShooter(ada);
    await dev(ada.client, 'weapon flamewand');
    const targetId = await spawnAt(ada.client, 740, 300);

    ada.client.send({
      type: 'shot',
      playerId: ada.playerId,
      seq: 1,
      x: 640,
      y: 300,
      aim: 0,
      weaponId: FLAME_WAND.wireId,
    });
    const result = asHitResult(
      await ada.client.waitFor(
        (message) => message.type === 'hitResult' && message.enemyId === targetId,
      ),
    );
    expect(result).toMatchObject({
      seq: 1,
      enemyId: targetId,
      accepted: true,
      killed: false,
    });
  });

  it('resolves chain jumps on the primary hit and broadcasts chainArc to the room', async () => {
    const ada = await join('Ada');
    const bob = await join('Bob', ada.roomCode);
    await placeShooter(ada);
    await dev(ada.client, 'weapon spark');
    const primaryId = await spawnAt(ada.client, 740, 300);
    const neighbourId = await spawnAt(ada.client, 800, 300);

    const observerArc = bob.client.waitFor((message) => message.type === 'chainArc');
    ada.client.send({
      type: 'hit',
      playerId: ada.playerId,
      enemyId: primaryId,
      seq: 1,
      damage: CHAIN_SPARK.damage,
    });

    const arc = asChainArc(await ada.client.waitFor((message) => message.type === 'chainArc'));
    expect(arc.points.length).toBeGreaterThanOrEqual(2);
    expect(arc.points[0]?.x).toBeGreaterThan(600);
    expect(arc.points[0]?.y).toBeCloseTo(300, -1);
    const jumped = asHitResult(
      await ada.client.waitFor(
        (message) => message.type === 'hitResult' && message.enemyId === neighbourId,
      ),
    );
    expect(jumped.accepted).toBe(true);
    expect(asChainArc(await observerArc).points.length).toBe(arc.points.length);
  });

  it('does not broadcast a shotEvent for a rate-limited Flame Wand shot', async () => {
    const ada = await join('Ada');
    const bob = await join('Bob', ada.roomCode);
    await placeShooter(ada);
    await dev(ada.client, 'weapon flamewand');

    const firstEvent = bob.client.waitFor((message) => message.type === 'shotEvent');
    ada.client.send({
      type: 'shot',
      playerId: ada.playerId,
      seq: 1,
      x: 640,
      y: 300,
      aim: 0,
      weaponId: FLAME_WAND.wireId,
    });
    await firstEvent;

    const throttledEvent = bob.client.waitFor((message) => message.type === 'shotEvent', 400);
    ada.client.send({
      type: 'shot',
      playerId: ada.playerId,
      seq: 2,
      x: 640,
      y: 300,
      aim: 0,
      weaponId: FLAME_WAND.wireId,
    });
    await expect(throttledEvent).rejects.toThrow('Timed out');
  });
});
