import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NIGHT_PHASE, type LoadoutMessage } from '@emberfall/shared';
import {
  parseDevText,
  startDevConsoleHarness,
  stopDevConsoleHarness,
  join,
  dev,
  snapshotMatching,
  playerIn,
  reportState,
} from './dev-console-fixtures.ts';

beforeEach(async () => {
  await startDevConsoleHarness();
});

afterEach(async () => {
  await stopDevConsoleHarness();
});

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
