import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAMPSITE, PISTOL, SHADE } from '@emberfall/content';
import {
  MAX_HP,
  circleIntersectsRect,
  type HitResultMessage,
  type ProtocolMessage,
  type ShotEventMessage,
  type SnapshotEnemy,
  type SnapshotMessage,
} from '@emberfall/shared';

import { PLAYER_RADIUS_PX, SHOT_ORIGIN_TOLERANCE_PX } from '../../server/src/sim/world.ts';
import {
  TestClient,
  asSnapshot,
  asWelcome,
  delay,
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

function asShotEvent(message: ProtocolMessage): ShotEventMessage {
  if (message.type !== 'shotEvent') {
    throw new Error(`Expected a shotEvent frame, received ${message.type}`);
  }
  return message;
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

function insideArenaAndClear(x: number, y: number): boolean {
  const insetX = CAMPSITE.width - PLAYER_RADIUS_PX;
  const insetY = CAMPSITE.height - PLAYER_RADIUS_PX;
  if (x < PLAYER_RADIUS_PX || x > insetX || y < PLAYER_RADIUS_PX || y > insetY) {
    return false;
  }
  return CAMPSITE.obstacles.every(
    (obstacle) => !circleIntersectsRect({ x, y }, PLAYER_RADIUS_PX, obstacle),
  );
}

/** Finds a legal player position exactly `distancePx` from an enemy. */
function pointAtDistance(enemy: SnapshotEnemy, distancePx: number): { x: number; y: number } {
  for (let step = 0; step < 16; step += 1) {
    const angle = (step * Math.PI) / 8;
    const x = enemy.x + Math.cos(angle) * distancePx;
    const y = enemy.y + Math.sin(angle) * distancePx;
    if (insideArenaAndClear(x, y)) {
      return { x, y };
    }
  }
  throw new Error(`No legal point ${distancePx} px from enemy ${enemy.id}`);
}

beforeEach(async () => {
  harness = await startServer();
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  await harness.close();
});

describe('accepted hit reports', () => {
  it('kills a Shade with three hits and counts the kill (AC-2)', async () => {
    const first = await join('Ada');
    await join('Bo', first.welcome.roomCode);

    const snapshot = await snapshotWhere(
      first.client,
      (candidate) => candidate.players.length === 2 && candidate.enemies.length > 0,
    );
    const target = snapshot.enemies[0];
    if (target === undefined) {
      throw new Error('The room must have spawned a Shade.');
    }
    const from = pointTowardCentre(target, 100);
    reportState(first.client, first.welcome.playerId, from.x, from.y);

    for (let seq = 1; seq <= 3; seq += 1) {
      first.client.send({
        type: 'hit',
        playerId: first.welcome.playerId,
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
          await first.client.waitFor(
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

    const after = await snapshotWhere(
      first.client,
      (candidate) => !candidate.enemies.some((enemy) => enemy.id === target.id),
    );
    const killer = after.players.find((player) => player.id === first.welcome.playerId);
    expect(killer?.kills).toBe(1);
  });

  it('rejects a forged shot origin far from the server-tracked avatar (N1)', async () => {
    const { client, welcome } = await join('Ada');
    const snapshot = await snapshotWhere(client, (candidate) => candidate.enemies.length > 0);
    const target = snapshot.enemies[0];
    if (target === undefined) {
      throw new Error('The room must have spawned a Shade.');
    }

    const far = pointAtDistance(target, PISTOL.range + 180);
    reportState(client, welcome.playerId, far.x, far.y);
    const placed = await snapshotWhere(client, (candidate) => {
      const player = candidate.players.find((entry) => entry.id === welcome.playerId);
      const enemy = candidate.enemies.find((entry) => entry.id === target.id);
      return (
        player !== undefined &&
        enemy !== undefined &&
        Math.hypot(player.x - far.x, player.y - far.y) < 1 &&
        Math.hypot(enemy.x - player.x, enemy.y - player.y) > PISTOL.range
      );
    });
    const placedEnemy = placed.enemies.find((enemy) => enemy.id === target.id);
    if (placedEnemy === undefined) {
      throw new Error('The target vanished before the hit report.');
    }

    // The client claims a muzzle 100 px from the Shade; the server anchors the
    // origin to the avatar and measures range from there.
    const origin = pointTowardCentre(target, 100);
    client.send({
      type: 'shot',
      playerId: welcome.playerId,
      seq: 1,
      x: origin.x,
      y: origin.y,
      aim: 0,
      weaponId: PISTOL.wireId,
    });
    client.send({
      type: 'hit',
      playerId: welcome.playerId,
      enemyId: target.id,
      seq: 1,
      damage: PISTOL.damage,
    });

    const result = asHitResult(
      await client.waitFor((message) => message.type === 'hitResult' && message.seq === 1),
    );
    expect(result.accepted).toBe(false);
    expect(result.enemyHp).toBe(placedEnemy.hp);

    const later = await snapshotWhere(client, (candidate) => candidate.tick > placed.tick);
    const unchanged = later.enemies.find((enemy) => enemy.id === target.id);
    expect(unchanged?.hp).toBe(placedEnemy.hp);
  });

  it('accepts a hit fired from the real 8 px muzzle inside pistol range (N1)', async () => {
    const { client, welcome } = await join('Ada');
    const snapshot = await snapshotWhere(client, (candidate) => candidate.enemies.length > 0);
    const target = snapshot.enemies[0];
    if (target === undefined) {
      throw new Error('The room must have spawned a Shade.');
    }

    const avatar = pointAtDistance(target, PISTOL.range - 40);
    reportState(client, welcome.playerId, avatar.x, avatar.y);
    await snapshotWhere(client, (candidate) => {
      const player = candidate.players.find((entry) => entry.id === welcome.playerId);
      return player !== undefined && Math.hypot(player.x - avatar.x, player.y - avatar.y) < 1;
    });

    const dx = target.x - avatar.x;
    const dy = target.y - avatar.y;
    const distance = Math.hypot(dx, dy);
    const origin = {
      x: avatar.x + (dx / distance) * 8,
      y: avatar.y + (dy / distance) * 8,
    };
    client.send({
      type: 'shot',
      playerId: welcome.playerId,
      seq: 1,
      x: origin.x,
      y: origin.y,
      aim: Math.atan2(dy, dx),
      weaponId: PISTOL.wireId,
    });
    client.send({
      type: 'hit',
      playerId: welcome.playerId,
      enemyId: target.id,
      seq: 1,
      damage: PISTOL.damage,
    });

    const result = asHitResult(
      await client.waitFor((message) => message.type === 'hitResult' && message.seq === 1),
    );
    expect(result.accepted).toBe(true);
    expect(result.killed).toBe(false);
  });
});

describe('shot fanout', () => {
  it('relays a shot to the rest of the room but not the sender (P4.T1)', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);

    // The server relays the origin it clamps to the tracked avatar, so the
    // reported muzzle has to be inside tolerance for this expected frame.
    reportState(first.client, first.welcome.playerId, 320, 240);
    await snapshotWhere(first.client, (candidate) => {
      const player = candidate.players.find((entry) => entry.id === first.welcome.playerId);
      return player !== undefined && Math.hypot(player.x - 320, player.y - 240) < 1;
    });

    first.client.send({
      type: 'shot',
      playerId: first.welcome.playerId,
      seq: 7,
      x: 320,
      y: 240,
      aim: 1.25,
      weaponId: PISTOL.wireId,
    });

    const event = asShotEvent(
      await second.client.waitFor((message) => message.type === 'shotEvent' && message.seq === 7),
    );
    expect(event).toEqual({
      type: 'shotEvent',
      playerId: first.welcome.playerId,
      seq: 7,
      x: 320,
      y: 240,
      aim: 1.25,
      weaponId: PISTOL.wireId,
    });

    await expect(
      first.client.waitFor((message) => message.type === 'shotEvent', 300),
    ).rejects.toThrow();
  });

  it('relays the clamped origin for a forged shot muzzle (P3.T1)', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.welcome.roomCode);
    const avatar = { x: 480, y: 300 };

    reportState(first.client, first.welcome.playerId, avatar.x, avatar.y);
    const placed = await snapshotWhere(first.client, (candidate) => {
      const player = candidate.players.find((entry) => entry.id === first.welcome.playerId);
      return player !== undefined && Math.hypot(player.x - avatar.x, player.y - avatar.y) < 1;
    });
    const shooter = placed.players.find((entry) => entry.id === first.welcome.playerId);
    if (shooter === undefined) {
      throw new Error('The shooter vanished before the shot report.');
    }

    // A muzzle far outside tolerance must never reach the other players.
    first.client.send({
      type: 'shot',
      playerId: first.welcome.playerId,
      seq: 11,
      x: 5000,
      y: -500,
      aim: 0.5,
      weaponId: PISTOL.wireId,
    });

    const event = asShotEvent(
      await second.client.waitFor((message) => message.type === 'shotEvent' && message.seq === 11),
    );
    expect(event.x).toBeCloseTo(shooter.x, 1);
    expect(event.y).toBeCloseTo(shooter.y, 1);
    expect(Math.hypot(event.x - shooter.x, event.y - shooter.y)).toBeLessThanOrEqual(
      SHOT_ORIGIN_TOLERANCE_PX,
    );
    expect(event.aim).toBe(0.5);
  });
});

describe('rejected hit reports', () => {
  it('rejects a hit on the killed enemy and leaves survivors untouched (AC-3)', async () => {
    const { client, welcome } = await join('Ada');
    const snapshot = await snapshotWhere(client, (candidate) => candidate.enemies.length >= 2);
    const target = snapshot.enemies[0];
    if (target === undefined) {
      throw new Error('The room must have spawned a Shade.');
    }

    const from = pointTowardCentre(target, 100);
    reportState(client, welcome.playerId, from.x, from.y);

    for (let seq = 1; seq <= 3; seq += 1) {
      client.send({
        type: 'hit',
        playerId: welcome.playerId,
        enemyId: target.id,
        seq,
        damage: PISTOL.damage,
      });
      await client.waitFor((message) => message.type === 'hitResult' && message.seq === seq);
      if (seq < 3) {
        await delay(50);
      }
    }

    const afterKill = await snapshotWhere(
      client,
      (candidate) => !candidate.enemies.some((enemy) => enemy.id === target.id),
    );
    const survivorHp = new Map(afterKill.enemies.map((enemy) => [enemy.id, enemy.hp]));
    expect(survivorHp.size).toBeGreaterThan(0);

    client.send({
      type: 'hit',
      playerId: welcome.playerId,
      enemyId: target.id,
      seq: 4,
      damage: PISTOL.damage,
    });
    const rejected = asHitResult(
      await client.waitFor((message) => message.type === 'hitResult' && message.seq === 4),
    );
    expect(rejected.accepted).toBe(false);
    expect(rejected.enemyHp).toBe(0);
    expect(rejected.killed).toBe(false);

    const later = await snapshotWhere(client, (candidate) => candidate.tick > afterKill.tick);
    for (const [enemyId, hp] of survivorHp) {
      const survivor = later.enemies.find((enemy) => enemy.id === enemyId);
      expect(survivor?.hp).toBe(hp);
    }
  });

  it('rejects a hit from beyond pistol range and leaves HP untouched (AC-3)', async () => {
    const { client, welcome } = await join('Ada');
    const snapshot = await snapshotWhere(client, (candidate) => candidate.enemies.length > 0);
    const target = snapshot.enemies[0];
    if (target === undefined) {
      throw new Error('The room must have spawned a Shade.');
    }

    const from = pointAtDistance(target, PISTOL.range + 80);
    reportState(client, welcome.playerId, from.x, from.y);

    const placed = await snapshotWhere(client, (candidate) => {
      const player = candidate.players.find((entry) => entry.id === welcome.playerId);
      const enemy = candidate.enemies.find((entry) => entry.id === target.id);
      return (
        player !== undefined &&
        enemy !== undefined &&
        Math.hypot(player.x - from.x, player.y - from.y) < 1 &&
        Math.hypot(enemy.x - player.x, enemy.y - player.y) > PISTOL.range
      );
    });
    const placedEnemy = placed.enemies.find((enemy) => enemy.id === target.id);
    if (placedEnemy === undefined) {
      throw new Error('The target vanished before the hit report.');
    }

    client.send({
      type: 'hit',
      playerId: welcome.playerId,
      enemyId: target.id,
      seq: 1,
      damage: PISTOL.damage,
    });
    const rejected = asHitResult(
      await client.waitFor((message) => message.type === 'hitResult' && message.seq === 1),
    );
    expect(rejected.accepted).toBe(false);
    expect(rejected.enemyHp).toBe(placedEnemy.hp);

    const later = await snapshotWhere(client, (candidate) => candidate.tick > placed.tick);
    const unchanged = later.enemies.find((enemy) => enemy.id === target.id);
    expect(unchanged?.hp).toBe(placedEnemy.hp);
  });

  it('rejects a repeated hit on one body for the same shot sequence (F1)', async () => {
    const { client, welcome } = await join('Ada');
    const snapshot = await snapshotWhere(client, (candidate) => candidate.enemies.length > 0);
    const target = snapshot.enemies[0];
    if (target === undefined) {
      throw new Error('The room must have spawned a Shade.');
    }

    const from = pointTowardCentre(target, 100);
    reportState(client, welcome.playerId, from.x, from.y);

    client.send({
      type: 'shot',
      playerId: welcome.playerId,
      seq: 1,
      x: from.x,
      y: from.y,
      aim: 0,
      weaponId: PISTOL.wireId,
    });
    client.send({
      type: 'hit',
      playerId: welcome.playerId,
      enemyId: target.id,
      seq: 1,
      damage: PISTOL.damage,
    });

    const first = asHitResult(
      await client.waitFor((message) => message.type === 'hitResult' && message.seq === 1),
    );
    expect(first.accepted).toBe(true);

    client.send({
      type: 'hit',
      playerId: welcome.playerId,
      enemyId: target.id,
      seq: 1,
      damage: PISTOL.damage,
    });
    const repeat = asHitResult(
      await client.waitFor((message) => message.type === 'hitResult' && message.seq === 1),
    );
    expect(repeat).toMatchObject({ accepted: false, enemyHp: first.enemyHp });
  });
});
