import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  NIGHT_PHASE,
  type BossAttackMessage,
  type LoadoutMessage,
  type SnapshotMessage,
} from '@emberfall/shared';

import {
  TestClient,
  asError,
  asSnapshot,
  asWelcome,
  delay,
  startServer,
  type RunningServer,
} from './helpers.ts';
import { DEV_FRAME_MAX_BYTES } from '../../server/src/dev.ts';
import { EMPTY_ROOM_TTL_MS } from '../../server/src/rooms.ts';

interface DevResponse {
  type: string;
  ok: boolean;
  requestId?: string;
  output?: string;
  event?: string;
  data?: {
    roomCode?: string;
    night?: number;
    phase?: number;
    remainingMs?: number;
    ended?: boolean;
    paused?: boolean;
    timeScale?: number;
    seed?: string;
    collisionEnabled?: boolean;
    spawned?: number;
    hp?: number;
    downed?: boolean;
    invulnerable?: boolean;
    on?: boolean;
    playerId?: string;
    weaponId?: string;
    wireId?: number;
    name?: string;
    enemyId?: number;
    x?: number;
    y?: number;
    event?: string;
    players?: unknown[];
    enemies?: Array<{
      id: number;
      kind: number;
      x: number;
      y: number;
      hp: number;
      maxHp: number;
    }>;
    cards?: unknown[];
    entries?: Array<{ playerId: string; verb: string; ok: boolean }>;
    commands?: unknown[];
    boss?: {
      id: number;
      kind: number;
      x: number;
      y: number;
      hp: number;
      maxHp: number;
      phase: number;
      state: number;
      shieldUp: boolean;
      weakPointMs: number;
      enrageMs: number;
      warningMs: number;
      attackKind: number;
      facingRad: number;
    };
  };
  error?: string;
  message?: string;
}

interface SweepResponse {
  readonly swept: string[];
  readonly hasDevLog: boolean;
}

function parseDevText(text: string): DevResponse | null {
  try {
    return JSON.parse(text) as DevResponse;
  } catch {
    return null;
  }
}

async function expectDevResult(promise: Promise<string>): Promise<DevResponse> {
  const parsed = parseDevText(await promise);
  if (parsed === null) {
    throw new Error('The server sent a text frame that was not dev JSON');
  }
  return parsed;
}

let harness: RunningServer;
const clients: TestClient[] = [];

async function connect(server: RunningServer = harness): Promise<TestClient> {
  const client = await TestClient.connect(server.port);
  clients.push(client);
  return client;
}

async function join(
  displayName: string,
  roomCode = '',
): Promise<{ client: TestClient; playerId: string; roomCode: string }> {
  const client = await connect();
  client.send({ type: 'join', roomCode, displayName });
  const welcome = asWelcome(await client.waitForType('welcome'));
  return { client, playerId: welcome.playerId, roomCode: welcome.roomCode };
}

async function dev(client: TestClient, command: string, requestId?: string): Promise<DevResponse> {
  client.sendText(
    JSON.stringify(
      requestId === undefined ? { type: 'dev', command } : { type: 'dev', command, requestId },
    ),
  );
  return expectDevResult(
    client.waitForText(
      (text) => requestId === undefined || parseDevText(text)?.requestId === requestId,
    ),
  );
}

async function sendDevRaw(client: TestClient, raw: string): Promise<DevResponse> {
  client.sendText(raw);
  return expectDevResult(client.waitForText(() => true));
}

/** Waits for the next snapshot that satisfies `predicate`, within `timeoutMs`. */
function snapshotMatching(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
  timeoutMs = 2000,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message) => message.type === 'snapshot' && predicate(message as SnapshotMessage),
      timeoutMs,
    )
    .then(asSnapshot);
}

function playerIn(snapshot: SnapshotMessage, playerId: string) {
  return snapshot.players.find((player) => player.id === playerId);
}

/** The dev sweep endpoint is test-owned, so its response shape is fixed. */
async function sweepRooms(nowMs: number, roomCode: string): Promise<SweepResponse> {
  const response = await fetch(`${harness.origin}/__dev/sweep`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nowMs, roomCode }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as SweepResponse;
}

/** Polls because a socket close reaches the server a moment after the client. */
async function waitForNoPlayers(): Promise<void> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const response = await fetch(`${harness.origin}/health`);
    expect(response.status).toBe(200);
    const health: unknown = await response.json();
    if (typeof health === 'object' && health !== null && Reflect.get(health, 'players') === 0) {
      return;
    }
    await delay(25);
  }
  throw new Error('The server never processed the socket closes.');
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

describe('dev console inspection (AC-2, AC-9)', () => {
  it('answers state with the room truth for a joined player', async () => {
    const joined = await join('Ada');

    const response = await dev(joined.client, 'state');

    expect(response.type).toBe('devResult');
    expect(response.ok).toBe(true);
    expect(response.data?.roomCode).toBe(joined.roomCode);
    expect(response.data?.night).toBe(1);
    expect(response.data?.phase).toBe(NIGHT_PHASE.night);
    expect(response.data?.players).toHaveLength(1);
  });

  it('implements every inspection verb', async () => {
    const joined = await join('Ada');

    for (const verb of ['help', 'players', 'enemies', 'cards', 'loadout', 'log']) {
      const response = await dev(joined.client, verb, verb);
      expect(response.ok, verb).toBe(true);
      expect(response.data, verb).toBeDefined();
    }
  });

  it('attributes commands from two clients in the log', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.roomCode);

    await dev(first.client, 'state', 'first');
    await dev(second.client, 'state', 'second');

    const response = await dev(first.client, 'log', 'log');
    expect(response.ok).toBe(true);
    const entries = response.data?.entries ?? [];
    expect(
      entries.some((entry) => entry.playerId === first.playerId && entry.verb === 'state'),
    ).toBe(true);
    expect(
      entries.some((entry) => entry.playerId === second.playerId && entry.verb === 'state'),
    ).toBe(true);
  });

  it('keeps each room log isolated', async () => {
    const first = await join('Ada');
    const second = await join('Bo');
    expect(second.roomCode).not.toBe(first.roomCode);

    await dev(first.client, 'state', 'first');
    const otherLog = await dev(second.client, 'log', 'other');
    expect(otherLog.ok).toBe(true);
    const otherEntries = otherLog.data?.entries ?? [];
    expect(otherEntries.some((entry) => entry.playerId === first.playerId)).toBe(false);

    const ownLog = await dev(first.client, 'log', 'own');
    expect(ownLog.ok).toBe(true);
    expect(
      (ownLog.data?.entries ?? []).some(
        (entry) => entry.playerId === first.playerId && entry.verb === 'state',
      ),
    ).toBe(true);
  });

  it('rejects an unjoined sender', async () => {
    const client = await connect();

    const response = await dev(client, 'state', 'unjoined');

    expect(response.ok).toBe(false);
    expect(response.error).toBe('not_joined');
    expect(response.requestId).toBe('unjoined');
  });

  it('reports malformed, unknown, and oversized commands without stopping the tick', async () => {
    const joined = await join('Ada');

    const malformed = await sendDevRaw(joined.client, '{');
    expect(malformed.ok).toBe(false);
    expect(malformed.error).toBe('invalid_json');

    const unknown = await dev(joined.client, 'bogus', 'unknown');
    expect(unknown.ok).toBe(false);
    expect(unknown.error).toBe('unknown_command');

    const oversized = await sendDevRaw(
      joined.client,
      JSON.stringify({ type: 'dev', command: 'x'.repeat(DEV_FRAME_MAX_BYTES) }),
    );
    expect(oversized.ok).toBe(false);
    expect(oversized.error).toBe('too_large');

    const state = await dev(joined.client, 'state', 'after');
    expect(state.ok).toBe(true);
    expect(state.data?.players).toHaveLength(1);
  });
});

describe('dev console progression (AC-3)', () => {
  it('shows a forced night to every client and acknowledges quickly', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.roomCode);

    first.client.sendText(JSON.stringify({ type: 'dev', command: 'night 4', requestId: 'night' }));
    const ack = await expectDevResult(
      first.client.waitForText((text) => parseDevText(text)?.requestId === 'night', 250),
    );
    expect(ack.ok).toBe(true);
    expect(ack.data?.night).toBe(4);
    expect(ack.data?.phase).toBe(NIGHT_PHASE.night);

    const [a, b] = await Promise.all([
      snapshotMatching(first.client, (snapshot) => snapshot.night === 4),
      snapshotMatching(second.client, (snapshot) => snapshot.night === 4),
    ]);
    expect(a.phase).toBe(NIGHT_PHASE.night);
    expect(b.phase).toBe(NIGHT_PHASE.night);
  });

  it('pauses and scales time while snapshots keep coming', async () => {
    const joined = await join('Ada');

    const paused = await dev(joined.client, 'pause on', 'pause');
    expect(paused.data?.paused).toBe(true);

    const scaled = await dev(joined.client, 'timescale 0.5', 'timescale');
    expect(scaled.data?.timeScale).toBe(0.5);

    const state = await dev(joined.client, 'state', 'state');
    expect(state.data?.paused).toBe(true);
    expect(state.data?.timeScale).toBe(0.5);
    const frozenMs = state.data?.remainingMs ?? -1;

    const frozen = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.remainingMs === frozenMs,
    );
    const later = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.tick > frozen.tick && snapshot.remainingMs === frozenMs,
    );
    expect(later.tick).toBeGreaterThan(frozen.tick);
    expect(later.remainingMs).toBe(frozenMs);
  });

  it('skips a night into dawn and forces a night back', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const skip = await dev(joined.client, 'skip', 'skip');
    expect(skip.ok).toBe(true);

    const dawn = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.dawn,
    );
    expect(dawn.ended).toBe(false);

    const night = await dev(joined.client, 'phase night', 'phase');
    expect(night.ok).toBe(true);

    // Leaving dawn auto-picks the outstanding offer; the server must push the
    // resulting loadout, not leave the client showing the pre-pick build.
    const loadout = await joined.client.waitFor(
      (message) => message.type === 'loadout' && message.cards.length > 0,
    );
    expect(loadout.type).toBe('loadout');

    const back = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.night === 2,
    );
    expect(back.night).toBe(2);
  });

  it('shortens the running timer with clock', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const result = await dev(joined.client, 'clock 1', 'clock');
    expect(result.ok).toBe(true);
    expect(result.data?.remainingMs).toBe(1000);

    const shortened = await snapshotMatching(
      joined.client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.remainingMs <= 1000,
    );
    expect(shortened.remainingMs).toBeLessThanOrEqual(1000);
  });

  it('advances the night clock faster at 1x than at 0.25x', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const measureDrop = async (timeScale: number): Promise<number> => {
      const scaled = await dev(joined.client, `timescale ${timeScale}`, `scale-${timeScale}`);
      expect(scaled.data?.timeScale).toBe(timeScale);

      const reset = await dev(joined.client, 'clock 30', `clock-${timeScale}`);
      const start = reset.data?.remainingMs ?? -1;
      expect(start).toBe(30_000);

      await delay(700);

      const after = await dev(joined.client, 'state', `after-${timeScale}`);
      return start - (after.data?.remainingMs ?? start);
    };

    const atOne = await measureDrop(1);
    const atQuarter = await measureDrop(0.25);

    // Generous tolerances: the point is ordering, not an exact tick count.
    expect(atOne).toBeGreaterThan(300);
    expect(atQuarter).toBeLessThan(atOne * 0.6);
  });
});

function reportState(
  client: TestClient,
  playerId: string,
  x: number,
  y: number,
  hp: number,
  downed: boolean,
): void {
  client.send({
    type: 'state',
    playerId,
    x,
    y,
    aim: 0,
    vx: 0,
    vy: 0,
    hp,
    downed,
    shield: 0,
  });
}

describe('dev console entity edits (AC-4)', () => {
  it('shows spawn, spawnAt, set, and clear to both clients', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.roomCode);
    const baseline = await snapshotMatching(
      first.client,
      (snapshot) => snapshot.phase === NIGHT_PHASE.night && snapshot.enemies.length >= 6,
    );

    const spawned = await dev(first.client, 'spawn shade 2', 'spawn');
    expect(spawned.ok).toBe(true);
    expect(spawned.data?.spawned).toBe(2);
    const wanted = baseline.enemies.length + 2;
    const [a, b] = await Promise.all([
      snapshotMatching(first.client, (snapshot) => snapshot.enemies.length >= wanted),
      snapshotMatching(second.client, (snapshot) => snapshot.enemies.length >= wanted),
    ]);
    expect(a.enemies.length).toBeGreaterThanOrEqual(wanted);
    expect(b.enemies.length).toBeGreaterThanOrEqual(wanted);

    const placed = await dev(first.client, 'spawnAt shade 400 300', 'at');
    expect(placed.ok).toBe(true);
    const enemyId = placed.data?.enemyId;
    if (enemyId === undefined) {
      throw new Error('spawnAt did not report an enemy id');
    }
    await Promise.all([
      snapshotMatching(first.client, (snapshot) =>
        snapshot.enemies.some(
          (enemy) => enemy.id === enemyId && Math.hypot(enemy.x - 400, enemy.y - 300) < 30,
        ),
      ),
      snapshotMatching(second.client, (snapshot) =>
        snapshot.enemies.some((enemy) => enemy.id === enemyId),
      ),
    ]);

    const removed = await dev(first.client, `set enemy ${enemyId} hp 0`, 'remove');
    expect(removed.ok).toBe(true);
    const beforeClear = await Promise.all([
      snapshotMatching(
        first.client,
        (snapshot) => !snapshot.enemies.some((enemy) => enemy.id === enemyId),
      ),
      snapshotMatching(
        second.client,
        (snapshot) => !snapshot.enemies.some((enemy) => enemy.id === enemyId),
      ),
    ]);
    const staleIds = new Set(beforeClear[0].enemies.map((enemy) => enemy.id));

    const cleared = await dev(first.client, 'clear', 'clear');
    expect(cleared.ok).toBe(true);
    const [emptyFirst, emptySecond] = await Promise.all([
      snapshotMatching(
        first.client,
        (snapshot) => !snapshot.enemies.some((enemy) => staleIds.has(enemy.id)),
      ),
      snapshotMatching(
        second.client,
        (snapshot) => !snapshot.enemies.some((enemy) => staleIds.has(enemy.id)),
      ),
    ]);
    expect(emptyFirst.enemies.some((enemy) => staleIds.has(enemy.id))).toBe(false);
    expect(emptySecond.enemies.some((enemy) => staleIds.has(enemy.id))).toBe(false);
  });
});

describe('dev console loadout edits (AC-6)', () => {
  it('pushes a loadout frame after card and clearCards', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const granted = await dev(joined.client, 'card sharpened_embers', 'card');
    expect(granted.ok).toBe(true);
    const withCard = (await joined.client.waitFor(
      (message) =>
        message.type === 'loadout' &&
        message.cards.some((card) => card.cardId === 'sharpened_embers'),
    )) as LoadoutMessage;
    expect(withCard.playerId).toBe(joined.playerId);

    const cleared = await dev(joined.client, 'clearCards', 'clearCards');
    expect(cleared.ok).toBe(true);
    const withoutCards = (await joined.client.waitFor(
      (message) => message.type === 'loadout' && message.cards.length === 0,
    )) as LoadoutMessage;
    expect(withoutCards.playerId).toBe(joined.playerId);

    const state = await dev(joined.client, 'state', 'state');
    const summaries = state.data?.players as
      Array<{ id: string; loadout: Record<string, number>; tag: number }> | undefined;
    expect(summaries?.find((player) => player.id === joined.playerId)).toMatchObject({
      loadout: {},
      tag: 0,
    });
  });
});

describe('dev console weapon edits (AC-8, AC-9)', () => {
  it('equips a weapon and pushes loadout and snapshot frames immediately', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const granted = await dev(joined.client, 'card sharpened_embers', 'card');
    expect(granted.ok).toBe(true);
    await joined.client.waitFor(
      (message) =>
        message.type === 'loadout' &&
        message.cards.some((card) => card.cardId === 'sharpened_embers'),
    );

    const response = await dev(joined.client, 'weapon scatter', 'weapon');
    expect(response.type).toBe('devResult');
    expect(response.ok).toBe(true);
    expect(response.data).toMatchObject({
      playerId: joined.playerId,
      weaponId: 'scatter',
      wireId: 2,
    });
    expect(typeof response.data?.name).toBe('string');

    const loadout = (await joined.client.waitFor(
      (message) => message.type === 'loadout' && message.weaponId === 2,
    )) as LoadoutMessage;
    expect(loadout.playerId).toBe(joined.playerId);

    const snapshot = await snapshotMatching(joined.client, (candidate) => {
      const player = playerIn(candidate, joined.playerId);
      return player !== undefined && player.weaponId === 2;
    });
    expect(playerIn(snapshot, joined.playerId)?.weaponId).toBe(2);

    const state = await dev(joined.client, 'state', 'state');
    const summaries = state.data?.players as
      Array<{ id: string; weaponId: string; loadout: Record<string, number> }> | undefined;
    expect(summaries?.find((player) => player.id === joined.playerId)).toMatchObject({
      weaponId: 'scatter',
      loadout: { sharpened_embers: 1 },
    });
  });

  it('pushes the new weapon to every player in the room', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.roomCode);
    await snapshotMatching(second.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const response = await dev(first.client, 'weapon needle', 'weapon');
    expect(response.ok).toBe(true);

    // Loadouts stay private: the other player gets their own unchanged loadout,
    // while the shared snapshot must show the equipped weapon immediately.
    const ownLoadout = (await second.client.waitFor(
      (message) => message.type === 'loadout' && message.playerId === second.playerId,
    )) as LoadoutMessage;
    expect(ownLoadout.weaponId).toBe(1);

    const snapshot = await snapshotMatching(second.client, (candidate) => {
      const player = playerIn(candidate, first.playerId);
      return player !== undefined && player.weaponId === 3;
    });
    expect(playerIn(snapshot, first.playerId)?.weaponId).toBe(3);
    expect(playerIn(snapshot, second.playerId)?.weaponId).toBe(1);
  });

  it('rejects unknown and missing weapon ids without changing the loadout', async () => {
    const joined = await join('Ada');

    const unknown = await dev(joined.client, 'weapon plasma_cannon', 'unknown');
    expect(unknown.ok).toBe(false);
    expect(unknown.error).toBe('invalid_args');
    for (const id of ['ember_pistol', 'scatter', 'needle']) {
      expect(unknown.message ?? '', id).toContain(id);
    }
    const missing = await dev(joined.client, 'weapon', 'missing');
    expect(missing.ok).toBe(false);
    expect(missing.error).toBe('invalid_args');

    const state = await dev(joined.client, 'state', 'state');
    const summaries = state.data?.players as Array<{ id: string; weaponId: string }> | undefined;
    expect(summaries?.find((player) => player.id === joined.playerId)?.weaponId).toBe(
      'ember_pistol',
    );
  });
});

describe('dev console player edits (AC-5, AC-6)', () => {
  it('moves, downs, and revives a player in snapshots', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const teleported = await dev(joined.client, 'teleport 400 300', 'teleport');
    expect(teleported.ok).toBe(true);
    await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return (
        player !== undefined && Math.abs(player.x - 400) < 0.5 && Math.abs(player.y - 300) < 0.5
      );
    });

    const downedResult = await dev(joined.client, 'down', 'down');
    expect(downedResult.ok).toBe(true);
    await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return player !== undefined && player.hp === 0 && player.downed;
    });

    const revive = await dev(joined.client, 'revive', 'revive');
    expect(revive.ok).toBe(true);
    await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return player !== undefined && player.hp === 50 && !player.downed;
    });

    const hp = await dev(joined.client, 'hp 25', 'hp');
    expect(hp.ok).toBe(true);
    await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return player !== undefined && player.hp === 25;
    });
  });

  it('ignores reported damage while invulnerable and broadcasts the switch', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    const on = await dev(joined.client, 'invuln on', 'invuln');
    expect(on.ok).toBe(true);
    expect(on.data?.on).toBe(true);

    const event = parseDevText(
      await joined.client.waitForText((text) => {
        const parsed = parseDevText(text);
        return parsed?.type === 'devEvent' && parsed.event === 'invulnerable';
      }),
    );
    expect(event).toMatchObject({
      type: 'devEvent',
      event: 'invulnerable',
      playerId: joined.playerId,
      on: true,
    });

    reportState(joined.client, joined.playerId, 500, 300, 0, true);
    const kept = await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return (
        player !== undefined &&
        player.hp === 100 &&
        !player.downed &&
        Math.abs(player.x - 500) < 0.5
      );
    });
    expect(playerIn(kept, joined.playerId)?.hp).toBe(100);

    const off = await dev(joined.client, 'invuln off', 'off');
    expect(off.ok).toBe(true);
    reportState(joined.client, joined.playerId, 500, 300, 0, true);
    const hurt = await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return player !== undefined && player.hp === 0 && player.downed;
    });
    expect(playerIn(hurt, joined.playerId)?.downed).toBe(true);
  });
});

describe('dev console world edits (AC-7)', () => {
  it('crosses an obstacle only while collision is off', async () => {
    const joined = await join('Ada');
    await snapshotMatching(joined.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    await dev(joined.client, 'teleport 400 300', 'start');
    await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return player !== undefined && Math.abs(player.x - 400) < 0.5;
    });

    reportState(joined.client, joined.playerId, 270, 130, 100, false);
    const blocked = await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return (
        player !== undefined && (Math.abs(player.x - 400) > 0.5 || Math.abs(player.y - 300) > 0.5)
      );
    });
    const blockedPlayer = playerIn(blocked, joined.playerId);
    expect(
      blockedPlayer !== undefined &&
        Math.abs(blockedPlayer.x - 270) < 0.5 &&
        Math.abs(blockedPlayer.y - 130) < 0.5,
    ).toBe(false);

    const collision = await dev(joined.client, 'collision off', 'collision');
    expect(collision.ok).toBe(true);
    expect(collision.data?.collisionEnabled).toBe(false);

    reportState(joined.client, joined.playerId, 270, 130, 100, false);
    const crossed = await snapshotMatching(joined.client, (snapshot) => {
      const player = playerIn(snapshot, joined.playerId);
      return (
        player !== undefined && Math.abs(player.x - 270) < 0.5 && Math.abs(player.y - 130) < 0.5
      );
    });
    expect(playerIn(crossed, joined.playerId)?.x).toBeCloseTo(270, 1);

    const state = await dev(joined.client, 'state', 'state');
    expect(state.data?.collisionEnabled).toBe(false);
  });

  it('restarts in place for every socket with cleared loadouts and seed in state', async () => {
    const first = await join('Ada');
    const second = await join('Bo', first.roomCode);
    await snapshotMatching(first.client, (snapshot) => snapshot.phase === NIGHT_PHASE.night);

    await dev(first.client, 'night 5', 'night');
    await snapshotMatching(first.client, (snapshot) => snapshot.night === 5);
    await dev(first.client, 'card quick_hands', 'card');
    await first.client.waitFor((message) => message.type === 'loadout' && message.cards.length > 0);

    const restarted = await dev(first.client, 'restart', 'restart');
    expect(restarted.ok).toBe(true);
    expect(restarted.data?.night).toBe(1);
    expect(restarted.data?.seed).toBe(first.roomCode);

    const [a, b] = await Promise.all([
      snapshotMatching(
        first.client,
        (snapshot) => snapshot.night === 1 && snapshot.phase === NIGHT_PHASE.night,
      ),
      snapshotMatching(second.client, (snapshot) => snapshot.night === 1),
    ]);
    expect(a.night).toBe(1);
    expect(b.night).toBe(1);

    const cleared = (await first.client.waitFor(
      (message) => message.type === 'loadout' && message.cards.length === 0,
    )) as LoadoutMessage;
    expect(cleared.cards).toEqual([]);

    const state = await dev(first.client, 'state', 'state');
    expect(state.data?.seed).toBe(first.roomCode);
    const summaries = state.data?.players as Array<{ id: string; loadout: Record<string, number> }>;
    expect(summaries.every((player) => Object.keys(player.loadout).length === 0)).toBe(true);
  });
});

describe('boss dev verbs (AC-15, FR-17)', () => {
  async function spawnWarden(): Promise<TestClient> {
    const joined = await join('Ada');
    const spawned = await dev(joined.client, 'boss warden', 'spawn');
    expect(spawned.ok).toBe(true);
    expect(spawned.output).toBe('Warden spawned.');
    expect(spawned.data?.night).toBe(5);
    return joined.client;
  }

  function activeBoss(client: TestClient): Promise<SnapshotMessage> {
    return snapshotMatching(client, (snapshot) => snapshot.boss?.state === BOSS_STATE.active, 3000);
  }

  async function readyBoss(client: TestClient): Promise<void> {
    const reset = await dev(client, 'boss phase 1', 'ready');
    expect(reset.ok).toBe(true);
    await snapshotMatching(
      client,
      (snapshot) =>
        snapshot.boss?.state === BOSS_STATE.active &&
        snapshot.boss?.phase === BOSS_PHASE.one &&
        snapshot.boss?.shieldUp === true &&
        snapshot.boss?.attackKind === BOSS_ATTACK_KIND.none &&
        snapshot.boss?.hp === snapshot.boss?.maxHp,
      3000,
    );
  }

  function attackEvent(client: TestClient, kind: number): Promise<BossAttackMessage> {
    return client
      .waitFor(
        (message) =>
          message.type === 'bossAttack' && (message as BossAttackMessage).attackKind === kind,
        3000,
      )
      .then((message) => message as BossAttackMessage)
      .catch(() => {
        throw new Error(`Timed out waiting for boss attack kind ${kind}`);
      });
  }

  it('spawns the Warden on night 5 with a warning before it activates', async () => {
    const client = await spawnWarden();

    const warning = await snapshotMatching(
      client,
      (snapshot) =>
        snapshot.night === 5 &&
        snapshot.boss !== null &&
        snapshot.boss.state === BOSS_STATE.warning,
      3000,
    );
    expect(warning.boss?.phase).toBe(BOSS_PHASE.one);
    expect(warning.boss?.shieldUp).toBe(true);
    expect(warning.boss?.hp).toBe(warning.boss?.maxHp);
    expect(warning.boss?.warningMs).toBeGreaterThan(0);

    const state = await dev(client, 'state', 'state');
    expect(state.data?.night).toBe(5);
    expect(state.data?.boss?.hp).toBe(warning.boss?.hp);
    expect(state.data?.boss?.shieldUp).toBe(true);
    expect(state.data?.boss?.phase).toBe(BOSS_PHASE.one);

    const active = await activeBoss(client);
    expect(active.boss?.state).toBe(BOSS_STATE.active);
  });

  it('rejects the Gaunt and malformed boss arguments', async () => {
    const client = await spawnWarden();

    const gaunt = await dev(client, 'boss gaunt', 'gaunt');
    expect(gaunt.ok).toBe(false);
    expect(gaunt.error).toBe('unsupported');
    expect(gaunt.message).toBe('The Gaunt arrives in RM-5.');

    const usage = await dev(client, 'boss', 'usage');
    expect(usage.error).toBe('invalid_args');
    expect(usage.message).toBe(
      'Usage: boss <warden|hp <n>|phase <1|2>|attack <bash|wall|slam|summon>|weakpoint <on|off>>.',
    );

    const help = await dev(client, 'help', 'help');
    const commands = help.data?.commands as Array<{ verb: string; usage: string; summary: string }>;
    const entry = commands.find((command) => command.verb === 'boss');
    expect(entry?.usage).toContain('boss <warden|hp|phase|attack|weakpoint>');
    expect(entry?.summary).not.toContain('M2');
  });

  it('sets boss HP, clamps it, and lets the sim apply the phase threshold', async () => {
    const client = await spawnWarden();
    await activeBoss(client);

    const wounded = await dev(client, 'boss hp 1200', 'hp');
    expect(wounded.ok).toBe(true);
    expect(wounded.data?.hp).toBe(1200);
    expect(await snapshotMatching(client, (snapshot) => snapshot.boss?.hp === 1200)).toBeDefined();

    const clamped = await dev(client, 'boss hp 5000', 'clamp');
    expect(clamped.ok).toBe(true);
    expect(clamped.data?.hp).toBe(1600);
    expect(await snapshotMatching(client, (snapshot) => snapshot.boss?.hp === 1600)).toBeDefined();

    expect((await dev(client, 'boss hp 0', 'zero')).error).toBe('invalid_args');
    expect((await dev(client, 'boss hp 99999', 'tooBig')).error).toBe('invalid_args');
    expect((await dev(client, 'boss hp nope', 'bad')).error).toBe('invalid_args');

    await readyBoss(client);
    await dev(client, 'boss hp 900', 'threshold');
    const phaseTwo = await snapshotMatching(
      client,
      (snapshot) => snapshot.boss?.phase === BOSS_PHASE.two,
      3000,
    );
    expect(phaseTwo.boss?.shieldUp).toBe(false);
    expect(phaseTwo.boss?.weakPointMs).toBeGreaterThan(0);
  });

  it('enters and resets phase two with the stagger, shield, and weak point', async () => {
    const client = await spawnWarden();
    await activeBoss(client);

    const second = await dev(client, 'boss phase 2', 'phase2');
    expect(second.ok).toBe(true);
    expect(second.data?.boss?.phase).toBe(BOSS_PHASE.two);
    expect(second.data?.boss?.shieldUp).toBe(false);
    expect(second.data?.boss?.weakPointMs).toBeGreaterThan(0);

    const staggered = await snapshotMatching(
      client,
      (snapshot) => snapshot.boss?.state === BOSS_STATE.staggered,
      3000,
    );
    expect(staggered.boss?.phase).toBe(BOSS_PHASE.two);
    expect(staggered.boss?.shieldUp).toBe(false);
    expect(staggered.boss?.weakPointMs).toBeGreaterThan(0);

    const first = await dev(client, 'boss phase 1', 'phase1');
    expect(first.ok).toBe(true);
    const replay = await snapshotMatching(
      client,
      (snapshot) =>
        snapshot.boss?.phase === BOSS_PHASE.one &&
        snapshot.boss?.shieldUp === true &&
        snapshot.boss?.state === BOSS_STATE.active,
      3000,
    );
    expect(replay.boss?.hp).toBe(replay.boss?.maxHp);
    expect(replay.boss?.weakPointMs).toBe(0);
    expect((await dev(client, 'boss phase 3', 'bad')).error).toBe('invalid_args');
  });

  it('forces each attack through the real attack seam and respects its gates', async () => {
    const client = await spawnWarden();
    await activeBoss(client);

    const wall = await dev(client, 'boss attack wall', 'wall');
    expect(wall.ok).toBe(true);
    expect((await attackEvent(client, BOSS_ATTACK_KIND.wall)).attackId).toBeGreaterThan(0);
    const wallSnapshot = await snapshotMatching(
      client,
      (snapshot) => snapshot.boss?.attackKind === BOSS_ATTACK_KIND.wall,
    );
    expect(wallSnapshot.boss?.attackKind).toBe(BOSS_ATTACK_KIND.wall);

    const inFlight = await dev(client, 'boss attack bash', 'inflight');
    expect(inFlight.ok).toBe(false);
    expect(inFlight.error).toBe('invalid_phase');

    await readyBoss(client);
    const earlySlam = await dev(client, 'boss attack slam', 'earlySlam');
    expect(earlySlam.ok).toBe(false);
    expect(earlySlam.error).toBe('invalid_phase');

    const phase = await dev(client, 'boss phase 2', 'phase2');
    expect(phase.ok).toBe(true);
    await activeBoss(client);
    const slam = await dev(client, 'boss attack slam', 'slam');
    expect(slam.ok).toBe(true);
    expect((await attackEvent(client, BOSS_ATTACK_KIND.slam)).attackId).toBeGreaterThan(0);

    await readyBoss(client);
    const bash = await dev(client, 'boss attack bash', 'bash');
    expect(bash.ok).toBe(true);
    expect((await attackEvent(client, BOSS_ATTACK_KIND.bash)).attackId).toBeGreaterThan(0);

    await readyBoss(client);
    const summon = await dev(client, 'boss attack summon', 'summon');
    expect(summon.ok).toBe(true);
    expect((await attackEvent(client, BOSS_ATTACK_KIND.summon)).attackId).toBeGreaterThan(0);

    expect((await dev(client, 'boss attack fish', 'bad')).error).toBe('invalid_args');
  });

  it('opens and closes the weak point', async () => {
    const client = await spawnWarden();
    await activeBoss(client);

    const on = await dev(client, 'boss weakpoint on', 'on');
    expect(on.ok).toBe(true);
    expect(on.data?.boss?.weakPointMs).toBeGreaterThan(0);
    expect(
      (await snapshotMatching(client, (snapshot) => (snapshot.boss?.weakPointMs ?? 0) > 0)).boss
        ?.weakPointMs,
    ).toBeGreaterThan(0);

    const off = await dev(client, 'boss weakpoint off', 'off');
    expect(off.ok).toBe(true);
    expect(off.data?.boss?.weakPointMs).toBe(0);
    expect(
      await snapshotMatching(client, (snapshot) => snapshot.boss?.weakPointMs === 0),
    ).toBeDefined();
    expect((await dev(client, 'boss weakpoint maybe', 'bad')).error).toBe('invalid_args');
  });

  it('refuses the Warden after the run ends', async () => {
    const joined = await join('Ada');
    await dev(joined.client, 'night 10', 'night10');
    await dev(joined.client, 'phase dawn', 'dawn');
    await dev(joined.client, 'phase night', 'end');

    const ended = await dev(joined.client, 'boss warden', 'ended');
    expect(ended.ok).toBe(false);
    expect(ended.error).toBe('invalid_phase');
    expect(ended.message).toBe('The run has ended.');
  });

  it('refuses boss dev commands in production', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.sendText(JSON.stringify({ type: 'dev', command: 'boss warden', requestId: 'gate' }));

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');
      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');
    } finally {
      await production.close();
    }
  });
});

describe('dev console production gate (AC-1)', () => {
  it('rejects a text frame when DEV_TOOLS is unset', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.sendText('{"type":"dev","command":"state"}');

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');

      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');
    } finally {
      await production.close();
    }
  });

  it('rejects a valid dev command without DEV_TOOLS and keeps the binary room working', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.send({ type: 'join', roomCode: '', displayName: 'Ada' });
      const welcome = asWelcome(await client.waitForType('welcome'));

      // A well-formed dev frame, not a malformed one: the gate, not the parser,
      // must be what rejects it.
      client.sendText(JSON.stringify({ type: 'dev', command: 'night 4', requestId: 'gate-off' }));

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');
      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');

      // The rejected frame left no dev effect behind, and ordinary binary
      // reporting still reaches the room at night one.
      reportState(client, welcome.playerId, 480, 300, 100, false);
      const snapshot = await snapshotMatching(client, (candidate) => {
        const player = playerIn(candidate, welcome.playerId);
        return candidate.night === 1 && player !== undefined && Math.abs(player.x - 480) < 0.5;
      });
      expect(snapshot.night).toBe(1);
      expect(snapshot.phase).toBe(NIGHT_PHASE.night);
      expect(playerIn(snapshot, welcome.playerId)?.downed).toBe(false);
    } finally {
      await production.close();
    }
  });

  it('rejects a weapon command when DEV_TOOLS is unset', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.send({ type: 'join', roomCode: '', displayName: 'Ada' });
      await client.waitForType('welcome');

      client.sendText(JSON.stringify({ type: 'dev', command: 'weapon scatter', requestId: 'off' }));

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');
      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');
    } finally {
      await production.close();
    }
  });

  it('refuses POST /__dev/sweep when DEV_TOOLS is unset', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const response = await fetch(`${production.origin}/__dev/sweep`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nowMs: Date.now() + 10 * 60 * 1000, roomCode: 'ABCD' }),
      });
      expect(response.status).toBe(405);
    } finally {
      await production.close();
    }
  });
});

describe('dev log cleanup (FR-5, AC-5)', () => {
  it('drops the dev log of a swept empty room and ignores rooms without one', async () => {
    const joined = await join('Ada');
    await dev(joined.client, 'state', 'seed');
    const before = await dev(joined.client, 'log', 'before');
    expect(before.ok).toBe(true);
    expect(before.data?.entries?.some((entry) => entry.playerId === joined.playerId)).toBe(true);

    const plain = await join('Bo');
    expect(plain.roomCode).not.toBe(joined.roomCode);

    joined.client.close();
    plain.client.close();
    await Promise.all([joined.client.closed(), plain.client.closed()]);
    await waitForNoPlayers();

    const nowMs = Date.now();
    const live = await sweepRooms(nowMs, joined.roomCode);
    expect(live.swept).toEqual([]);
    expect(live.hasDevLog).toBe(true);

    const plainLive = await sweepRooms(nowMs, plain.roomCode);
    expect(plainLive.swept).toEqual([]);
    expect(plainLive.hasDevLog).toBe(false);

    const expiredMs = nowMs + EMPTY_ROOM_TTL_MS + 1000;
    const swept = await sweepRooms(expiredMs, joined.roomCode);
    expect(swept.swept).toContain(joined.roomCode);
    expect(swept.hasDevLog).toBe(false);

    // The same sweep is safe for a room that never had a dev log, and a second
    // sweep has no rooms left to remove.
    const again = await sweepRooms(expiredMs, plain.roomCode);
    expect(again.swept).toEqual([]);
    expect(again.hasDevLog).toBe(false);
  });
});
