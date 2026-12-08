import { describe, expect, it } from 'vitest';
import { CAMPSITE } from '@emberfall/content';
import { executeDevCommand } from '../../server/src/dev.ts';
import { makeContext, dataOf, expectRejected, combatOf } from './dev-edits-fixtures.ts';

describe('dev edits: set player', () => {
  it('sets hp, embers, kills, and tag on the caller', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    dataOf(executeDevCommand('set player - hp 0', context));
    expect(state.hp).toBe(0);
    expect(state.downed).toBe(true);

    dataOf(executeDevCommand('set player - hp 42', context));
    expect(state.hp).toBe(42);
    expect(state.downed).toBe(false);

    dataOf(executeDevCommand('set player - embers 2', context));
    expect(state.embers).toBe(2);

    dataOf(executeDevCommand('set player - kills 7', context));
    expect(state.kills).toBe(7);

    dataOf(executeDevCommand('set player - tag 4', context));
    expect(state.tag).toBe(4);
  });

  it('resolves a target by exact id, by case-insensitive name, and reports ambiguity', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
      ['p3', 'ada'],
    ]);

    dataOf(executeDevCommand('set player p2 hp 20', context));
    expect(combatOf(context, 'p2').hp).toBe(20);

    const ambiguous = executeDevCommand('set player ADA hp 10', context);
    expectRejected(ambiguous, 'invalid_args');
    expect(combatOf(context, 'p1').hp).not.toBe(10);

    expectRejected(executeDevCommand('set player nobody hp 10', context), 'invalid_args');
  });

  it('rejects unknown fields and out-of-bounds values without mutating', () => {
    for (const command of [
      'set player - hp 201',
      'set player - hp -1',
      'set player - hp abc',
      'set player - embers 4',
      'set player - kills -1',
      'set player - tag 5',
      'set player - mana 1',
      'set player - hp',
      'set player - - 1',
      'set player',
    ]) {
      const context = makeContext();
      const state = combatOf(context, 'p1');
      const before = { hp: state.hp, downed: state.downed, embers: state.embers };
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect({ hp: state.hp, downed: state.downed, embers: state.embers }, command).toEqual(before);
    }
  });
});

describe('dev edits: set enemy', () => {
  it('edits hp and removes an enemy set to zero', () => {
    const context = makeContext();
    const enemy = context.world.enemies[0];
    if (enemy === undefined) {
      throw new Error('missing enemy');
    }

    dataOf(executeDevCommand(`set enemy ${enemy.id} hp 1`, context));
    expect(enemy.hp).toBe(1);

    dataOf(executeDevCommand(`set enemy ${enemy.id} hp 0`, context));
    expect(context.world.enemies.some((candidate) => candidate.id === enemy.id)).toBe(false);
  });

  it('clamps enemy coordinates to the arena bounds without obstacle resolution', () => {
    const context = makeContext();
    const enemy = context.world.enemies[0];
    if (enemy === undefined) {
      throw new Error('missing enemy');
    }

    dataOf(executeDevCommand(`set enemy ${enemy.id} x 5000`, context));
    dataOf(executeDevCommand(`set enemy ${enemy.id} y -50`, context));

    expect(enemy.x).toBe(CAMPSITE.width);
    expect(enemy.y).toBe(0);
  });

  it('rejects unknown ids, out-of-range hp, and unknown fields', () => {
    const context = makeContext();
    const enemy = context.world.enemies[0];
    if (enemy === undefined) {
      throw new Error('missing enemy');
    }
    const before = { hp: enemy.hp, x: enemy.x, y: enemy.y };

    for (const command of [
      'set enemy 999 hp 1',
      'set enemy abc hp 1',
      `set enemy ${enemy.id} hp ${enemy.maxHp + 1}`,
      'set enemy 1 mana 1',
      'set enemy',
    ]) {
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
    expect({ hp: enemy.hp, x: enemy.x, y: enemy.y }).toEqual(before);
  });
});

describe('dev edits: set fire', () => {
  it('sets the fire to a value in range, including zero for the next tick', () => {
    const context = makeContext();

    dataOf(executeDevCommand('set fire - hp 50', context));
    expect(context.world.fireHp).toBe(50);

    dataOf(executeDevCommand('set fire - hp 0', context));
    expect(context.world.fireHp).toBe(0);
  });

  it('rejects a wrong id, a wrong field, or an out-of-range value', () => {
    for (const command of [
      'set fire 1 hp 10',
      'set fire - mana 10',
      'set fire - hp -1',
      'set fire - hp 101',
      'set fire - hp abc',
    ]) {
      const context = makeContext();
      const before = context.world.fireHp;
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(context.world.fireHp, command).toBe(before);
    }
  });
});
