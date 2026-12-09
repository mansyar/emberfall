import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatSummary, Hud, type HudElements } from '../../client/src/ui/hud';
import { computeRecordCallouts } from '../../client/src/ui/records';
import { VictoryOverlay, type VictoryElements } from '../../client/src/ui/victory';

const PRIOR = { bestNight: 10, mostRevives: 2, fastestVictoryS: 900, totalRuns: 5 } as const;

describe('computeRecordCallouts', () => {
  it('stays quiet when there are no prior bests to compare against', () => {
    expect(
      computeRecordCallouts(null, { outcome: 'victory', nightsReached: 10, durationS: 100 }),
    ).toEqual([]);
  });

  it('calls out a first victory when no victory is on record', () => {
    expect(
      computeRecordCallouts(
        { ...PRIOR, fastestVictoryS: null },
        { outcome: 'victory', nightsReached: 10, durationS: 600 },
      ),
    ).toEqual(['First victory!']);
  });

  it('calls out a new best night and a fastest victory together', () => {
    expect(
      computeRecordCallouts(
        { ...PRIOR, bestNight: 7 },
        { outcome: 'victory', nightsReached: 10, durationS: 800 },
      ),
    ).toEqual(['New best night: 10', 'Fastest victory: 13:20']);
  });

  it('calls out a faster victory on its own', () => {
    expect(
      computeRecordCallouts(PRIOR, { outcome: 'victory', nightsReached: 10, durationS: 300 }),
    ).toEqual(['Fastest victory: 5:00']);
  });

  it('lets a defeat earn the best-night line only', () => {
    expect(
      computeRecordCallouts(
        { ...PRIOR, bestNight: 3 },
        { outcome: 'defeat', nightsReached: 5, durationS: 120 },
      ),
    ).toEqual(['New best night: 5']);
  });

  it('stays quiet on a tie or a slower victory', () => {
    expect(
      computeRecordCallouts(PRIOR, { outcome: 'victory', nightsReached: 10, durationS: 900 }),
    ).toEqual([]);
    expect(
      computeRecordCallouts(PRIOR, { outcome: 'victory', nightsReached: 10, durationS: 1000 }),
    ).toEqual([]);
  });

  it('stays quiet when the finished run set no record', () => {
    expect(
      computeRecordCallouts(PRIOR, { outcome: 'defeat', nightsReached: 4, durationS: 120 }),
    ).toEqual([]);
  });
});

describe('formatSummary records fields', () => {
  it('is byte-identical to the pre-records output when the new fields are absent', () => {
    expect(formatSummary({ night: 3, kills: 12, revives: 2 })).toBe(
      'Nights 3 · Kills 12 · Revives 2',
    );
    expect(formatSummary({ night: 3, kills: 12, revives: 2, preset: 'ember' })).toBe(
      'Nights 3 · Kills 12 · Revives 2 · Ember',
    );
  });

  it('renders arena, embers, and callout lines when present', () => {
    expect(
      formatSummary({
        night: 10,
        kills: 5,
        revives: 1,
        preset: 'blaze',
        arena: 'chapel',
        embers: 7,
        callouts: ['First victory!'],
      }),
    ).toBe('Nights 10 · Kills 5 · Revives 1 · Blaze · Ruined Chapel · Embers 7\nFirst victory!');
  });
});

interface FakeHudElement {
  textContent: string;
  hidden: boolean;
  focus: ReturnType<typeof vi.fn>;
  listener: (() => void) | null;
  addEventListener: (type: string, listener: () => void) => void;
}

function fakeHudElement(): FakeHudElement {
  const element: FakeHudElement = {
    textContent: '',
    hidden: false,
    focus: vi.fn(),
    listener: null,
    addEventListener: (_type, listener) => {
      element.listener = listener;
    },
  };
  return element;
}

function makeHud(): { hud: Hud; endedSeed: FakeHudElement; endedCopy: FakeHudElement } {
  const el = (): unknown => fakeHudElement();
  const endedSeed = fakeHudElement();
  const endedCopy = fakeHudElement();
  const elements = {
    rosterList: el(),
    rosterCount: el(),
    roomCode: el(),
    ping: el(),
    status: el(),
    fireFill: el(),
    fireLabel: el(),
    flareFill: el(),
    flareValue: el(),
    stokePrompt: el(),
    stokePromptText: el(),
    nightLabel: el(),
    nightTimer: el(),
    bossPanel: el(),
    bossName: el(),
    bossHpFill: el(),
    bossHpLabel: el(),
    bossMeta: el(),
    bossEnrage: el(),
    enemyCount: el(),
    hpFill: el(),
    hpLabel: el(),
    shieldFill: el(),
    dashLabel: el(),
    weaponLabel: el(),
    ammoLabel: el(),
    cooldownMeter: el(),
    cooldownFill: el(),
    embersLabel: el(),
    killsLabel: el(),
    downed: el(),
    downedTitle: el(),
    downedText: el(),
    downedTimer: el(),
    downedFill: el(),
    prompt: el(),
    promptText: el(),
    promptFill: el(),
    toast: el(),
    ended: el(),
    endedTitle: el(),
    endedSummary: el(),
    endedRestart: el(),
    endedSeed,
    endedCopy,
  } as unknown as HudElements;
  return { hud: new Hud(elements), endedSeed, endedCopy };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Hud defeat seed copy', () => {
  it('shows the seed from the summary and copies it with Copied feedback', async () => {
    vi.stubGlobal('document', { activeElement: null });
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { hud, endedSeed, endedCopy } = makeHud();

    hud.setEnded(true, 0, { night: 4, kills: 9, revives: 1, seed: 'EMBER' });
    expect(endedSeed.textContent).toBe('EMBER');
    expect(endedCopy.textContent).toBe('Copy seed');

    endedCopy.listener?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('EMBER');
    expect(endedCopy.textContent).toBe('Copied');
  });

  it('keeps copy feedback across repeated ended snapshots with the same seed', async () => {
    vi.stubGlobal('document', { activeElement: null });
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { hud, endedSeed, endedCopy } = makeHud();
    const summary = { night: 4, kills: 9, revives: 1, seed: 'EMBER' };

    hud.setEnded(true, 0, summary);
    endedCopy.listener?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(endedCopy.textContent).toBe('Copied');

    // The app re-renders the ending per snapshot; feedback must survive.
    hud.setEnded(true, 0, summary);
    hud.setEnded(true, 0, summary);
    expect(endedCopy.textContent).toBe('Copied');
    expect(endedSeed.textContent).toBe('EMBER');

    // A different seed (new run) resets the affordance.
    hud.setEnded(true, 0, { night: 2, kills: 0, revives: 0, seed: 'FALL' });
    expect(endedSeed.textContent).toBe('FALL');
    expect(endedCopy.textContent).toBe('Copy seed');
  });

  it('falls back without throwing when the clipboard is unavailable', () => {
    vi.stubGlobal('document', { activeElement: null });
    vi.stubGlobal('navigator', {});
    const { hud, endedCopy } = makeHud();

    hud.setEnded(true, 0, { night: 4, kills: 9, revives: 1, seed: 'EMBER' });
    expect(() => endedCopy.listener?.()).not.toThrow();
    expect(endedCopy.textContent).toBe('Press Ctrl+C');
  });

  it('clears the seed line when a summary carries no seed', () => {
    vi.stubGlobal('document', { activeElement: null });
    vi.stubGlobal('HTMLElement', class {});
    const { hud, endedSeed } = makeHud();

    hud.setEnded(true, 0, { night: 4, kills: 9, revives: 1, seed: 'EMBER' });
    expect(endedSeed.textContent).toBe('EMBER');
    hud.setEnded(false, 60, { night: 1, kills: 0, revives: 0 });
    expect(endedSeed.textContent).toBe('');
  });
});

function makeVictory(): {
  overlay: VictoryOverlay;
  summary: { textContent: string };
  copy: FakeHudElement;
  container: { hidden: boolean };
} {
  const container = { hidden: true };
  const summary = { textContent: '' };
  const seed = { textContent: '' };
  const copy = fakeHudElement();
  const elements = { container, summary, seed, copy } as unknown as VictoryElements;
  return { overlay: new VictoryOverlay(elements), summary, copy, container };
}

describe('VictoryOverlay callouts', () => {
  it('renders callouts, arena, and embers from the summary', () => {
    const { overlay, summary, container } = makeVictory();
    overlay.show({
      night: 10,
      kills: 5,
      revives: 1,
      seed: 'EMBER',
      preset: 'blaze',
      arena: 'pond',
      embers: 3,
      callouts: ['First victory!'],
    });
    expect(container.hidden).toBe(false);
    expect(summary.textContent).toBe(
      'Nights 10 · Kills 5 · Revives 1 · Blaze · The Frozen Pond · Embers 3\nFirst victory!',
    );
  });

  it('re-renders when callouts arrive later, resetting the copy label', () => {
    const { overlay, summary, copy } = makeVictory();
    const base = { night: 10, kills: 5, revives: 1, seed: 'EMBER' } as const;
    overlay.show(base);
    copy.textContent = 'Copied';
    overlay.show(base);
    expect(copy.textContent).toBe('Copied');

    overlay.show({ ...base, callouts: ['Fastest victory: 5:00'] });
    expect(copy.textContent).toBe('Copy seed');
    expect(summary.textContent).toContain('Fastest victory: 5:00');
  });

  it('renders the plain summary unchanged without the new fields', () => {
    const { overlay, summary } = makeVictory();
    overlay.show({ night: 3, kills: 12, revives: 2, seed: 'EMBER' });
    expect(summary.textContent).toBe('Nights 3 · Kills 12 · Revives 2');
  });
});
