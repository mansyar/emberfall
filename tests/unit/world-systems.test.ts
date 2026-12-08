import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NIGHT_PHASE, createRng } from '@emberfall/shared';
import {
  BRUTE,
  CAMPSITE,
  CINDER,
  DEFAULT_WEAPON_ID,
  NEEDLE,
  SCATTER,
  SHADE,
  SPITTER,
  STOKE,
  SWARMLING,
} from '@emberfall/content';
import {
  applyReport,
  beginDawnOffer,
  createWorld,
  damageFire,
  endNight,
  ensurePlayer,
  flareTier,
  jumpToNight,
  pickCard,
  kindsClearedByTier,
  removePlayer,
  restartRun,
  settleIneligibleStoke,
  settleStoke,
  startCombat,
  startNextNight,
  startStoke,
  stepWorld,
  stopStoke,
  type WorldState,
} from '../../server/src/sim/world.ts';
import { report, downPlayer, stokeWorld, flareWorld } from './world-fixtures.ts';

describe('simulation determinism', () => {
  const players = [{ id: 'p1', x: 640, y: 300 }];

  function fought(seed: number): WorldState {
    const world = createWorld(createRng(seed));
    ensurePlayer(world, 'p1');
    startCombat(world, players);
    let nowMs = 0;
    for (let step = 0; step < 40; step += 1) {
      nowMs += 50;
      stepWorld(world, players, nowMs, 50);
    }
    return world;
  }

  it('spawns and steps identically for the same seed', () => {
    expect(fought(7).enemies).toEqual(fought(7).enemies);
  });

  it('differs for another seed', () => {
    expect(fought(8).enemies).not.toEqual(fought(7).enemies);
  });

  it('never uses Math.random in the simulation source', () => {
    const directory = new URL('../../server/src/sim/', import.meta.url);
    const files = readdirSync(directory).filter((name) => name.endsWith('.ts'));

    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(new URL(file, directory), 'utf8');
      expect(source, `${file} must use the seeded RNG`).not.toContain('Math.random');
    }
  });

  it('never reads Date.now in the simulation source', () => {
    const directory = new URL('../../server/src/sim/', import.meta.url);
    const files = readdirSync(directory).filter((name) => name.endsWith('.ts'));

    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(new URL(file, directory), 'utf8');
      expect(source, `${file} must take its clock from the tick loop`).not.toContain('Date.now(');
    }
  });
});

describe('stoke sessions', () => {
  it('credits the full ceiling after three seconds', () => {
    const world = stokeWorld();

    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 3000;
    expect(stopStoke(world, 'p1', 100)).toBeNull();

    expect(world.flareCharge).toBe(100);
    expect(world.flareLastStokerId).toBe('p1');
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
  });

  it('floors a one-second session to 33 charge', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1000;
    stopStoke(world, 'p1', 100);

    expect(world.flareCharge).toBe(33);
  });

  it('keeps only the earned part of an oversized release and caps the total', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 90);
    expect(world.flareCharge).toBe(50);

    startStoke(world, 'p1');
    world.simTimeMs = 3000;
    stopStoke(world, 'p1', 100);
    expect(world.flareCharge).toBe(100);
  });

  it('bills a stoke opened before the first tick from the sim clock', () => {
    const world = stokeWorld();
    // A fresh room is created between ticks, so the world has never been stepped.
    expect(world.wallClockMs).toBe(0);
    expect(startStoke(world, 'p1')).toBeNull();
    // The room's first tick stamps a real epoch clock; subtracting the sentinel
    // would read as 1970 and saturate the ceiling.
    stepWorld(world, [], 1_700_000_000_000, 50);
    // The first tick backfills the receipt, so the channel is anchored to real
    // time from that instant rather than staying on the sentinel forever.
    expect(world.stokeChannelReceiptMs).toBe(1_700_000_000_000);
    world.simTimeMs = 1000;
    world.wallClockMs = 1_700_000_000_050;

    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(world.flareCharge).toBe(33);
  });

  it('lets the backfilled receipt bound a hold starved of sim ticks', () => {
    const world = stokeWorld();
    expect(startStoke(world, 'p1')).toBeNull();
    stepWorld(world, [], 1_700_000_000_000, 50);
    // Three real seconds pass but the loop only manages 200 ms of sim time;
    // without the backfill the receipt would stay null and this would credit 6.
    world.simTimeMs = 200;
    world.wallClockMs = 1_700_000_003_000;

    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(world.flareCharge).toBe(100);
  });

  it('shares one 3 s channel between two concurrent stokers', () => {
    const world = stokeWorld();
    ensurePlayer(world, 'p2');
    expect(startStoke(world, 'p1')).toBeNull();
    expect(startStoke(world, 'p2')).toBeNull();

    world.simTimeMs = 1500;
    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(stopStoke(world, 'p2', 100)).toBeNull();
    expect(world.flareCharge).toBe(50);
  });

  it('lets two concurrent stokers finish at 100 only at 3 s', () => {
    const world = stokeWorld();
    ensurePlayer(world, 'p2');
    expect(startStoke(world, 'p1')).toBeNull();
    expect(startStoke(world, 'p2')).toBeNull();

    world.simTimeMs = 2999;
    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(stopStoke(world, 'p2', 100)).toBeNull();
    expect(world.flareCharge).toBe(99);

    expect(startStoke(world, 'p1')).toBeNull();
    expect(startStoke(world, 'p2')).toBeNull();
    world.simTimeMs = 6000;
    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(stopStoke(world, 'p2', 100)).toBeNull();
    expect(world.flareCharge).toBe(100);
  });

  it('gives a later stoker a fresh channel once the previous one closed', () => {
    const world = stokeWorld();
    ensurePlayer(world, 'p2');
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 100);
    expect(world.flareCharge).toBe(50);

    startStoke(world, 'p2');
    world.simTimeMs = 3000;
    stopStoke(world, 'p2', 100);
    expect(world.flareCharge).toBe(100);
  });

  it('does not let four concurrent stokers beat the shared ceiling', () => {
    const world = stokeWorld();
    for (const id of ['p2', 'p3', 'p4']) {
      ensurePlayer(world, id);
    }
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      expect(startStoke(world, id)).toBeNull();
    }

    world.simTimeMs = 1500;
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      expect(stopStoke(world, id, 100)).toBeNull();
    }
    expect(world.flareCharge).toBe(50);
  });

  it('refuses a second stop without crediting anything', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 50);

    expect(stopStoke(world, 'p1', 100)).toBe('not_stoking');
    expect(world.flareCharge).toBe(50);
    expect(world.flareLastStokerId).toBe('p1');
  });

  it('keeps the original start time on a repeat start', () => {
    const world = stokeWorld();
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 1000;
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 2000;
    stopStoke(world, 'p1', 100);

    expect(world.flareCharge).toBe(66);
  });

  it('refuses an out-of-range start', () => {
    const world = stokeWorld();
    applyReport(
      world,
      CAMPSITE.fire,
      report({
        x: CAMPSITE.fire.x + 200,
        y: CAMPSITE.fire.y,
      }),
    );

    expect(startStoke(world, 'p1')).toBe('range');
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
  });

  it('accepts one pixel past the reported range but refuses past the latency allowance', () => {
    const near = stokeWorld();
    ensurePlayer(near, 'p1').lastPosition = {
      x: CAMPSITE.fire.x + STOKE.rangePx + 1,
      y: CAMPSITE.fire.y,
    };
    expect(startStoke(near, 'p1')).toBeNull();

    const late = stokeWorld();
    ensurePlayer(late, 'p1').lastPosition = {
      x: CAMPSITE.fire.x + STOKE.rangePx + STOKE.rangeTolerancePx + 1,
      y: CAMPSITE.fire.y,
    };
    expect(startStoke(late, 'p1')).toBe('range');
  });

  it('refuses downed, missing, paused, ended, dead-fire, and non-night starters', () => {
    const downed = stokeWorld();
    downPlayer(downed, 'p1');
    expect(startStoke(downed, 'p1')).toBe('downed');
    expect(startStoke(downed, 'ghost')).toBe('downed');

    const paused = stokeWorld();
    paused.paused = true;
    expect(startStoke(paused, 'p1')).toBe('paused');

    const ended = stokeWorld();
    ended.ended = true;
    expect(startStoke(ended, 'p1')).toBe('ended');

    const noFire = stokeWorld();
    noFire.fireHp = 0;
    expect(startStoke(noFire, 'p1')).toBe('fire');

    const unstarted = createWorld(createRng(1));
    ensurePlayer(unstarted, 'p1');
    expect(startStoke(unstarted, 'p1')).toBe('phase');

    const dawn = stokeWorld();
    dawn.phase = NIGHT_PHASE.dawn;
    expect(startStoke(dawn, 'p1')).toBe('phase');
  });

  it('settles an open session from the server clock, ignoring a client number', () => {
    const world = stokeWorld();
    const state = ensurePlayer(world, 'p1');
    startStoke(world, 'p1');
    world.simTimeMs = 3000;

    settleStoke(world, state);

    expect(world.flareCharge).toBe(100);
    expect(world.flareLastStokerId).toBe('p1');
    expect(state.stokeStartMs).toBeNull();
    settleStoke(world, state);
    expect(world.flareCharge).toBe(100);
  });

  it('does not credit a stop or settle after a session was closed', () => {
    const world = stokeWorld();
    world.flareCharge = 20;
    world.flareLastStokerId = 'p2';
    const state = ensurePlayer(world, 'p1');

    expect(stopStoke(world, 'p1', 100)).toBe('not_stoking');
    settleStoke(world, state);

    expect(world.flareCharge).toBe(20);
    expect(world.flareLastStokerId).toBe('p2');
  });

  it('settles an out-of-range stoker with the part already earned', () => {
    const world = stokeWorld();
    const state = ensurePlayer(world, 'p1');
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 1000;

    state.lastPosition = {
      x: CAMPSITE.fire.x + STOKE.rangePx + STOKE.rangeTolerancePx + 1,
      y: CAMPSITE.fire.y,
    };
    settleIneligibleStoke(world);

    expect(world.flareCharge).toBe(33);
    expect(state.stokeStartMs).toBeNull();
    expect(stopStoke(world, 'p1', 100)).toBe('not_stoking');
    expect(world.flareCharge).toBe(33);
  });

  it('settles an open session while the room is paused', () => {
    const world = stokeWorld();
    const state = ensurePlayer(world, 'p1');
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 500;
    world.paused = true;

    settleIneligibleStoke(world);

    expect(world.flareCharge).toBe(16);
    expect(state.stokeStartMs).toBeNull();
  });

  it('leaves an in-range, alive stoker open', () => {
    const world = stokeWorld();
    expect(startStoke(world, 'p1')).toBeNull();
    world.simTimeMs = 1000;

    settleIneligibleStoke(world);

    expect(world.players.get('p1')?.stokeStartMs).toBe(0);
    expect(world.flareCharge).toBe(0);
    expect(stopStoke(world, 'p1', 100)).toBeNull();
    expect(world.flareCharge).toBe(33);
  });

  it('settles the open session when a player goes down, before embers drop', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 3000;

    applyReport(
      world,
      CAMPSITE.fire,
      report({
        x: CAMPSITE.fire.x,
        y: CAMPSITE.fire.y,
        hp: 0,
      }),
    );

    expect(world.flareCharge).toBe(100);
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
    expect(world.players.get('p1')?.downed).toBe(true);
  });

  it('settles the open session when a player leaves', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;

    removePlayer(world, 'p1');

    expect(world.flareCharge).toBe(50);
    expect(world.flareLastStokerId).toBe('p1');
    expect(world.players.size).toBe(0);
  });

  it('settles every open session before the fire death ends the run', () => {
    const world = stokeWorld();
    ensurePlayer(world, 'p2');
    startStoke(world, 'p1');
    startStoke(world, 'p2');
    world.simTimeMs = 3000;

    damageFire(world, world.fireHp);

    expect(world.flareCharge).toBe(100);
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
    expect(world.players.get('p2')?.stokeStartMs).toBeNull();
    expect(world.ended).toBe(true);
  });

  it('keeps charge across nights and clears open sessions on a jump', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 50);

    startNextNight(world);
    expect(world.flareCharge).toBe(50);

    startStoke(world, 'p1');
    expect(jumpToNight(world, 1)).toBe(true);
    expect(world.flareCharge).toBe(50);
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
  });

  it('clears all flare state on restart', () => {
    const world = stokeWorld();
    startStoke(world, 'p1');
    world.simTimeMs = 1500;
    stopStoke(world, 'p1', 50);
    world.lastFlare = { charge: 50, tier: 1, cleared: 1, emberHeal: 5 };

    restartRun(world, [{ id: 'p1', x: CAMPSITE.fire.x, y: CAMPSITE.fire.y }]);

    expect(world.flareCharge).toBe(0);
    expect(world.flareLastStokerId).toBeNull();
    expect(world.lastFlare).toBeNull();
    expect(world.players.get('p1')?.stokeStartMs).toBeNull();
  });
});

describe('dawn flare tiers', () => {
  it('resolves the tier table at the two thresholds', () => {
    expect(flareTier(20)).toBe(0);
    expect(flareTier(33)).toBe(0);
    expect(flareTier(34)).toBe(1);
    expect(flareTier(50)).toBe(1);
    expect(flareTier(66)).toBe(1);
    expect(flareTier(67)).toBe(2);
    expect(flareTier(80)).toBe(2);
    expect(flareTier(100)).toBe(2);
  });

  it('clears the declared kinds per tier', () => {
    expect(kindsClearedByTier(0)).toEqual([SWARMLING.kind, SPITTER.kind]);
    expect(kindsClearedByTier(1)).toEqual([SHADE.kind, SWARMLING.kind, CINDER.kind, SPITTER.kind]);
    expect(kindsClearedByTier(2)).toEqual([
      SHADE.kind,
      SWARMLING.kind,
      CINDER.kind,
      SPITTER.kind,
      BRUTE.kind,
    ]);
  });

  it('pays one ember per cleared enemy to the last stoker and advances their pity', () => {
    const world = flareWorld(
      Array.from({ length: 7 }, () => SHADE.kind),
      80,
    );
    const stoker = ensurePlayer(world, 'p2');
    world.flareLastStokerId = 'p2';

    endNight(world);

    expect(world.lastFlare).toEqual({ charge: 80, tier: 2, cleared: 7, emberHeal: 35 });
    expect(stoker.emberPity).toBe(2);
    expect(world.fireHp).toBe(100);
    expect(world.enemies).toEqual([]);
    expect(world.flareCharge).toBe(0);
    expect(world.flareLastStokerId).toBeNull();
  });

  it('falls back to the first player when the last stoker left', () => {
    const world = flareWorld(
      Array.from({ length: 5 }, () => SHADE.kind),
      80,
    );
    world.flareLastStokerId = 'gone';
    const first = world.players.values().next().value;
    if (first === undefined) {
      throw new Error('expected a player');
    }

    endNight(world);

    expect(first.emberPity).toBe(0);
    expect(world.lastFlare?.emberHeal).toBe(25);
  });

  it('removes above-tier enemies without paying for them', () => {
    const world = flareWorld(
      [
        ...Array.from({ length: 10 }, () => SWARMLING.kind),
        ...Array.from({ length: 3 }, () => SHADE.kind),
      ],
      20,
    );
    // A low fire leaves room for all ten in-tier embers, so the total is
    // unambiguous and the three above-tier Shades are the only unpaid clears.
    world.fireHp = 20;

    endNight(world);

    expect(world.lastFlare).toEqual({ charge: 20, tier: 0, cleared: 10, emberHeal: 50 });
    expect(world.fireHp).toBe(85);
    expect(world.enemies).toEqual([]);
  });

  it('adds three embers of fire HP for three Shade-class clears and advances pity three times', () => {
    const world = flareWorld(
      Array.from({ length: 3 }, () => SHADE.kind),
      100,
    );
    const stoker = ensurePlayer(world, 'p1');

    endNight(world);

    expect(world.lastFlare).toEqual({ charge: 100, tier: 2, cleared: 3, emberHeal: 15 });
    expect(stoker.emberPity).toBe(3);
    expect(world.fireHp).toBe(90);
  });

  it('reports only the heal the fire could absorb and still advances pity when clamped', () => {
    const world = flareWorld(
      Array.from({ length: 3 }, () => SHADE.kind),
      100,
    );
    const stoker = ensurePlayer(world, 'p1');
    world.fireHp = 95;

    endNight(world);

    // Five HP of room at 95/100, so three clears pay 15 nominally but only
    // five is applied. The pity counter still advances for all three clears.
    expect(world.lastFlare).toEqual({ charge: 100, tier: 2, cleared: 3, emberHeal: 5 });
    expect(stoker.emberPity).toBe(3);
    expect(world.fireHp).toBe(100);
  });

  it('spends nothing at zero charge even with tier-zero enemies on the field', () => {
    const world = flareWorld(
      Array.from({ length: 3 }, () => SWARMLING.kind),
      0,
    );
    const state = ensurePlayer(world, 'p1');
    state.emberPity = 3;
    const fireHpBeforeFlare = world.fireHp;

    endNight(world);

    expect(world.lastFlare).toEqual({ charge: 0, tier: 0, cleared: 0, emberHeal: 0 });
    expect(state.emberPity).toBe(3);
    expect(world.fireHp).toBe(fireHpBeforeFlare + world.run.dawnFireHeal);
    expect(world.enemies).toEqual([]);
  });

  it('spends the charge exactly once at dawn', () => {
    const world = flareWorld([SHADE.kind], 100);

    endNight(world);
    expect(world.flareCharge).toBe(0);
    expect(world.lastFlare).not.toBeNull();

    endNight(world);
    expect(world.lastFlare).toEqual({ charge: 0, tier: 0, cleared: 0, emberHeal: 0 });
  });
});

describe('weapon loadouts (FR-3, FR-5, AC-2, AC-3)', () => {
  function dawnWorld(): WorldState {
    const world = createWorld(() => 0.5);
    const state = ensurePlayer(world, 'p1');
    world.phase = NIGHT_PHASE.dawn;
    state.picksRemaining = 1;
    return world;
  }

  it('starts every player on the pistol with no picked weapons', () => {
    const world = createWorld(() => 0.5);
    const state = ensurePlayer(world, 'late_joiner');

    expect(state.weaponId).toBe(DEFAULT_WEAPON_ID);
    expect(state.loadout).toEqual({});
  });

  it('equips a picked weapon without erasing a nonzero badge tag', () => {
    const world = dawnWorld();
    const state = world.players.get('p1');
    expect(state).toBeDefined();
    if (state === undefined) {
      return;
    }
    state.tag = 3;
    state.offer = ['w_scatter'];

    expect(pickCard(world, 'p1', 'w_scatter')).toBe(true);
    expect(state.weaponId).toBe(SCATTER.id);
    expect(state.loadout.w_scatter).toBe(1);
    expect(state.tag).toBe(3);
    expect(state.picksRemaining).toBe(0);
  });

  it('does not replace a badge tag with the neutral tag of a weapon card', () => {
    const world = dawnWorld();
    const state = world.players.get('p1');
    if (state === undefined) {
      return;
    }
    state.tag = 2;
    state.offer = ['w_scatter'];

    pickCard(world, 'p1', 'w_scatter');
    expect(state.tag).toBe(2);
  });

  it('excludes only the picked weapon card from later offers', () => {
    const world = dawnWorld();
    const state = world.players.get('p1');
    if (state === undefined) {
      return;
    }
    state.offer = ['w_needle'];

    expect(pickCard(world, 'p1', 'w_needle')).toBe(true);
    expect(state.weaponId).toBe(NEEDLE.id);

    state.picksRemaining = 1;
    let scatterOffered = false;
    for (let seed = 0; seed < 15; seed += 1) {
      world.random = () => seed / 15;
      beginDawnOffer(world, 'p1');
      expect(state.offer).not.toContain('w_needle');
      if (state.offer.includes('w_scatter')) {
        scatterOffered = true;
      }
    }
    expect(scatterOffered).toBe(true);
  });

  it('restores the pistol and clears picked history on restart', () => {
    const world = dawnWorld();
    const state = world.players.get('p1');
    if (state === undefined) {
      return;
    }
    state.offer = ['w_needle'];
    pickCard(world, 'p1', 'w_needle');
    expect(state.weaponId).toBe(NEEDLE.id);

    restartRun(world, [{ id: 'p1', x: CAMPSITE.fire.x, y: CAMPSITE.fire.y }]);

    const fresh = world.players.get('p1');
    expect(fresh?.weaponId).toBe(DEFAULT_WEAPON_ID);
    expect(fresh?.loadout).toEqual({});
    expect(fresh?.tag).toBe(0);
  });
});
