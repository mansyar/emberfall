import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAMPSITE, STOKE } from '@emberfall/content';
import { MAX_HP, NIGHT_PHASE, type ProtocolMessage, type SnapshotMessage } from '@emberfall/shared';

import {
  FRAME_TIMEOUT_MS,
  TestClient,
  asError,
  asSnapshot,
  asWelcome,
  delay,
  startServer,
  type RunningServer,
} from './helpers.ts';

let harness: RunningServer;
const clients: TestClient[] = [];
let devRequestId = 0;

async function connect(): Promise<TestClient> {
  const client = await TestClient.connect(harness.port);
  clients.push(client);
  return client;
}

async function join() {
  const client = await connect();
  client.send({ type: 'join', roomCode: '', displayName: 'Ada' });
  return { client, welcome: asWelcome(await client.waitForType('welcome')) };
}

function reportState(client: TestClient, playerId: string, x: number, y: number): void {
  client.send({
    type: 'state',
    playerId,
    x,
    y,
    aim: 0,
    vx: 0,
    vy: 0,
    hp: MAX_HP,
    downed: false,
    shield: 0,
  });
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

/** Dev text frames share the socket with the binary protocol. */
async function dev(client: TestClient, command: string): Promise<void> {
  const requestId = `stoke-${++devRequestId}`;
  client.sendText(JSON.stringify({ type: 'dev', command, requestId }));
  const reply = await client.waitForText(
    (text) => text.includes(`"requestId":"${requestId}"`),
    FRAME_TIMEOUT_MS,
  );
  expect(JSON.parse(reply)).toMatchObject({ type: 'devResult', requestId, ok: true });
}

beforeEach(async () => {
  // The dev channel is needed to stage the enemies the flare must pay for;
  // the fixture itself is shared with other suites and stays unchanged.
  harness = await startServer('tests/integration/stoke-entry.ts', { DEV_TOOLS: '1' });
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
});

describe('stoke channel', () => {
  it('credits a real socket stop into the next snapshot', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x, CAMPSITE.fire.y);

    client.send({ type: 'stoke', phase: 'start', charge: 0 });
    await delay(150);
    client.send({ type: 'stoke', phase: 'stop', charge: 100 });

    const charged = await snapshotWhere(client, (snapshot) => snapshot.flareCharge > 0);
    expect(charged.flareCharge).toBeGreaterThan(0);
    expect(charged.flareCharge).toBeLessThanOrEqual(100);
  });

  it('does not credit a duplicate stop while the night is still running', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x, CAMPSITE.fire.y);

    client.send({ type: 'stoke', phase: 'start', charge: 0 });
    await delay(120);
    client.send({ type: 'stoke', phase: 'stop', charge: 100 });

    const charged = await snapshotWhere(client, (snapshot) => snapshot.flareCharge > 0);
    const credited = charged.flareCharge;
    expect(credited).toBeGreaterThan(0);
    expect(credited).toBeLessThanOrEqual(100);

    client.send({ type: 'stoke', phase: 'stop', charge: 100 });
    await expect(client.waitForType('error', 200)).rejects.toThrow();

    const afterDuplicate = await snapshotWhere(
      client,
      (snapshot) => snapshot.flareCharge === credited,
    );
    expect(afterDuplicate.flareCharge).toBe(credited);
    await expect(client.waitForType('flareFired', 200)).rejects.toThrow();
  });

  it('settles a held session at dawn without erroring the late stop', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x, CAMPSITE.fire.y);
    await dev(client, 'clock 600');

    client.send({ type: 'stoke', phase: 'start', charge: 0 });
    await delay(120);
    // Dawn settles the held session first; the client's in-flight stop arrives
    // afterwards and must be a silent no-op rather than an error banner.
    await dev(client, 'skip');

    const flare = await client.waitForType('flareFired', FRAME_TIMEOUT_MS);
    expect(flare.type).toBe('flareFired');

    client.send({ type: 'stoke', phase: 'stop', charge: 100 });
    await expect(client.waitForType('error', 200)).rejects.toThrow();
    await expect(client.waitForType('flareFired', 200)).rejects.toThrow();

    const afterFlare = await snapshotWhere(
      client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.dawn && snapshot.flareCharge === 0,
    );
    expect(afterFlare.flareCharge).toBe(0);
  });

  it('refuses a start reported outside the fire range', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x + 200, CAMPSITE.fire.y);

    client.send({ type: 'stoke', phase: 'start', charge: 0 });

    const error = asError(await client.waitForType('error'));
    expect(error.code).toBe('out_of_range');
  });

  it('spends the charge exactly once at dawn', async () => {
    const { client, welcome } = await join();
    reportState(client, welcome.playerId, CAMPSITE.fire.x, CAMPSITE.fire.y);
    // Keep the night alive while dev commands stage a known field; `skip`
    // below ends it rather than racing the fixture's short clock.
    await dev(client, 'clock 600');

    client.send({ type: 'stoke', phase: 'start', charge: 0 });
    await delay(120);
    client.send({ type: 'stoke', phase: 'stop', charge: 100 });

    const charged = await snapshotWhere(client, (snapshot) => snapshot.flareCharge > 0);
    expect(charged.flareCharge).toBeGreaterThan(0);

    // One staged enemy per tier, with fire HP room so every payout is applied.
    await dev(client, 'pause on');
    await dev(client, 'clear');
    await dev(client, 'set fire - hp 40');
    // Three Swarmlings sit inside every tier, so the payout is deterministic
    // whatever the exact charge: three clears, three embers, nothing above the
    // tier in the field to muddy the count. Asserted against the field we
    // spawned rather than against the tier the reply reports.
    await dev(client, 'spawn swarmling 3');
    await dev(client, 'skip');

    const flare = await client.waitForType('flareFired', FRAME_TIMEOUT_MS);
    expect(flare.type).toBe('flareFired');
    if (flare.type !== 'flareFired') {
      throw new Error('expected a flareFired frame');
    }
    expect(flare.charge).toBeGreaterThan(0);
    expect(flare.cleared).toBe(3);
    expect(flare.emberHeal).toBe(3 * STOKE.emberHealPerCleared);

    const afterFlare = await snapshotWhere(
      client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.dawn && snapshot.flareCharge === 0,
    );
    expect(afterFlare.flareCharge).toBe(0);

    await expect(client.waitForType('flareFired', 150)).rejects.toThrow();
  });
});
