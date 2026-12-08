/**
 * Phase 3 wire tests: the Dawn Bell ring reaches the whole room, the revive
 * shield reaches both participants, and Second Dawn widens the private offer.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAWN_BELL } from '@emberfall/content';
import {
  BASE_MAX_HP,
  type BellPulseMessage,
  type OfferMessage,
  type ProtocolMessage,
  type ReviveBurstMessage,
  type RevivedMessage,
  type SnapshotMessage,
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

function stateMessage(
  message: ProtocolMessage,
  type: 'bellPulse' | 'revived' | 'reviveBurst' | 'offer',
): boolean {
  return message.type === type;
}

function asBellPulse(message: ProtocolMessage): BellPulseMessage {
  if (message.type !== 'bellPulse') {
    throw new Error(`Expected bellPulse, received ${message.type}`);
  }
  return message;
}

function asRevived(message: ProtocolMessage): RevivedMessage {
  if (message.type !== 'revived') {
    throw new Error(`Expected revived, received ${message.type}`);
  }
  return message;
}

function asBurst(message: ProtocolMessage): ReviveBurstMessage {
  if (message.type !== 'reviveBurst') {
    throw new Error(`Expected reviveBurst, received ${message.type}`);
  }
  return message;
}

function asOffer(message: ProtocolMessage): OfferMessage {
  if (message.type !== 'offer') {
    throw new Error(`Expected offer, received ${message.type}`);
  }
  return message;
}

async function place(member: Member, x: number, y: number, hp = BASE_MAX_HP): Promise<void> {
  member.client.send({
    type: 'state',
    playerId: member.playerId,
    x,
    y,
    aim: 0,
    vx: 0,
    vy: 0,
    hp,
    downed: hp === 0,
    shield: 0,
  });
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

describe('Phase 3 card wiring', () => {
  it('broadcasts a Dawn Bell ring to the wielder and the room and slows the struck body', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.roomCode);
    await ada.client.waitFor(
      (message) => message.type === 'snapshot' && message.players.length === 2,
    );
    await place(ada, 640, 300);
    await place(bo, 660, 300);
    await dev(ada.client, 'card w_bell');
    const enemyId = await spawnAt(ada.client, 700, 300);

    const onWielder = ada.client.waitFor((message) => stateMessage(message, 'bellPulse'));
    const onObserver = bo.client.waitFor((message) => stateMessage(message, 'bellPulse'));
    ada.client.send({
      type: 'shot',
      playerId: ada.playerId,
      seq: 1,
      x: 640,
      y: 300,
      aim: 0,
      weaponId: DAWN_BELL.wireId,
    });

    const expected = {
      playerId: ada.playerId,
      seq: 1,
      x: 640,
      y: 300,
      radius: DAWN_BELL.pulseRadiusPx,
      healAmount: DAWN_BELL.healAmount,
    };
    expect(asBellPulse(await onWielder)).toMatchObject(expected);
    expect(asBellPulse(await onObserver)).toMatchObject(expected);

    const slowed = await snapshotMatching(ada.client, (snapshot) =>
      snapshot.enemies.some((body) => body.id === enemyId && body.slowed),
    );
    expect(slowed.enemies.find((body) => body.id === enemyId)?.slowed).toBe(true);
  });

  it('sends the Kind Hands overshield to the reviver and the revived player', async () => {
    const ada = await join('Ada');
    const bo = await join('Bo', ada.roomCode);
    const boId = bo.playerId;
    await ada.client.waitFor(
      (message) => message.type === 'snapshot' && message.players.length === 2,
    );
    await dev(ada.client, 'card kind_hands');
    await place(bo, 650, 300, 0);
    await snapshotMatching(ada.client, (snapshot) =>
      snapshot.players.some((player) => player.id === boId && player.downed),
    );
    await place(ada, 640, 300);

    const revived = bo.client.waitFor((message) => stateMessage(message, 'revived'));
    const burst = ada.client.waitFor((message) => stateMessage(message, 'reviveBurst'));
    ada.client.send({ type: 'revive', targetId: boId });

    expect(asRevived(await revived)).toMatchObject({
      byId: ada.playerId,
      hp: Math.floor(BASE_MAX_HP * 0.5),
      shield: Math.floor(BASE_MAX_HP * 0.25),
    });
    expect(asBurst(await burst)).toMatchObject({
      byId: ada.playerId,
      targetId: boId,
      shield: Math.floor(BASE_MAX_HP * 0.25),
    });
  });

  it('issues a four-card dawn offer after Second Dawn is granted', async () => {
    const ada = await join('Ada');
    await dev(ada.client, 'card second_dawn');
    await dev(ada.client, 'phase dawn');

    const offer = asOffer(await ada.client.waitFor((message) => stateMessage(message, 'offer')));
    expect(offer.cards).toHaveLength(4);
  });

  it('surfaces recomputed stats through the dev loadout command', async () => {
    const ada = await join('Ada');
    await dev(ada.client, 'card kind_hands');

    const text = await dev(ada.client, 'loadout');
    const parsed = JSON.parse(text) as {
      data?: { players?: Array<{ stats?: { reviveSpeedPct?: number; reviveShieldPct?: number } }> };
    };
    expect(parsed.data?.players?.[0]?.stats?.reviveSpeedPct).toBeCloseTo(0.4);
    expect(parsed.data?.players?.[0]?.stats?.reviveShieldPct).toBeCloseTo(0.25);
  });
});
