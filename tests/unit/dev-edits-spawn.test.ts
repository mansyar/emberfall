import { describe, expect, it } from 'vitest';
import { SHADE, SIM } from '@emberfall/content';
import { MAX_ENEMIES } from '@emberfall/shared';
import { executeDevCommand } from '../../server/src/dev.ts';
import { makeContext, dataOf, expectRejected, enemyIds } from './dev-edits-fixtures.ts';
import type { SpawnData, SpawnAtData } from './dev-edits-fixtures.ts';

describe('dev edits: spawn and spawnAt', () => {
  it('spawns by content id and by numeric kind, case-insensitively', () => {
    const context = makeContext();
    const before = context.world.enemies.length;

    const byId = dataOf<SpawnData>(executeDevCommand('spawn ShAdE 2', context));
    expect(byId.kind).toBe('shade');
    expect(byId.kindNumber).toBe(1);
    expect(byId.spawned).toBe(2);
    expect(byId.skipped).toBe(0);
    expect(context.world.enemies).toHaveLength(before + 2);
    expect(context.world.enemies.slice(-2).every((enemy) => enemy.kind === 1)).toBe(true);

    const numeric = dataOf<SpawnData>(executeDevCommand('spawn 2 1', context));
    expect(numeric.kind).toBe('swarmling');
    expect(numeric.spawned).toBe(1);
  });

  it('rejects an unknown kind, a bad count, or a bad arity without spawning', () => {
    for (const command of [
      'spawn shade 0',
      'spawn shade 41',
      'spawn shade 1.5',
      'spawn nope 2',
      'spawn 99 2',
      'spawn shade',
      'spawn shade 1 extra',
    ]) {
      const context = makeContext();
      const before = enemyIds(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(enemyIds(context), command).toEqual(before);
    }
  });

  it('stops cleanly at the enemy cap and reports the skipped remainder', () => {
    const context = makeContext();

    const first = dataOf<SpawnData>(executeDevCommand('spawn shade 40', context));
    expect(first.spawned).toBe(MAX_ENEMIES - 6);
    expect(first.skipped).toBe(40 - first.spawned);
    expect(context.world.enemies).toHaveLength(MAX_ENEMIES);

    const second = dataOf<SpawnData>(executeDevCommand('spawn shade 40', context));
    expect(second.spawned).toBe(0);
    expect(second.skipped).toBe(40);
    expect(context.world.enemies).toHaveLength(MAX_ENEMIES);
  });

  it('spawns one enemy at exactly the requested clear point with the same scaling', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);
    const data = dataOf<SpawnAtData>(executeDevCommand('spawnAt shade 700 300', context));

    expect(data.kind).toBe('shade');
    expect(data.x).toBe(700);
    expect(data.y).toBe(300);
    const latest = context.world.enemies.find((enemy) => enemy.id === data.enemyId);
    expect(latest).toMatchObject({ x: 700, y: 300, kind: 1 });
    expect(data.hp).toBe(
      SHADE.hp *
        (1 + SIM.enemyHpPerPlayer * 1) *
        (1 + SIM.enemyHpPerNight * (context.world.night - 1)),
    );
    expect(data.maxHp).toBe(data.hp);
  });

  it('allows spawnAt to overlap a player', () => {
    const context = makeContext();
    const player = context.room.players.get('p1');
    if (player === undefined) {
      throw new Error('missing player');
    }

    const data = dataOf<SpawnAtData>(
      executeDevCommand(`spawnAt 2 ${player.x} ${player.y}`, context),
    );
    expect(data.x).toBe(player.x);
    expect(data.y).toBe(player.y);
  });

  it('rejects out-of-arena and obstacle points without moving the spawn', () => {
    for (const command of [
      'spawnAt shade -1 300',
      'spawnAt shade 1300 300',
      'spawnAt shade 300 -1',
      'spawnAt shade 300 800',
      'spawnAt shade 270 130',
      'spawnAt nope 400 300',
      'spawnAt shade 400',
      'spawnAt shade x 300',
    ]) {
      const context = makeContext();
      const before = enemyIds(context);
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(enemyIds(context), command).toEqual(before);
    }
  });

  it('resolves spawnAt obstacles against the world arena, not the campsite', () => {
    const context = makeContext([['p1', 'Ada']], 'chapel');
    const before = enemyIds(context);

    // The east chapel pillar centre (900, 380) is inside a chapel obstacle.
    expectRejected(executeDevCommand('spawnAt shade 900 380', context), 'invalid_args');
    expect(enemyIds(context)).toEqual(before);

    // (270, 130) is inside a campsite wall but clear chapel floor.
    const data = dataOf<SpawnAtData>(executeDevCommand('spawnAt shade 270 130', context));
    expect(data.x).toBe(270);
    expect(data.y).toBe(130);
    expect(context.world.enemies).toHaveLength(before.length + 1);
  });

  it('reports invalid_phase at the enemy cap', () => {
    const context = makeContext();
    dataOf<SpawnData>(executeDevCommand('spawn shade 40', context));
    expect(context.world.enemies).toHaveLength(MAX_ENEMIES);

    expectRejected(executeDevCommand('spawnAt shade 400 300', context), 'invalid_phase');
  });
});

describe('dev edits: clear and boss', () => {
  it('clears enemies, queued spawns, and enemy globs but not embers or the fire', () => {
    const context = makeContext();
    context.world.spawnQueue = [1, 2, 3];
    context.world.projectiles.push({
      id: 1,
      kind: 0,
      x: 10,
      y: 10,
      vx: 0,
      vy: 0,
      radius: 2,
      damage: 1,
      expiresAtMs: 1,
      sourceEnemyId: 1,
    });
    context.world.droppedEmbers.push({ id: 1, x: 20, y: 20 });
    const fireHp = context.world.fireHp;

    const data = dataOf<{ enemies: number; queued: number; projectiles: number }>(
      executeDevCommand('clear', context),
    );

    expect(data).toEqual({ enemies: 0, queued: 0, projectiles: 0 });
    expect(context.world.enemies).toEqual([]);
    expect(context.world.spawnQueue).toEqual([]);
    expect(context.world.projectiles).toEqual([]);
    expect(context.world.droppedEmbers).toHaveLength(1);
    expect(context.world.fireHp).toBe(fireHp);
  });

  it('rejects extra arguments to clear', () => {
    const context = makeContext();
    expectRejected(executeDevCommand('clear now', context), 'invalid_args');
  });

  it('keeps the Gaunt unsupported while the Warden can be spawned', () => {
    const context = makeContext();
    const before = enemyIds(context);
    const gaunt = executeDevCommand('boss gaunt', context);
    expect(gaunt.ok).toBe(false);
    expect(gaunt.error).toBe('unsupported');
    expect(gaunt.message).toBe('The Gaunt arrives in RM-5.');
    expect(enemyIds(context)).toEqual(before);

    const warden = executeDevCommand('boss warden', context);
    expect(warden.ok).toBe(true);
    expect(context.world.night).toBe(5);
    expect(context.world.boss).not.toBeNull();
  });

  it('rejects an unknown boss argument or a missing one', () => {
    for (const command of ['boss', 'boss shade', 'boss warden extra']) {
      const context = makeContext();
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
  });
});
