import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BOSS_PHASE,
  BOSS_STATE,
  NIGHT_PHASE,
  type SnapshotBoss,
  type SnapshotMessage,
  type SnapshotPlayer,
} from '@emberfall/shared';
import { describe, expect, it } from 'vitest';

import { getCue, isCueId, resolveWeaponFireCue, type CueId } from '../../client/src/audio/cues';
import { createAudioEngine } from '../../client/src/audio/index';
import {
  playProceduralCue,
  type SynthAudioParam,
  type SynthBufferSource,
  type SynthContextLike,
  type SynthFilter,
  type SynthGain,
  type SynthOscillator,
} from '../../client/src/audio/synth';
import type { AudioBufferLike } from '../../client/src/audio/loader';
import type { AudioNodeLike } from '../../client/src/audio/types';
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
    shield: 0,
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
    burning: false,
    slowed: false,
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
        enemies: [{ id: 1, kind: 1, x: 0, y: 0, hp: 1, maxHp: 1, burning: false, slowed: false }],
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

class FakeAudioParam implements SynthAudioParam {
  value = 0;

  setValueAtTime(value: number, _at: number): void {
    this.value = value;
  }

  linearRampToValueAtTime(value: number, _at: number): void {
    this.value = value;
  }

  exponentialRampToValueAtTime(value: number, _at: number): void {
    this.value = value;
  }

  setTargetAtTime(target: number, _at: number, _ramp: number): void {
    this.value = target;
  }
}

class FakeNode implements AudioNodeLike {
  connect(_destination: AudioNodeLike): void {}
  disconnect(): void {}
}

class FakeSynthGain extends FakeNode implements SynthGain {
  readonly gain = new FakeAudioParam();
}

class FakeSynthOscillator extends FakeNode implements SynthOscillator {
  type = 'sine';
  readonly frequency = new FakeAudioParam();
  onended?: (() => void) | null;

  start(): void {}
  stop(): void {}
}

class FakeSynthBufferSource extends FakeNode implements SynthBufferSource {
  buffer: AudioBufferLike | null = null;
  onended?: (() => void) | null;

  start(): void {}
  stop(): void {}
}

class FakeSynthFilter extends FakeNode implements SynthFilter {
  type = 'lowpass';
  readonly frequency = new FakeAudioParam();
  readonly Q = new FakeAudioParam();
}

class FakeSynthContext implements SynthContextLike {
  readonly currentTime = 0;
  readonly sampleRate = 44100;
  readonly destination: AudioNodeLike = new FakeNode();
  readonly oscillators: FakeSynthOscillator[] = [];
  readonly sources: FakeSynthBufferSource[] = [];
  readonly filters: FakeSynthFilter[] = [];

  createGain(): SynthGain {
    return new FakeSynthGain();
  }

  createOscillator(): SynthOscillator {
    const oscillator = new FakeSynthOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createBufferSource(): SynthBufferSource {
    const source = new FakeSynthBufferSource();
    this.sources.push(source);
    return source;
  }

  createBiquadFilter(): SynthFilter {
    const filter = new FakeSynthFilter();
    this.filters.push(filter);
    return filter;
  }

  createBuffer(_channels: number, length: number, sampleRate: number): AudioBufferLike {
    const data = new Float32Array(length);
    return { duration: length / sampleRate, getChannelData: () => data };
  }
}

function synthFor(cueId: CueId): FakeSynthContext {
  const context = new FakeSynthContext();
  playProceduralCue(context, cueId, context.destination, 1);
  return context;
}

describe('weapon fire audio cues', () => {
  it('resolves every content weapon to its own cue with a safe fallback', () => {
    expect(resolveWeaponFireCue('ember_pistol')).toBe('weapon.fire.ember_pistol');
    expect(resolveWeaponFireCue('scatter')).toBe('weapon.fire.scatter');
    expect(resolveWeaponFireCue('needle')).toBe('weapon.fire.needle');
    expect(resolveWeaponFireCue('not_a_weapon')).toBe('weapon.fire.ember_pistol');
    for (const id of ['weapon.fire.scatter', 'weapon.fire.needle']) {
      expect(isCueId(id)).toBe(true);
      expect(getCue(id as CueId).bus).toBe('sfx');
      expect(getCue(id as CueId).cooldownMs).toBeLessThan(100);
    }
  });

  it('gives scatter a low-mid blast and needle a crisp high snap', () => {
    const pistol = synthFor('weapon.fire.ember_pistol');
    const scatter = synthFor('weapon.fire.scatter');
    const needle = synthFor('weapon.fire.needle');
    const signature = (context: FakeSynthContext): string =>
      JSON.stringify({
        tones: context.oscillators.map((oscillator) => [
          oscillator.type,
          oscillator.frequency.value,
        ]),
        noise: context.filters.map((filter) => [filter.type, filter.frequency.value]),
      });

    expect(new Set([signature(pistol), signature(scatter), signature(needle)]).size).toBe(3);
    expect(scatter.filters.map((filter) => filter.type)).toContain('lowpass');
    expect(scatter.oscillators[0]?.frequency.value).toBe(70);
    expect(needle.filters.map((filter) => filter.type)).toContain('highpass');
    expect(needle.oscillators[0]?.frequency.value).toBe(1600);
    expect(needle.filters[0]?.frequency.value).toBeGreaterThan(
      pistol.filters[0]?.frequency.value ?? 0,
    );
  });

  it('plays the weapon-specific cue locally and marks remote shots as attenuated', () => {
    let nowMs = 0;
    const engine = createAudioEngine({ createContext: () => undefined, now: () => nowMs });

    expect(engine.playWeaponFire('scatter')?.cueId).toBe('weapon.fire.scatter');
    nowMs += 100;
    expect(engine.playWeaponFire('needle', { remote: true })?.cueId).toBe('weapon.fire.needle');

    expect(engine.getAudioState().recentCues).toEqual([
      { cueId: 'weapon.fire.scatter', atMs: 0, remote: false },
      { cueId: 'weapon.fire.needle', atMs: 100, remote: true },
    ]);
    engine.dispose();
  });

  it('wires local and remote shot events to the weapon fire facade', async () => {
    const source = await readFile(
      join(process.cwd(), 'client', 'src', 'game', 'combat-controller.ts'),
      'utf8',
    );
    expect(source).toContain('playWeaponFire(self.stats.weaponId)');
    expect(source).toContain("playWeaponFire(weapon?.id ?? 'ember_pistol', { remote: true })");
  });
});
