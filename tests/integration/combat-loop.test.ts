import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAMPSITE, EMBER_PISTOL, PISTOL, SCATTER, SHADE } from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  MAX_HP,
  type BossAttackMessage,
  type HitResultMessage,
  type ProtocolMessage,
  type SnapshotEnemy,
  type SnapshotMessage,
} from '@emberfall/shared';

import {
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
  timeoutMs = 3000,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message: ProtocolMessage) => message.type === 'snapshot' && predicate(message),
      timeoutMs,
    )
    .then(asSnapshot);
}

function asHitResult(message: ProtocolMessage): HitResultMessage {
  if (message.type !== 'hitResult') {
    throw new Error(`Expected a hitResult frame, received ${message.type}`);
  }
  return message;
}

function asBossAttack(message: ProtocolMessage): BossAttackMessage {
  if (message.type !== 'bossAttack') {
    throw new Error(`Expected a bossAttack frame, received ${message.type}`);
  }
  return message;
}

function reportState(
  client: TestClient,
  playerId: string,
  position: { readonly x: number; readonly y: number },
  hp = MAX_HP,
  downed = false,
): void {
  client.send({
    type: 'state',
    playerId,
    x: position.x,
    y: position.y,
    aim: 0,
    vx: 0,
    vy: 0,
    hp,
    downed,
    shield: 0,
  });
}

/** A point `distancePx` from the enemy on the line toward the arena centre. */
function pointTowardCentre(enemy: SnapshotEnemy, distancePx: number): { x: number; y: number } {
  const dx = CAMPSITE.width / 2 - enemy.x;
  const dy = CAMPSITE.height / 2 - enemy.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return { x: enemy.x + distancePx, y: enemy.y };
  }
  return { x: enemy.x + (dx / length) * distancePx, y: enemy.y + (dy / length) * distancePx };
}

beforeEach(async () => {
  harness = await startServer();
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
  await bossHarness?.close();
  bossHarness = undefined;
});

describe('combat loop (AC-1, AC-9)', () => {
  it('joins, shoots one Shade down, and survives the room ending', async () => {
    // 1. Aria creates the room; Bram joins it. Bram's welcome carries both names.
    const aria = await join('Aria');
    const bram = await join('Bram', aria.welcome.roomCode);

    expect(bram.welcome.roomCode).toBe(aria.welcome.roomCode);
    expect(bram.welcome.roster.map((entry) => entry.displayName).sort()).toEqual(['Aria', 'Bram']);
    expect(aria.welcome.roster.map((entry) => entry.displayName)).toEqual(['Aria']);

    // 2. Both clients see the same tick: same enemies, fire, and a running room.
    const bramSnapshot = await snapshotWhere(
      bram.client,
      (snapshot) => snapshot.players.length === 2 && snapshot.enemies.length > 0,
    );
    const ariaSnapshot = await snapshotWhere(
      aria.client,
      (snapshot) => snapshot.tick === bramSnapshot.tick,
    );

    expect(ariaSnapshot.enemies).toEqual(bramSnapshot.enemies);
    expect(ariaSnapshot.fireHp).toBe(bramSnapshot.fireHp);
    expect(ariaSnapshot.fireMaxHp).toBe(bramSnapshot.fireMaxHp);
    expect(bramSnapshot.fireHp).toBe(CAMPSITE.fire.hp);
    expect(bramSnapshot.fireMaxHp).toBe(CAMPSITE.fire.hp);
    expect(bramSnapshot.ended).toBe(false);

    const target = bramSnapshot.enemies[0];
    if (target === undefined) {
      throw new Error('The room must have spawned a Shade.');
    }
    expect(target.kind).toBe(SHADE.kind);
    expect(target.hp).toBe(SHADE.hp);

    // 3. Three pistol rounds (8 damage each) shoot one Shade down for Aria.
    const from = pointTowardCentre(target, 100);
    reportState(aria.client, aria.welcome.playerId, from);

    for (let seq = 1; seq <= 3; seq += 1) {
      aria.client.send({
        type: 'hit',
        playerId: aria.welcome.playerId,
        enemyId: target.id,
        seq,
        damage: PISTOL.damage,
      });
      if (seq < 3) {
        await delay(50);
      }
    }

    const results: HitResultMessage[] = [];
    for (let seq = 1; seq <= 3; seq += 1) {
      results.push(
        asHitResult(
          await aria.client.waitFor(
            (message) => message.type === 'hitResult' && message.seq === seq,
          ),
        ),
      );
    }

    expect(results.map((result) => result.accepted)).toEqual([true, true, true]);
    expect(results.map((result) => result.enemyHp)).toEqual([
      SHADE.hp - PISTOL.damage,
      SHADE.hp - 2 * PISTOL.damage,
      0,
    ]);
    expect(results.map((result) => result.killed)).toEqual([false, false, true]);

    const afterKill = await snapshotWhere(
      aria.client,
      (snapshot) => !snapshot.enemies.some((enemy) => enemy.id === target.id),
    );
    const killer = afterKill.players.find((player) => player.id === aria.welcome.playerId);
    expect(killer?.kills).toBe(1);

    // 4. Both players go down; the room ends once nobody is left standing.
    reportState(aria.client, aria.welcome.playerId, from, 0, true);
    reportState(bram.client, bram.welcome.playerId, { x: 400, y: 300 }, 0, true);

    const ariaEnded = await snapshotWhere(aria.client, (snapshot) => snapshot.ended);
    const bramEnded = await snapshotWhere(bram.client, (snapshot) => snapshot.ended);
    expect(ariaEnded.players).toHaveLength(2);
    expect(bramEnded.players).toHaveLength(2);

    // 5. Neither client saw an error, and the roster still holds both players.
    await expect(aria.client.waitFor((message) => message.type === 'error', 300)).rejects.toThrow();
    await expect(bram.client.waitFor((message) => message.type === 'error', 300)).rejects.toThrow();
    expect(bramEnded.players.map((player) => player.name).sort()).toEqual(['Aria', 'Bram']);
  });
});

describe('weapon wire state (FR-3, AC-2)', () => {
  it('reports and relays the server-authoritative active weapon', async () => {
    bossHarness = await startServer('tests/integration/dawn-entry.ts', { DEV_TOOLS: '1' });
    const aria = await join('Aria');
    const bram = await join('Bram', aria.welcome.roomCode);

    const initial = await snapshotWhere(aria.client, (snapshot) => snapshot.players.length === 2);
    expect(initial.players.every((player) => player.weaponId === EMBER_PISTOL.wireId)).toBe(true);

    aria.client.sendText(JSON.stringify({ type: 'dev', command: 'card w_scatter' }));
    await aria.client.waitForText((text) => text.includes('"devResult"'));

    const equipped = await snapshotWhere(
      bram.client,
      (snapshot) =>
        snapshot.players.find((player) => player.id === aria.welcome.playerId)?.weaponId ===
        SCATTER.wireId,
    );
    expect(equipped.players.find((player) => player.id === bram.welcome.playerId)?.weaponId).toBe(
      EMBER_PISTOL.wireId,
    );

    aria.client.send({
      type: 'shot',
      playerId: aria.welcome.playerId,
      seq: 1,
      x: 640,
      y: 300,
      aim: 0,
      weaponId: EMBER_PISTOL.wireId,
    });
    const shot = await bram.client.waitFor(
      (message) => message.type === 'shotEvent' && message.seq === 1,
    );
    expect(shot).toMatchObject({ type: 'shotEvent', weaponId: SCATTER.wireId });
  });
});

describe('boss attack frames (AC-8)', () => {
  it('broadcasts one encoded bossAttack frame when the Warden starts an attack', async () => {
    bossHarness = await startServer('tests/integration/boss-entry.ts', { DEV_TOOLS: '1' });
    const ada = await join('Ada');

    await snapshotWhere(
      ada.client,
      (snapshot) => snapshot.night === 5 && snapshot.boss !== null,
      6000,
    );

    // The fixture's night five is 15 s. Give the Warden time to reach its
    // standoff, then run four times faster so the attack lands within the test.
    for (const command of ['clock 60', 'timescale 4']) {
      ada.client.sendText(JSON.stringify({ type: 'dev', command }));
      await ada.client.waitForText((text) => text.includes('"devResult"'));
    }

    const attack = asBossAttack(await ada.client.waitForType('bossAttack', 12000));
    expect(attack.attackId).toBeGreaterThan(0);
    expect([BOSS_ATTACK_KIND.bash, BOSS_ATTACK_KIND.wall, BOSS_ATTACK_KIND.summon]).toContain(
      attack.attackKind,
    );
    expect(attack.impactAtMs).toBeGreaterThan(attack.startedAtMs);
    expect(attack.startedAtMs).toBeGreaterThanOrEqual(0);
    expect(attack.x).toBeGreaterThan(0);
    expect(attack.y).toBeGreaterThan(0);
    expect(attack.arcDeg).toBeGreaterThan(0);
  }, 20_000);
});
