import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NIGHT_PHASE, type ProtocolMessage, type SnapshotMessage } from '@emberfall/shared';

import {
  FRAME_TIMEOUT_MS,
  TestClient,
  asSnapshot,
  asWelcome,
  startServer,
  type RunningServer,
} from './helpers.ts';

/** Ten 180 ms nights plus nine 90 ms dawns finish well inside this ceiling. */
const VICTORY_TIMEOUT_MS = 10_000;

let harness: RunningServer;
const clients: TestClient[] = [];

async function connect(): Promise<TestClient> {
  const client = await TestClient.connect(harness.port);
  clients.push(client);
  return client;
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

/**
 * Resolves whether an `error` frame is still queued for this client. Frames
 * only leave the queue when a waiter claims them, so a rejection that arrived at
 * any point in the run is still there at the end.
 */
async function hasQueuedError(client: TestClient): Promise<boolean> {
  try {
    await client.waitFor((message) => message.type === 'error', 0);
    return true;
  } catch {
    return false;
  }
}

/** Consecutive duplicate nights collapsed, so a tick-by-tick log reads as visits. */
function distinctNights(snapshots: readonly SnapshotMessage[]): number[] {
  const nights: number[] = [];
  for (const snapshot of snapshots) {
    if (nights.at(-1) !== snapshot.night) {
      nights.push(snapshot.night);
    }
  }
  return nights;
}

beforeEach(async () => {
  harness = await startServer('tests/integration/victory-entry.ts');
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
});

describe('full ten-night run (AC-9)', { timeout: 15_000 }, () => {
  it('plays through all ten nights to victory with both players and the fire alive', async () => {
    const aria = await connect();
    const bram = await connect();

    aria.send({ type: 'join', roomCode: '', displayName: 'Aria' });
    const ariaWelcome = asWelcome(await aria.waitForType('welcome'));
    bram.send({ type: 'join', roomCode: ariaWelcome.roomCode, displayName: 'Bram' });
    const bramWelcome = asWelcome(await bram.waitForType('welcome'));

    expect(bramWelcome.roomCode).toBe(ariaWelcome.roomCode);
    expect(bramWelcome.roster.map((entry) => entry.displayName).sort()).toEqual(['Aria', 'Bram']);

    // Both clients start on night 1 before the fast clock moves on.
    const [ariaFirst, bramFirst] = await Promise.all([
      snapshotWhere(aria, (snapshot) => snapshot.night === 1),
      snapshotWhere(bram, (snapshot) => snapshot.night === 1),
    ]);
    expect(ariaFirst.phase).toBe(NIGHT_PHASE.night);
    expect(bramFirst.phase).toBe(NIGHT_PHASE.night);

    // Follow every snapshot until the run ends. Snapshot frames are claimed
    // one at a time so the nights and phases can be observed, not just the end.
    const observed: SnapshotMessage[] = [ariaFirst];
    let victory: SnapshotMessage | undefined;
    const deadline = Date.now() + VICTORY_TIMEOUT_MS;

    while (victory === undefined && Date.now() < deadline) {
      const timeoutMs = Math.max(1, deadline - Date.now());
      const next = asSnapshot(
        await aria.waitFor((message) => message.type === 'snapshot', timeoutMs),
      );
      observed.push(next);
      if (next.phase === NIGHT_PHASE.victory) {
        victory = next;
      }
    }

    if (victory === undefined) {
      throw new Error(`The run did not reach victory within ${VICTORY_TIMEOUT_MS} ms`);
    }

    expect(victory.ended).toBe(true);
    expect(victory.phase).toBe(NIGHT_PHASE.victory);
    expect(victory.night).toBe(10);
    expect(victory.players.map((player) => player.name).sort()).toEqual(['Aria', 'Bram']);
    expect(victory.fireHp).toBeGreaterThan(0);
    expect(victory.fireHp).toBeLessThanOrEqual(victory.fireMaxHp);

    const nights = distinctNights(observed);
    for (let index = 1; index < nights.length; index += 1) {
      expect(nights[index]).toBeGreaterThan(nights[index - 1] ?? 0);
    }
    expect(nights[0]).toBe(1);
    expect(nights.at(-1)).toBe(10);
    expect(observed.some((snapshot) => snapshot.phase === NIGHT_PHASE.dawn)).toBe(true);

    // The teammate saw the same ending; `#ended` is a client concern, not this test.
    const bramVictory = await snapshotWhere(
      bram,
      (snapshot) => snapshot.phase === NIGHT_PHASE.victory,
    );
    expect(bramVictory.ended).toBe(true);
    expect(bramVictory.night).toBe(victory.night);
    expect(bramVictory.phase).toBe(victory.phase);

    expect(await hasQueuedError(aria)).toBe(false);
    expect(await hasQueuedError(bram)).toBe(false);
  });
});
