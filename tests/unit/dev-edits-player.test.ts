import { describe, expect, it } from 'vitest';
import { CAMPSITE, EMBER } from '@emberfall/content';
import { MAX_HP } from '@emberfall/shared';
import { executeDevCommand } from '../../server/src/dev.ts';
import { PLAYER_RADIUS_PX, applyReport } from '../../server/src/sim/world.ts';
import { makeContext, dataOf, expectRejected, combatOf } from './dev-edits-fixtures.ts';
import type { StateData } from './dev-edits-fixtures.ts';

describe('dev edits: player verbs', () => {
  it('heals to the loadout max HP and clears downed', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { thicker_cloak: 2 };
    state.hp = 5;
    state.downed = true;

    dataOf(executeDevCommand('heal', context));

    expect(state.hp).toBe(140);
    expect(state.downed).toBe(false);
  });

  it('downs and revives at the run revive percentage', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { thicker_cloak: 2 };

    dataOf(executeDevCommand('down', context));
    expect(state.hp).toBe(0);
    expect(state.downed).toBe(true);

    dataOf(executeDevCommand('revive', context));
    expect(state.hp).toBe(70);
    expect(state.downed).toBe(false);
  });

  it('sets hp, downing at zero and reviving above it', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    dataOf(executeDevCommand('hp 0', context));
    expect(state).toMatchObject({ hp: 0, downed: true });

    dataOf(executeDevCommand(`hp ${MAX_HP}`, context));
    expect(state).toMatchObject({ hp: MAX_HP, downed: false });
  });

  it('teleports inside the arena with the player radius inset and leaves aim alone', () => {
    const context = makeContext();
    const player = context.room.players.get('p1');
    if (player === undefined) {
      throw new Error('missing player');
    }
    player.aim = 2.5;

    dataOf(executeDevCommand('teleport 300 200', context));
    expect(player).toMatchObject({ x: 300, y: 200, aim: 2.5 });

    dataOf(executeDevCommand('teleport -50 900', context));
    expect(player.x).toBe(PLAYER_RADIUS_PX);
    expect(player.y).toBe(CAMPSITE.height - PLAYER_RADIUS_PX);
    expect(player.aim).toBe(2.5);
  });

  it('targets another player by display name', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);
    const other = context.room.players.get('p2');
    if (other === undefined) {
      throw new Error('missing player');
    }

    dataOf(executeDevCommand('teleport 400 300 bo', context));
    expect(other).toMatchObject({ x: 400, y: 300 });
    expect(combatOf(context, 'p2').hp).toBe(100);
  });

  it('turns invulnerability on and off and reports it in state and players', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.hp = 77;

    const data = dataOf<{ on: boolean; invulnerable: boolean }>(
      executeDevCommand('invuln on', context),
    );
    expect(data.on).toBe(true);
    expect(data.invulnerable).toBe(true);

    const reported = dataOf<StateData>(executeDevCommand('state', context));
    expect(reported.players[0]?.invulnerable).toBe(true);

    dataOf(executeDevCommand('invuln off', context));
    expect(state.invulnerable).toBe(false);
  });

  it('rejects bad arity and bad values before mutating', () => {
    for (const command of [
      'heal now please',
      'down now please',
      'revive now please',
      'hp',
      'hp 201',
      'hp -1',
      'hp abc',
      'teleport 1',
      'teleport a b',
      'teleport 1 2 3 4',
      'invuln maybe',
      'invuln',
      'invuln on now please',
    ]) {
      const context = makeContext();
      const state = combatOf(context, 'p1');
      const before = { hp: state.hp, downed: state.downed };
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect({ hp: state.hp, downed: state.downed }, command).toEqual(before);
    }
  });
});

describe('dev edits: invulnerability and reported damage', () => {
  it('keeps previous HP/downed while updating position, then accepts damage again', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.hp = 77;

    dataOf(executeDevCommand('invuln on', context));
    const position = applyReport(
      context.world,
      { x: 120, y: 140 },
      {
        playerId: 'p1',
        x: 400,
        y: 300,
        hp: 0,
        downed: true,
      },
    );

    expect(position).toEqual({ x: 400, y: 300 });
    expect(state.hp).toBe(77);
    expect(state.downed).toBe(false);

    dataOf(executeDevCommand('invuln off', context));
    applyReport(
      context.world,
      { x: 400, y: 300 },
      {
        playerId: 'p1',
        x: 400,
        y: 300,
        hp: 0,
        downed: true,
      },
    );
    expect(state.hp).toBe(0);
    expect(state.downed).toBe(true);
  });
});

describe('dev edits: cards and embers', () => {
  it('grants one stack of a known card and updates the tag', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    const data = dataOf<{ cardId: string; stacks: number; tag: number }>(
      executeDevCommand('card sharpened_embers', context),
    );

    expect(data).toMatchObject({ cardId: 'sharpened_embers', stacks: 1, tag: 1 });
    expect(state.loadout).toEqual({ sharpened_embers: 1 });
    expect(state.tag).toBe(1);
  });

  it('targets another player and stops at the card maximum', () => {
    const context = makeContext([
      ['p1', 'Ada'],
      ['p2', 'Bo'],
    ]);
    const state = combatOf(context, 'p2');

    for (let stack = 1; stack <= 3; stack += 1) {
      const data = dataOf<{ stacks: number }>(
        executeDevCommand('card sharpened_embers bo', context),
      );
      expect(data.stacks).toBe(stack);
    }
    expect(state.loadout.sharpened_embers).toBe(3);

    expectRejected(executeDevCommand('card sharpened_embers bo', context), 'invalid_phase');
    expect(state.loadout.sharpened_embers).toBe(3);
  });

  it('rejects an unknown card and a missing card id', () => {
    for (const command of ['card nope', 'card']) {
      const context = makeContext();
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
  });

  it('clears the loadout, tag, offer, picks, and ready flag', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { quick_hands: 2 };
    state.tag = 1;
    state.offer = ['quick_hands'];
    state.picksRemaining = 2;
    state.ready = true;
    state.bankedPicks = 1;

    dataOf(executeDevCommand('clearCards', context));

    expect(state.loadout).toEqual({});
    expect(state.tag).toBe(0);
    expect(state.offer).toEqual([]);
    expect(state.picksRemaining).toBe(0);
    expect(state.ready).toBe(false);
    expect(state.bankedPicks).toBe(1);
  });

  it('sets carried embers within the content cap', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    dataOf(executeDevCommand(`embers ${EMBER.carryCap}`, context));
    expect(state.embers).toBe(EMBER.carryCap);

    for (const command of ['embers 4', 'embers -1', 'embers abc', 'embers']) {
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
    expect(state.embers).toBe(EMBER.carryCap);
  });
});
