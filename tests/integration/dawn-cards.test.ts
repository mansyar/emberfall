import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
  LoadoutMessage,
  OfferMessage,
  ProtocolMessage,
  SnapshotMessage,
} from '@emberfall/shared';
import { NIGHT_PHASE } from '@emberfall/shared';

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

function asOffer(message: ProtocolMessage): OfferMessage {
  if (message.type !== 'offer') {
    throw new Error(`Expected an offer frame, received ${message.type}`);
  }
  return message;
}

function asLoadout(message: ProtocolMessage): LoadoutMessage {
  if (message.type !== 'loadout') {
    throw new Error(`Expected a loadout frame, received ${message.type}`);
  }
  return message;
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
  harness = await startServer('tests/integration/dawn-entry.ts');
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
});

describe('dawn cards (AC-2, AC-3)', { timeout: 15_000 }, () => {
  it('keeps offers and loadouts private and starts night two when ready', async () => {
    const aria = await join('Aria');
    const bram = await join('Bram', aria.welcome.roomCode);
    expect(bram.welcome.roomCode).toBe(aria.welcome.roomCode);

    const [ariaOffer, bramOffer] = await Promise.all([
      aria.client.waitForType('offer', FRAME_TIMEOUT_MS).then(asOffer),
      bram.client.waitForType('offer', FRAME_TIMEOUT_MS).then(asOffer),
    ]);

    expect(ariaOffer.cards).toHaveLength(3);
    expect(bramOffer.cards).toHaveLength(3);
    expect(ariaOffer.catchUp).toBe(0);
    expect(bramOffer.catchUp).toBe(0);
    expect(ariaOffer.expiresInMs).toBeGreaterThan(0);
    // Offers carry no player id: each socket receives only its own cards.
    expect('playerId' in ariaOffer).toBe(false);
    expect('playerId' in bramOffer).toBe(false);

    const picked = ariaOffer.cards[0];
    expect(picked).toBeDefined();
    if (picked === undefined) {
      return;
    }

    aria.client.send({ type: 'pick', playerId: aria.welcome.playerId, cardId: picked.cardId });
    const loadout = asLoadout(
      await aria.client.waitFor(
        (message) =>
          message.type === 'loadout' &&
          message.playerId === aria.welcome.playerId &&
          message.cards.length === 1,
      ),
    );

    expect(loadout.cards).toEqual([{ cardId: picked.cardId, stacks: 1 }]);

    // The other player only ever sees the resulting tag in a snapshot.
    await expect(
      bram.client.waitFor(
        (message) => message.type === 'loadout' && message.playerId === aria.welcome.playerId,
        400,
      ),
    ).rejects.toThrow();

    const tagged = await snapshotWhere(bram.client, (snapshot) =>
      snapshot.players.some(
        (player) => player.id === aria.welcome.playerId && player.tag === picked.tag,
      ),
    );
    const taggedAria = tagged.players.find((player) => player.id === aria.welcome.playerId);
    expect(taggedAria?.tag).toBe(picked.tag);

    aria.client.send({ type: 'ready', playerId: aria.welcome.playerId, ready: true });
    bram.client.send({ type: 'ready', playerId: bram.welcome.playerId, ready: true });

    const [ariaNightTwo, bramNightTwo] = await Promise.all([
      snapshotWhere(
        aria.client,
        (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.night === 2,
      ),
      snapshotWhere(
        bram.client,
        (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.night === 2,
      ),
    ]);
    expect(ariaNightTwo.night).toBe(2);
    expect(bramNightTwo.night).toBe(2);
  });

  it('awards a catch-up pick to a player who joins during night two', async () => {
    const aria = await join('Aria');
    const bram = await join('Bram', aria.welcome.roomCode);

    await Promise.all([
      snapshotWhere(
        aria.client,
        (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.night === 2,
        7000,
      ),
      snapshotWhere(
        bram.client,
        (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.night === 2,
        7000,
      ),
    ]);

    const cass = await join('Cass', aria.welcome.roomCode);
    const offer = asOffer(await cass.client.waitForType('offer', 7000));

    expect(offer.catchUp).toBeGreaterThanOrEqual(1);
    expect(offer.cards).toHaveLength(3);
  });
});
