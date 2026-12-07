import {
  BOSS_PHASE,
  BOSS_STATE,
  NIGHT_PHASE,
  type SnapshotBoss,
  type SnapshotMessage,
  type SnapshotPlayer,
} from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import {
  AudioSnapshotTracker,
  createDynamicMixInput,
  detectSnapshotCues,
  isLastEmber,
  musicStateForSnapshot,
  writeDynamicMixInput,
} from '../../client/src/audio/events';

function player(id: string, overrides: Partial<SnapshotPlayer> = {}): SnapshotPlayer {
  return {
    id,
    name: id,
    x: 0,
    y: 0,
    aim: 0,
    hp: 100,
    downed: false,
    kills: 0,
    embers: 0,
    tag: 0,
    bleedoutMs: 0,
    revives: 0,
    weaponId: 1,
    ...overrides,
  };
}

function boss(overrides: Partial<SnapshotBoss> = {}): SnapshotBoss {
  return {
    id: 1,
    kind: 6,
    x: 0,
    y: 0,
    hp: 1000,
    maxHp: 1000,
    phase: BOSS_PHASE.one,
    state: BOSS_STATE.active,
    shieldUp: true,
    weakPointMs: 0,
    enrageMs: 90_000,
    warningMs: 0,
    attackKind: 0,
    attackImpactMs: 0,
    ...overrides,
  };
}

function snapshot(overrides: Partial<SnapshotMessage> = {}): SnapshotMessage {
  return {
    type: 'snapshot',
    tick: 1,
    serverTimeMs: 1000,
    roomCode: 'ABCD',
    night: 1,
    phase: NIGHT_PHASE.night,
    remainingMs: 60_000,
    lightRadius: 200,
    flareCharge: 0,
    fireHp: 100,
    fireMaxHp: 100,
    ended: false,
    players: [player('p1')],
    embers: [],
    enemies: [],
    projectiles: [],
    boss: null,
    ...overrides,
  };
}

describe('snapshot music and mix mapping', () => {
  it('maps phases and Night 10 onto the six music beds', () => {
    expect(musicStateForSnapshot(1, NIGHT_PHASE.night)).toBe('night');
    expect(musicStateForSnapshot(10, NIGHT_PHASE.night)).toBe('night10');
    expect(musicStateForSnapshot(10, NIGHT_PHASE.dawn)).toBe('dawn');
    expect(musicStateForSnapshot(10, NIGHT_PHASE.victory)).toBe('victory');
    expect(musicStateForSnapshot(10, NIGHT_PHASE.defeat)).toBe('defeat');
    expect(musicStateForSnapshot(1, -1)).toBe('lobby');
  });

  it('writes mix values into the caller object without allocating', () => {
    const out = createDynamicMixInput();
    writeDynamicMixInput(
      snapshot({
        night: 4,
        fireHp: 25,
        enemies: [{ id: 1, kind: 1, x: 0, y: 0, hp: 1, maxHp: 1 }],
      }),
      out,
    );
    expect(out).toEqual({
      fireHpRatio: 0.25,
      enemyCount: 1,
      nightNumber: 4,
      musicState: 'night',
    });
    const same = out;
    writeDynamicMixInput(snapshot({ fireMaxHp: 0 }), same);
    expect(same).toBe(out);
    expect(same.fireHpRatio).toBe(1);
  });
});

describe('Last Ember detection', () => {
  it('needs a multi-player room with exactly one survivor and a downed teammate', () => {
    expect(isLastEmber([player('p1', { downed: true })])).toBe(false);
    expect(isLastEmber([player('p1'), player('p2', { downed: true })])).toBe(true);
    expect(
      isLastEmber([player('p1'), player('p2', { downed: true }), player('p3', { downed: true })]),
    ).toBe(true);
    expect(isLastEmber([player('p1'), player('p2', { downed: true }), player('p3')])).toBe(false);
  });
});

describe('snapshot transition cues', () => {
  it('ignores duplicate or reset ticks', () => {
    const previous = snapshot({ tick: 10 });
    expect(detectSnapshotCues(previous, snapshot({ tick: 10 }), false)).toEqual([]);
    expect(detectSnapshotCues(previous, snapshot({ tick: 9 }), false)).toEqual([]);
  });

  it('emits campfire.hit only while both snapshots are in an active night', () => {
    const wounded = snapshot({ tick: 2, fireHp: 80 });
    expect(detectSnapshotCues(snapshot({ tick: 1 }), wounded, false)).toEqual(['campfire.hit']);
    expect(
      detectSnapshotCues(snapshot({ tick: 1, phase: NIGHT_PHASE.dawn }), wounded, false),
    ).not.toContain('campfire.hit');
    expect(
      detectSnapshotCues(snapshot({ tick: 1 }), snapshot({ tick: 2, fireHp: 100 }), false),
    ).toEqual([]);
  });

  it('emits player.downed on the false-to-true edge only', () => {
    const downed = snapshot({
      tick: 2,
      players: [player('p1'), player('p2', { downed: true, hp: 0 })],
    });
    expect(
      detectSnapshotCues(
        snapshot({ tick: 1, players: [player('p1'), player('p2')] }),
        downed,
        false,
      ),
    ).toEqual(['player.downed', 'player.last_ember']);
    expect(
      detectSnapshotCues(downed, snapshot({ tick: 3, players: downed.players }), true),
    ).toEqual([]);
  });

  it('emits night_start after dawn or on a higher night number', () => {
    expect(
      detectSnapshotCues(
        snapshot({ tick: 1, phase: NIGHT_PHASE.dawn }),
        snapshot({ tick: 2 }),
        false,
      ),
    ).toContain('progression.night_start');
    expect(
      detectSnapshotCues(snapshot({ tick: 1, night: 3 }), snapshot({ tick: 2, night: 4 }), false),
    ).toContain('progression.night_start');
    expect(detectSnapshotCues(snapshot({ tick: 1 }), snapshot({ tick: 2 }), false)).toEqual([]);
  });

  it('maps Warden intro, weak point, enrage and defeat edges', () => {
    expect(
      detectSnapshotCues(snapshot({ tick: 1 }), snapshot({ tick: 2, boss: boss() }), false),
    ).toEqual(['boss.warden_intro']);

    const broken = boss({ weakPointMs: 300, state: BOSS_STATE.staggered });
    const cues = detectSnapshotCues(
      snapshot({ tick: 1, boss: boss() }),
      snapshot({ tick: 2, boss: broken }),
      false,
    );
    expect(cues.filter((cue) => cue === 'boss.weakpoint_break')).toHaveLength(1);
    expect(
      detectSnapshotCues(
        snapshot({ tick: 1, boss: boss({ weakPointMs: 300 }) }),
        snapshot({ tick: 2, boss: boss() }),
        false,
      ),
    ).not.toContain('boss.weakpoint_break');

    expect(
      detectSnapshotCues(
        snapshot({ tick: 1, boss: boss() }),
        snapshot({ tick: 2, boss: boss({ enrageMs: 0 }) }),
        false,
      ),
    ).toContain('boss.enrage');
    expect(
      detectSnapshotCues(
        snapshot({ tick: 1, boss: boss({ enrageMs: 0, phase: BOSS_PHASE.two }) }),
        snapshot({ tick: 2, boss: boss({ enrageMs: 0, phase: BOSS_PHASE.two }) }),
        false,
      ),
    ).not.toContain('boss.enrage');

    expect(
      detectSnapshotCues(snapshot({ tick: 1, boss: boss() }), snapshot({ tick: 2 }), false),
    ).toEqual(['boss.defeat']);
    expect(
      detectSnapshotCues(
        snapshot({ tick: 1, boss: boss() }),
        snapshot({ tick: 2, phase: NIGHT_PHASE.defeat }),
        false,
      ),
    ).not.toContain('boss.defeat');
  });
});

describe('AudioSnapshotTracker', () => {
  it('baseline the first snapshot and clears state on reset', () => {
    const tracker = new AudioSnapshotTracker();
    const out = createDynamicMixInput();
    expect(tracker.observe(snapshot({ boss: boss() }), out)).toEqual([]);
    expect(out.musicState).toBe('night');

    expect(tracker.observe(snapshot({ tick: 2, fireHp: 70, boss: null }), out)).toEqual([
      'campfire.hit',
      'boss.defeat',
    ]);
    tracker.reset();
    expect(tracker.observe(snapshot({ tick: 3, boss: boss() }), out)).toEqual([]);
  });

  it('does not repeat Last Ember after a reset baseline', () => {
    const tracker = new AudioSnapshotTracker();
    const out = createDynamicMixInput();
    const lastEmber = snapshot({
      tick: 2,
      players: [player('p1'), player('p2', { downed: true, hp: 0 })],
    });
    tracker.observe(snapshot(), out);
    expect(tracker.observe(lastEmber, out)).toContain('player.last_ember');
    expect(tracker.observe(snapshot({ tick: 3, players: lastEmber.players }), out)).toEqual([]);
    tracker.reset();
    tracker.observe(snapshot({ tick: 4 }), out);
    expect(tracker.observe(snapshot({ tick: 5, players: lastEmber.players }), out)).toEqual([
      'player.last_ember',
    ]);
  });
});
