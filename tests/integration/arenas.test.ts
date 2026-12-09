import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CHAPEL, POND, SHADE, bossByKind } from '@emberfall/content';
import { MESSAGE_TAG, PLAYER_RADIUS_PX, PROTOCOL_VERSION, createRng } from '@emberfall/shared';

import { spawnBoss } from '../../server/src/sim/boss.ts';
import { spawnEnemy } from '../../server/src/sim/enemies.ts';
import { snapshotHazards } from '../../server/src/sim/hazards.ts';
import {
  applyReport,
  createWorld,
  ensurePlayer,
  startCombat,
  stepWorld,
  type EnemyContactEvent,
  type EnemyState,
  type WorldState,
} from '../../server/src/sim/world.ts';

import { TestClient, asSnapshot, asWelcome, startServer, type RunningServer } from './helpers.ts';

const TICK_MS = 50;

/** Chapel pillar rectangles are obstacles[0..5]; debris anchors sit off their centres. */
const CHAPEL_PILLAR_CENTRES = CHAPEL.obstacles.slice(0, 6).map((rect) => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
}));

/** Debris anchors land this far from the pillar centre, toward the fire (half-width 24 + 12). */
const CHAPEL_DEBRIS_ANCHOR_OFFSET_PX = 36;

/** Index of the pillar centre nearest a point, so anchors map back to their pillar. */
function nearestPillarIndex(point: { x: number; y: number }): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  CHAPEL_PILLAR_CENTRES.forEach((centre, index) => {
    const distance = Math.hypot(point.x - centre.x, point.y - centre.y);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

/**
 * A collision-reachable spot hugging the fire-facing side of a pillar: the
 * 24 px half-width plus the body radius plus 2 px of clearance, measured
 * from the centre toward the fire.
 */
function faceHuggingSpot(centre: { x: number; y: number }, bodyRadiusPx: number) {
  const dx = CHAPEL.fire.x - centre.x;
  const dy = CHAPEL.fire.y - centre.y;
  const length = Math.hypot(dx, dy);
  const distancePx = 24 + bodyRadiusPx + 2;
  return { x: centre.x + (dx / length) * distancePx, y: centre.y + (dy / length) * distancePx };
}

let harness: RunningServer;
const clients: TestClient[] = [];

async function connect(): Promise<TestClient> {
  const client = await TestClient.connect(harness.port);
  clients.push(client);
  return client;
}

beforeEach(async () => {
  harness = await startServer();
});

afterEach(async () => {
  for (const client of clients) {
    client.close();
  }
  clients.length = 0;
  await harness.close();
});

async function readRoomCount(): Promise<number> {
  const response = await fetch(`${harness.origin}/health`);
  const body: unknown = await response.json();
  if (typeof body !== 'object' || body === null) {
    throw new Error('/health did not return an object');
  }
  const rooms = Reflect.get(body, 'rooms');
  if (typeof rooms !== 'number') {
    throw new Error('/health is missing its room count');
  }
  return rooms;
}

/** A raw v17 join frame: empty code/name/token strings, preset byte, arena byte, identity string. */
function rawJoinFrame(presetByte: number, arenaByte: number): Uint8Array {
  const writer = (value: string) => {
    const encoded = new TextEncoder().encode(value);
    return [encoded.length & 0xff, encoded.length >> 8, ...encoded];
  };
  const body = new Uint8Array([
    PROTOCOL_VERSION,
    MESSAGE_TAG.join,
    ...writer(''),
    ...writer('Ada'),
    ...writer(''),
    presetByte,
    arenaByte,
    ...writer(''),
  ]);
  const frame = new Uint8Array(4 + body.byteLength);
  new DataView(frame.buffer).setUint32(0, body.byteLength, true);
  frame.set(body, 4);
  return frame;
}

describe('arena locking over the wire (AC-2)', () => {
  it('locks a chapel create onto welcome and snapshot', async () => {
    const client = await connect();
    client.send({ type: 'join', roomCode: '', displayName: 'Ada', arenaId: 'chapel' });

    const welcome = asWelcome(await client.waitForType('welcome'));
    expect(welcome.arenaId).toBe('chapel');

    const snapshot = asSnapshot(await client.waitForType('snapshot'));
    expect(snapshot.arenaId).toBe('chapel');
  });

  it('defaults a create with no arena to the campsite', async () => {
    const client = await connect();
    client.send({ type: 'join', roomCode: '', displayName: 'Ada' });

    const welcome = asWelcome(await client.waitForType('welcome'));
    expect(welcome.arenaId).toBe('campsite');

    const snapshot = asSnapshot(await client.waitForType('snapshot'));
    expect(snapshot.arenaId).toBe('campsite');
    expect(snapshot.hazards ?? []).toEqual([]);
  });

  it('ignores an arena sent when joining by code', async () => {
    const creator = await connect();
    creator.send({ type: 'join', roomCode: '', displayName: 'Ada', arenaId: 'chapel' });
    const created = asWelcome(await creator.waitForType('welcome'));
    expect(created.arenaId).toBe('chapel');

    const guest = await connect();
    guest.send({
      type: 'join',
      roomCode: created.roomCode,
      displayName: 'Bo',
      arenaId: 'pond',
    });
    const welcomed = asWelcome(await guest.waitForType('welcome'));
    expect(welcomed.arenaId).toBe('chapel');

    const snapshot = asSnapshot(await guest.waitForType('snapshot'));
    expect(snapshot.arenaId).toBe('chapel');
  });

  it('treats an unknown arena byte on create as the campsite', async () => {
    const client = await connect();
    client.sendRaw(rawJoinFrame(2, 9));

    const welcome = asWelcome(await client.waitForType('welcome'));
    expect(welcome.arenaId).toBe('campsite');
    expect(await readRoomCount()).toBe(1);
  });
});

/** A started world with one player whose roster position the test can move. */
function arenaWorld(arenaId: 'campsite' | 'chapel' | 'pond', seed: number) {
  const world = createWorld(createRng(seed), { arenaId, preset: 'blaze' });
  const state = ensurePlayer(world, 'p1');
  const position = { x: 640, y: 380 };
  startCombat(world, [{ id: 'p1', ...position }]);
  return { world, state, position };
}

function rosterOf(position: { x: number; y: number }) {
  return [{ id: 'p1', x: position.x, y: position.y }];
}

interface StepLog {
  readonly contacts: EnemyContactEvent[];
  readonly simTimeMs: number;
}

/** Steps the world `ticks` times at 50 ms, collecting every emitted contact. */
function stepTicks(
  world: WorldState,
  position: { x: number; y: number },
  ticks: number,
  startTick: number,
  onTick?: () => void,
): { log: StepLog[]; nextTick: number } {
  const log: StepLog[] = [];
  let tick = startTick;
  for (let index = 0; index < ticks; index += 1) {
    onTick?.();
    const contacts = stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
    log.push({ contacts, simTimeMs: world.simTimeMs });
    tick += 1;
  }
  return { log, nextTick: tick };
}

function enemyAt(x: number, y: number, id = 9001): EnemyState {
  return {
    id,
    kind: SHADE.kind,
    x,
    y,
    hp: SHADE.hp,
    maxHp: SHADE.hp,
    behavior: SHADE.behavior,
    nextContactAtMs: 0,
    nextAttackAtMs: 0,
    fuseAtMs: 0,
    burn: null,
  };
}

function firstBossConfig() {
  for (let kind = 1; kind <= 8; kind += 1) {
    const config = bossByKind(kind);
    if (config !== undefined) {
      return config;
    }
  }
  throw new Error('content ships no boss');
}

function insideRect(
  point: { x: number; y: number },
  rect: { x: number; y: number; width: number; height: number },
) {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

describe('chapel obstacles and spawns (AC-3)', () => {
  it('resolves a reported player position out of a chapel pillar', () => {
    const { world } = arenaWorld('chapel', 11);
    ensurePlayer(world, 'p1');
    const pillar = CHAPEL.obstacles[0];
    if (pillar === undefined) {
      throw new Error('chapel ships no pillar');
    }
    const centre = { x: pillar.x + pillar.width / 2, y: pillar.y + pillar.height / 2 };
    const resolved = applyReport(world, centre, {
      playerId: 'p1',
      x: centre.x,
      y: centre.y,
      hp: 100,
      downed: false,
    });
    expect(insideRect(resolved, pillar)).toBe(false);
  });

  it('blocks an enemy projectile at a chapel pillar', () => {
    const { world, position } = arenaWorld('chapel', 12);
    position.x = 200;
    position.y = 200;
    world.projectiles = [
      {
        id: 1,
        kind: 0,
        x: 870,
        y: 380,
        vx: 200,
        vy: 0,
        radius: 6,
        damage: 10,
        expiresAtMs: 1_000_000,
        sourceEnemyId: 99,
      },
    ];
    stepTicks(world, position, 1, 0);
    expect(world.projectiles).toEqual([]);
  });

  it('spawns enemies only at chapel spawn points', () => {
    const { world, position } = arenaWorld('chapel', 13);
    for (let spawned = 0; spawned < 8; spawned += 1) {
      const enemy = spawnEnemy(world, SHADE.kind, rosterOf(position));
      expect(enemy).not.toBeNull();
      if (enemy === null) {
        continue;
      }
      const nearest = Math.min(
        ...CHAPEL.spawnPoints.map((point) => Math.hypot(enemy.x - point.x, enemy.y - point.y)),
      );
      expect(nearest).toBeLessThan(80);
    }
  });

  it('routes the flow field around a chapel pillar', () => {
    const { world, position } = arenaWorld('chapel', 14);
    const pillar = CHAPEL.obstacles[0];
    if (pillar === undefined) {
      throw new Error('chapel ships no pillar');
    }
    const enemy = enemyAt(1000, 380);
    world.enemies = [enemy];
    let tick = 0;
    for (let step = 0; step < 400 && enemy.x >= pillar.x; step += 1) {
      stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
      tick += 1;
      // Resolution rests the body exactly at radius distance (touching
      // counts as intersecting), so the invariant is strict non-penetration.
      const closestX = Math.min(Math.max(enemy.x, pillar.x), pillar.x + pillar.width);
      const closestY = Math.min(Math.max(enemy.y, pillar.y), pillar.y + pillar.height);
      const dx = enemy.x - closestX;
      const dy = enemy.y - closestY;
      expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(SHADE.radius * SHADE.radius - 1e-6);
    }
    expect(enemy.x).toBeLessThan(pillar.x);
  });
});

describe('chapel falling debris (AC-4)', () => {
  it('telegraphs three pillar strikes, damages players and adds-capped enemies, spares the boss, and repeats', () => {
    const { world, state, position } = arenaWorld('chapel', 42);
    world.fireHp = 100_000;
    world.fireMaxHp = 100_000;

    // Probe until the first telegraph appears; nobody stands at an anchor yet.
    let tick = 0;
    let telegraph = snapshotHazards(world);
    let firstTelegraphAtMs = -1;
    for (let step = 0; step < 600 && telegraph.length === 0; step += 1) {
      stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
      tick += 1;
      telegraph = snapshotHazards(world);
      if (telegraph.length > 0 && firstTelegraphAtMs < 0) {
        firstTelegraphAtMs = world.simTimeMs;
      }
    }
    expect(firstTelegraphAtMs).toBeGreaterThan(0);
    expect(telegraph).toHaveLength(3);
    expect(telegraph.every((hazard) => hazard.kind === 'debris')).toBe(true);
    expect(telegraph.every((hazard) => hazard.phase === 'telegraph')).toBe(true);
    expect(telegraph.every((hazard) => hazard.radiusPx === 24)).toBe(true);
    expect(
      telegraph.every((hazard) => hazard.phaseRemainingMs > 0 && hazard.phaseRemainingMs <= 1500),
    ).toBe(true);
    const anchors = telegraph.map((hazard) => ({ x: hazard.xPx, y: hazard.yPx }));
    expect(new Set(anchors.map((anchor) => `${anchor.x},${anchor.y}`)).size).toBe(3);
    // Anchors sit off the pillar centres on reachable fire-side floor: about
    // 36 px from their own pillar centre, from three distinct pillars, and
    // outside every obstacle rect.
    const anchorPillarIndices = anchors.map((anchor) => nearestPillarIndex(anchor));
    expect(new Set(anchorPillarIndices).size).toBe(3);
    for (const [index, anchor] of anchors.entries()) {
      const centre = CHAPEL_PILLAR_CENTRES[anchorPillarIndices[index] ?? -1];
      if (centre === undefined) {
        throw new Error('anchor has no pillar');
      }
      expect(Math.hypot(anchor.x - centre.x, anchor.y - centre.y)).toBeCloseTo(
        CHAPEL_DEBRIS_ANCHOR_OFFSET_PX,
        6,
      );
      expect(CHAPEL.obstacles.some((rect) => insideRect(anchor, rect))).toBe(false);
    }

    // Stand a player, a trash enemy, and the boss at collision-reachable
    // face-hugging spots by the first anchor's pillar (its fire-facing side).
    const anchor = anchors[0];
    if (anchor === undefined) {
      throw new Error('telegraph has no anchor');
    }
    const pillarCentre = CHAPEL_PILLAR_CENTRES[anchorPillarIndices[0] ?? -1];
    if (pillarCentre === undefined) {
      throw new Error('anchor has no pillar');
    }
    const playerSpot = faceHuggingSpot(pillarCentre, PLAYER_RADIUS_PX);
    const enemySpot = faceHuggingSpot(pillarCentre, SHADE.radius);
    const bossConfig = firstBossConfig();
    const bossSpot = faceHuggingSpot(pillarCentre, bossConfig.radius);
    expect(CHAPEL.obstacles.some((rect) => insideRect(playerSpot, rect))).toBe(false);
    expect(CHAPEL.obstacles.some((rect) => insideRect(enemySpot, rect))).toBe(false);
    expect(Math.hypot(playerSpot.x - anchor.x, playerSpot.y - anchor.y)).toBeLessThanOrEqual(24);
    expect(Math.hypot(enemySpot.x - anchor.x, enemySpot.y - anchor.y)).toBeLessThanOrEqual(24);
    expect(Math.hypot(bossSpot.x - anchor.x, bossSpot.y - anchor.y)).toBeLessThanOrEqual(24);
    position.x = playerSpot.x;
    position.y = playerSpot.y;
    state.lastPosition = { ...playerSpot };
    const enemy = enemyAt(enemySpot.x, enemySpot.y);
    world.enemies = [enemy];
    const boss = spawnBoss(world, bossConfig, world.simTimeMs);
    expect(boss).not.toBeNull();
    if (boss === null) {
      throw new Error('boss did not spawn');
    }
    boss.x = bossSpot.x;
    boss.y = bossSpot.y;
    const bossHpBefore = boss.hp;

    let strikeContacts: EnemyContactEvent[] = [];
    let strikeAtMs = -1;
    let enemyHpBeforeStrike = enemy.hp;
    let sawEarlyStrike = false;
    let secondTelegraphAtMs = -1;
    for (let step = 0; step < 900 && strikeAtMs < 0; step += 1) {
      // Hold each actor at its reachable face-hugging spot (never teleported
      // into the pillar); collision resolution rests bodies on the pillar face.
      position.x = playerSpot.x;
      position.y = playerSpot.y;
      enemy.x = enemySpot.x;
      enemy.y = enemySpot.y;
      enemyHpBeforeStrike = enemy.hp;
      boss.x = bossSpot.x;
      boss.y = bossSpot.y;
      const contacts = stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
      tick += 1;
      const strike = contacts.filter(
        (contact) =>
          contact.radius === 24 &&
          contact.damage === 20 &&
          contact.x === anchor.x &&
          contact.y === anchor.y,
      );
      if (strike.length > 0) {
        strikeContacts = strike;
        strikeAtMs = world.simTimeMs;
      } else if (contacts.some((contact) => contact.radius === 24 && contact.damage === 20)) {
        sawEarlyStrike = true;
      }
      if (secondTelegraphAtMs < 0 && strikeAtMs < 0 && snapshotHazards(world).length > 0) {
        // Still the first telegraph; nothing to record yet.
      }
    }
    expect(sawEarlyStrike).toBe(false);
    expect(strikeAtMs).toBeGreaterThan(0);
    expect(strikeContacts).toHaveLength(1);
    expect(strikeContacts[0]?.slowMs).toBe(2000);
    expect(state.slowedUntilMs ?? 0).toBeGreaterThan(world.simTimeMs);
    expect(state.slowedUntilMs ?? 0).toBeLessThanOrEqual(world.simTimeMs + 2000);
    expect(enemy.hp).toBeCloseTo(enemyHpBeforeStrike - 20, 5);
    expect(enemy.slowPct).toBeGreaterThan(0);
    expect(enemy.slowRemainingMs ?? 0).toBeGreaterThan(0);
    expect(boss.hp).toBe(bossHpBefore);
    // The actors really were inside the strike circle, resting on reachable
    // floor beside the pillar rather than inside it.
    expect(Math.hypot(enemy.x - anchor.x, enemy.y - anchor.y)).toBeLessThanOrEqual(24);
    expect(Math.hypot(boss.x - anchor.x, boss.y - anchor.y)).toBeLessThanOrEqual(24);
    expect(CHAPEL.obstacles.some((rect) => insideRect(enemySpot, rect))).toBe(false);
    expect(CHAPEL.obstacles.some((rect) => insideRect(bossSpot, rect))).toBe(false);

    // The cycle repeats: the next telegraph starts 18-22 s after this strike.
    for (let step = 0; step < 600 && secondTelegraphAtMs < 0; step += 1) {
      stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
      tick += 1;
      const hazards = snapshotHazards(world);
      if (hazards.length > 0 && hazards.every((hazard) => hazard.kind === 'debris')) {
        secondTelegraphAtMs = world.simTimeMs;
      }
    }
    expect(secondTelegraphAtMs).toBeGreaterThan(0);
    const gapMs = secondTelegraphAtMs - strikeAtMs;
    expect(gapMs).toBeGreaterThanOrEqual(17_900);
    expect(gapMs).toBeLessThanOrEqual(22_100);
  });

  it('spares a player just outside the strike radius', () => {
    const { world, state, position } = arenaWorld('chapel', 43);
    world.fireHp = 100_000;
    world.fireMaxHp = 100_000;

    let tick = 0;
    let telegraph = snapshotHazards(world);
    for (let step = 0; step < 600 && telegraph.length === 0; step += 1) {
      stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
      tick += 1;
      telegraph = snapshotHazards(world);
    }
    expect(telegraph).toHaveLength(3);
    const anchor = telegraph[0];
    if (anchor === undefined) {
      throw new Error('telegraph has no anchor');
    }
    const anchorPoint = { x: anchor.xPx, y: anchor.yPx };
    const centre = CHAPEL_PILLAR_CENTRES[nearestPillarIndex(anchorPoint)];
    if (centre === undefined) {
      throw new Error('anchor has no pillar');
    }
    // Just outside the 24 px strike circle, on the fire side of the anchor.
    const dx = CHAPEL.fire.x - centre.x;
    const dy = CHAPEL.fire.y - centre.y;
    const length = Math.hypot(dx, dy);
    const outsideSpot = {
      x: anchorPoint.x + (dx / length) * 26,
      y: anchorPoint.y + (dy / length) * 26,
    };
    expect(Math.hypot(outsideSpot.x - anchorPoint.x, outsideSpot.y - anchorPoint.y)).toBe(26);
    expect(CHAPEL.obstacles.some((rect) => insideRect(outsideSpot, rect))).toBe(false);

    // An enemy at the reachable face-hugging spot marks the strike by taking
    // its 20 damage; the player outside the circle must take no debris contact.
    const enemySpot = faceHuggingSpot(centre, SHADE.radius);
    const enemy = enemyAt(enemySpot.x, enemySpot.y);
    world.enemies = [enemy];
    const enemyHpBefore = enemy.hp;
    const debrisContacts: EnemyContactEvent[] = [];
    let struck = false;
    for (let step = 0; step < 200 && !struck; step += 1) {
      position.x = outsideSpot.x;
      position.y = outsideSpot.y;
      state.lastPosition = { ...outsideSpot };
      enemy.x = enemySpot.x;
      enemy.y = enemySpot.y;
      const contacts = stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
      tick += 1;
      debrisContacts.push(
        ...contacts.filter(
          (contact) =>
            contact.radius === 24 &&
            contact.damage === 20 &&
            contact.x === anchorPoint.x &&
            contact.y === anchorPoint.y,
        ),
      );
      struck = enemy.hp < enemyHpBefore;
    }
    expect(struck).toBe(true);
    expect(enemyHpBefore - enemy.hp).toBeCloseTo(20, 5);
    expect(debrisContacts).toEqual([]);
    expect(state.slowedUntilMs ?? 0).toBe(0);
  });

  it('reproduces the same anchor schedule for the same seed', () => {
    const schedules: { anchors: { x: number; y: number }[]; strikeAtMs: number }[] = [];
    for (let run = 0; run < 2; run += 1) {
      const { world, state, position } = arenaWorld('chapel', 4242);
      let tick = 0;
      let seen = snapshotHazards(world);
      for (let step = 0; step < 600 && seen.length === 0; step += 1) {
        stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
        tick += 1;
        seen = snapshotHazards(world);
      }
      const anchors = seen.map((hazard) => ({ x: hazard.xPx, y: hazard.yPx }));
      // Stand at the reachable face-hugging spot by the first anchor's pillar
      // so the strike produces an observable contact.
      const first = anchors[0];
      if (first !== undefined) {
        const centre = CHAPEL_PILLAR_CENTRES[nearestPillarIndex(first)];
        if (centre !== undefined) {
          const spot = faceHuggingSpot(centre, PLAYER_RADIUS_PX);
          position.x = spot.x;
          position.y = spot.y;
          state.lastPosition = { ...spot };
        }
      }
      let strikeAtMs = -1;
      for (let step = 0; step < 200 && strikeAtMs < 0; step += 1) {
        const contacts = stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
        tick += 1;
        if (contacts.some((contact) => contact.radius === 24 && contact.damage === 20)) {
          strikeAtMs = world.simTimeMs;
        }
      }
      schedules.push({ anchors, strikeAtMs });
    }
    expect(schedules[0]).toEqual(schedules[1]);
    expect(schedules[0]?.anchors).toHaveLength(3);
    expect(schedules[0]?.strikeAtMs).toBeGreaterThan(0);
  });
});

describe('pond thin ice (AC-5)', () => {
  it('cracks safely, opens for 5 damage per second capped per enemy, closes, and cycles', () => {
    const { world, state, position } = arenaWorld('pond', 7);
    world.fireHp = 100_000;
    world.fireMaxHp = 100_000;

    let tick = 0;
    const step = () => {
      const contacts = stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
      tick += 1;
      return contacts;
    };

    // Wait for the first crack; anchors come from the telegraph itself.
    let hazards = snapshotHazards(world);
    for (let steps = 0; steps < 500 && hazards.length === 0; steps += 1) {
      step();
      hazards = snapshotHazards(world);
    }
    expect(hazards.length).toBeGreaterThan(0);
    expect(hazards.every((hazard) => hazard.kind === 'thinIce' && hazard.phase === 'crack')).toBe(
      true,
    );
    expect(hazards.every((hazard) => hazard.radiusPx === 32)).toBe(true);
    expect(
      hazards.every((hazard) => hazard.phaseRemainingMs > 0 && hazard.phaseRemainingMs <= 1500),
    ).toBe(true);
    for (const patch of hazards) {
      expect(patch.xPx).toBeGreaterThanOrEqual(32);
      expect(patch.xPx).toBeLessThanOrEqual(POND.width - 32);
      expect(patch.yPx).toBeGreaterThanOrEqual(32);
      expect(patch.yPx).toBeLessThanOrEqual(POND.height - 32);
      expect(Math.hypot(patch.xPx - POND.fire.x, patch.yPx - POND.fire.y)).toBeGreaterThanOrEqual(
        160,
      );
      expect(POND.obstacles.some((rect) => insideRect({ x: patch.xPx, y: patch.yPx }, rect))).toBe(
        false,
      );
    }

    const anchor = hazards[0];
    if (anchor === undefined) {
      throw new Error('no thin-ice patch');
    }
    position.x = anchor.xPx;
    position.y = anchor.yPx;
    state.lastPosition = { x: anchor.xPx, y: anchor.yPx };
    const enemy = enemyAt(anchor.xPx, anchor.yPx);
    world.enemies = [enemy];
    const boss = spawnBoss(world, firstBossConfig(), world.simTimeMs);
    expect(boss).not.toBeNull();
    if (boss === null) {
      throw new Error('boss did not spawn');
    }
    const bossHpBefore = boss.hp;
    const holdActors = () => {
      enemy.x = anchor.xPx;
      enemy.y = anchor.yPx;
      boss.x = anchor.xPx;
      boss.y = anchor.yPx;
    };
    // Hazard contacts carry the sentinel enemy id 0 (enemy contacts at the
    // held anchor position would otherwise collide with this filter).
    const thinIceAt = (contacts: EnemyContactEvent[]) =>
      contacts.filter((contact) => contact.enemyId === 0 && contact.radius === 32);

    // Crack phase hurts nobody.
    const hpDuringCrack = enemy.hp;
    let sawOpen = false;
    for (let steps = 0; steps < 60 && !sawOpen; steps += 1) {
      holdActors();
      const contacts = step();
      expect(thinIceAt(contacts)).toEqual([]);
      sawOpen = snapshotHazards(world).some(
        (hazard) => hazard.xPx === anchor.xPx && hazard.phase === 'open',
      );
    }
    expect(sawOpen).toBe(true);
    expect(enemy.hp).toBe(hpDuringCrack);

    // One open second: about 5 damage to the player (via contacts) and enemy.
    const enemyHpAtOpen = enemy.hp;
    let playerDamage = 0;
    for (let steps = 0; steps < 20; steps += 1) {
      holdActors();
      const contacts = step();
      playerDamage += thinIceAt(contacts).reduce((sum, contact) => sum + contact.damage, 0);
    }
    expect(playerDamage).toBeGreaterThan(4.5);
    expect(playerDamage).toBeLessThan(5.5);
    expect(enemyHpAtOpen - enemy.hp).toBeGreaterThan(4.5);
    expect(enemyHpAtOpen - enemy.hp).toBeLessThan(5.5);
    expect(boss.hp).toBe(bossHpBefore);

    // The patch closes after about three seconds and the per-patch enemy cap
    // (10) binds well before the uncapped 15.
    let closed = false;
    let openTicks = 20;
    for (let steps = 0; steps < 80 && !closed; steps += 1) {
      holdActors();
      step();
      openTicks += 1;
      closed = !snapshotHazards(world).some((hazard) => hazard.xPx === anchor.xPx);
    }
    expect(closed).toBe(true);
    expect(openTicks * TICK_MS).toBeGreaterThanOrEqual(2900);
    expect(openTicks * TICK_MS).toBeLessThanOrEqual(3200);
    const totalEnemyDamage = enemyHpAtOpen - enemy.hp + (hpDuringCrack - enemyHpAtOpen);
    expect(totalEnemyDamage).toBeLessThanOrEqual(10.01);
    expect(enemyHpAtOpen - enemy.hp).toBeLessThanOrEqual(10.01);

    // And it cycles back to a crack at the same anchor.
    let recracked = false;
    for (let steps = 0; steps < 300 && !recracked; steps += 1) {
      step();
      recracked = snapshotHazards(world).some(
        (hazard) => hazard.xPx === anchor.xPx && hazard.phase === 'crack',
      );
    }
    expect(recracked).toBe(true);
  });

  it('reproduces the same patch anchors for the same seed', () => {
    const anchorSets: { x: number; y: number }[][] = [];
    for (let run = 0; run < 2; run += 1) {
      const { world, position } = arenaWorld('pond', 99);
      let tick = 0;
      let seen = snapshotHazards(world);
      for (let steps = 0; steps < 600 && seen.length === 0; steps += 1) {
        stepWorld(world, rosterOf(position), tick * TICK_MS, TICK_MS);
        tick += 1;
        seen = snapshotHazards(world);
      }
      anchorSets.push(seen.map((hazard) => ({ x: hazard.xPx, y: hazard.yPx })));
    }
    expect(anchorSets[0]).toEqual(anchorSets[1]);
    expect(anchorSets[0]?.length).toBeGreaterThan(0);
  });
});
