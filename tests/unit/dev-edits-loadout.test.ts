import { describe, expect, it } from 'vitest';
import { CARDS, WEAPONS } from '@emberfall/content';
import { executeDevCommand } from '../../server/src/dev.ts';
import { makeContext, dataOf, expectRejected, combatOf } from './dev-edits-fixtures.ts';
import type { StateData, HelpData } from './dev-edits-fixtures.ts';

describe('dev edits: weapon', () => {
  it('equips each valid weapon id immediately and preserves passive stacks', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { sharpened_embers: 2, quick_hands: 1 };
    state.tag = 1;

    for (const weapon of WEAPONS) {
      const data = dataOf<{
        playerId: string;
        weaponId: string;
        wireId: number;
        name: string;
      }>(executeDevCommand(`weapon ${weapon.id}`, context));

      expect(data).toMatchObject({
        playerId: 'p1',
        weaponId: weapon.id,
        wireId: weapon.wireId,
        name: weapon.name,
      });
      expect(state.weaponId, weapon.id).toBe(weapon.id);
      expect(state.loadout, weapon.id).toEqual({ sharpened_embers: 2, quick_hands: 1 });
      expect(state.tag, weapon.id).toBe(1);
    }
  });

  it('rejects unknown and missing weapon ids without changing the loadout', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');
    state.loadout = { quick_hands: 1 };
    const before = state.weaponId;

    const unknown = executeDevCommand('weapon nope', context);
    expectRejected(unknown, 'invalid_args');
    for (const weapon of WEAPONS) {
      expect(unknown.message ?? '', weapon.id).toContain(weapon.id);
    }

    for (const command of ['weapon', 'weapon scatter extra', 'weapon Ember_Pistol']) {
      expectRejected(executeDevCommand(command, context), 'invalid_args');
    }
    expect(state.weaponId).toBe(before);
    expect(state.loadout).toEqual({ quick_hands: 1 });
  });

  it('reports the active weapon in loadout and documents the verb in help', () => {
    const context = makeContext();
    dataOf(executeDevCommand('weapon needle', context));

    const loadouts = dataOf<{ players: Array<{ id: string; weaponId: string }> }>(
      executeDevCommand('loadout', context),
    );
    expect(loadouts.players.find((player) => player.id === 'p1')?.weaponId).toBe('needle');

    const help = dataOf<HelpData>(executeDevCommand('help', context));
    const entry = help.commands.find((command) => command.verb === 'weapon');
    expect(entry?.usage).toBe('weapon <id>');
    expect(entry?.summary.length).toBeGreaterThan(0);
  });
});

describe('dev edits: flame wand, chain spark, and burn cards (FR-9 / AC-9)', () => {
  const newWeapons = [
    { id: 'flamewand', wireId: 4, name: 'Flame Wand' },
    { id: 'spark', wireId: 5, name: 'Chain Spark' },
  ] as const;

  const newCards = [
    { id: 'kindling', tag: 1 },
    { id: 'wildfire', tag: 1 },
    { id: 'w_flame', tag: 1, replacesWeaponId: 'flamewand' },
    { id: 'w_spark', tag: 2, replacesWeaponId: 'spark' },
  ] as const;

  it('equips flamewand and spark immediately and reports them through loadout', () => {
    for (const weapon of newWeapons) {
      const context = makeContext();
      const state = combatOf(context, 'p1');
      state.loadout = { sharpened_embers: 2 };
      state.tag = 1;

      const data = dataOf<{
        playerId: string;
        weaponId: string;
        wireId: number;
        name: string;
      }>(executeDevCommand(`weapon ${weapon.id}`, context));

      expect(data).toMatchObject({
        playerId: 'p1',
        weaponId: weapon.id,
        wireId: weapon.wireId,
        name: weapon.name,
      });
      expect(state.weaponId, weapon.id).toBe(weapon.id);
      expect(state.loadout, weapon.id).toEqual({ sharpened_embers: 2 });
      expect(state.tag, weapon.id).toBe(1);

      const loadouts = dataOf<{ players: Array<{ id: string; weaponId: string }> }>(
        executeDevCommand('loadout', context),
      );
      expect(loadouts.players.find((player) => player.id === 'p1')?.weaponId).toBe(weapon.id);
    }
  });

  it('applies kindling, wildfire, w_flame and w_spark cleanly', () => {
    for (const card of newCards) {
      const context = makeContext();
      const state = combatOf(context, 'p1');

      const data = dataOf<{ cardId: string; stacks: number; tag: number }>(
        executeDevCommand(`card ${card.id}`, context),
      );

      expect(data).toMatchObject({ cardId: card.id, stacks: 1, tag: card.tag });
      expect(state.loadout[card.id], card.id).toBe(1);
      expect(state.tag, card.id).toBe(card.tag);
      if ('replacesWeaponId' in card) {
        expect(state.weaponId, card.id).toBe(card.replacesWeaponId);
      }

      const cards = dataOf<{ cards: Array<{ id: string }> }>(executeDevCommand('cards', context));
      expect(cards.cards.map((candidate) => candidate.id)).toContain(card.id);
    }
  });

  it('stacks kindling twice and stops at the card maximum', () => {
    const context = makeContext();
    const state = combatOf(context, 'p1');

    expect(dataOf<{ stacks: number }>(executeDevCommand('card kindling', context)).stacks).toBe(1);
    expect(dataOf<{ stacks: number }>(executeDevCommand('card kindling', context)).stacks).toBe(2);
    expect(state.loadout.kindling).toBe(2);
    expectRejected(executeDevCommand('card kindling', context), 'invalid_phase');
    expect(state.loadout.kindling).toBe(2);
  });

  it('lists the new weapon ids in the unknown-weapon error', () => {
    const context = makeContext();
    const unknown = executeDevCommand('weapon plasma_cannon', context);
    expectRejected(unknown, 'invalid_args');
    for (const weapon of newWeapons) {
      expect(unknown.message ?? '', weapon.id).toContain(weapon.id);
    }
  });
});

describe('dev edits: state and help', () => {
  it('reports seed, collision, and per-player invulnerability in state', () => {
    const context = makeContext();
    dataOf(executeDevCommand('seed devroom', context));
    dataOf(executeDevCommand('collision off', context));
    dataOf(executeDevCommand('invuln on', context));

    const state = dataOf<StateData>(executeDevCommand('state', context));

    expect(state.seed).toBe('devroom');
    expect(state.collisionEnabled).toBe(false);
    expect(state.players[0]?.invulnerable).toBe(true);
  });

  it('lists every new verb with usage and a summary', () => {
    const context = makeContext();
    const data = dataOf<HelpData>(executeDevCommand('help', context));
    const verbs = data.commands.map((command) => command.verb);

    for (const verb of [
      'spawn',
      'spawnAt',
      'clear',
      'boss',
      'set',
      'heal',
      'down',
      'revive',
      'bleedout',
      'hp',
      'teleport',
      'invuln',
      'card',
      'clearCards',
      'embers',
      'collision',
      'seed',
      'restart',
    ]) {
      expect(verbs, verb).toContain(verb);
    }

    for (const command of data.commands) {
      expect(command.usage.length).toBeGreaterThan(0);
      expect(command.summary.length).toBeGreaterThan(0);
    }
  });

  it('keeps cards returning every content card', () => {
    const context = makeContext();
    const data = dataOf<{ cards: Array<{ id: string }> }>(executeDevCommand('cards', context));
    expect(data.cards).toHaveLength(CARDS.length);
  });
});

describe('dev edits: flare charge', () => {
  it('sets an integer charge, clears the last stoker, and reports it in state', () => {
    const context = makeContext();
    context.world.flareCharge = 10;
    context.world.flareLastStokerId = 'p1';

    const result = executeDevCommand('charge 80', context);

    expect(result.ok).toBe(true);
    expect(result.output).toBe('Charge set to 80.');
    expect(context.world.flareCharge).toBe(80);
    expect(context.world.flareLastStokerId).toBeNull();
    expect(dataOf<StateData>(executeDevCommand('state', context)).flareCharge).toBe(80);
  });

  it('rejects out-of-range, fractional, missing, and non-numeric charges', () => {
    for (const command of ['charge 101', 'charge -1', 'charge 8.5', 'charge abc', 'charge']) {
      const context = makeContext();
      context.world.flareCharge = 12;
      expectRejected(executeDevCommand(command, context), 'invalid_args');
      expect(context.world.flareCharge).toBe(12);
    }
  });
});
