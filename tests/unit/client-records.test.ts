import { describe, expect, it, vi } from 'vitest';

import type { RecordsResponseMessage } from '@emberfall/shared';

import {
  RecordsPanel,
  type RecordsButtonElement,
  type RecordsElements,
  type RecordsPanelElement,
  type RecordsTextElement,
} from '../../client/src/ui/records';

class FakeText implements RecordsTextElement {
  textContent: string | null = null;
}

class FakeRegion implements RecordsPanelElement {
  hidden: boolean;
  textContent: string | null = null;

  constructor(hidden = true) {
    this.hidden = hidden;
  }
}

class FakeButton implements RecordsButtonElement {
  hidden = false;
  textContent: string | null = null;
  private readonly attributes = new Map<string, string>();
  private readonly listeners: Array<() => void> = [];

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(_type: 'click', listener: () => void): void {
    this.listeners.push(listener);
  }

  click(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

interface Fixture {
  readonly panel: RecordsPanel;
  readonly elements: RecordsElements & {
    readonly toggleButton: FakeButton;
    readonly clearButton: FakeButton;
    readonly confirmButton: FakeButton;
    readonly cancelButton: FakeButton;
  };
  readonly onOpen: ReturnType<typeof vi.fn>;
  readonly onClear: ReturnType<typeof vi.fn>;
}

function createFixture(): Fixture {
  const elements = {
    toggleButton: new FakeButton(),
    panel: new FakeRegion(true),
    bestNight: new FakeText(),
    mostRevives: new FakeText(),
    fastestVictory: new FakeText(),
    totalRuns: new FakeText(),
    runs: new FakeText(),
    empty: new FakeRegion(true),
    clearButton: new FakeButton(),
    confirmRegion: new FakeRegion(true),
    confirmButton: new FakeButton(),
    cancelButton: new FakeButton(),
  };
  const onOpen = vi.fn();
  const onClear = vi.fn();
  const panel = new RecordsPanel(elements, { onOpen, onClear });
  return { panel, elements, onOpen, onClear };
}

const RESPONSE: RecordsResponseMessage = {
  type: 'recordsResponse',
  runs: [
    {
      runId: 'run-2',
      endedAt: '2026-06-10T12:00:00.000Z',
      outcome: 'victory',
      difficulty: 'blaze',
      arena: 'chapel',
      nightsReached: 10,
      durationS: 900,
      seed: 'seed-2',
      kills: 40,
      revives: 3,
      damage: 1200,
      downs: 1,
    },
    {
      runId: 'run-1',
      endedAt: '2026-06-09T12:00:00.000Z',
      outcome: 'defeat',
      difficulty: 'ember',
      arena: 'pond',
      nightsReached: 4,
      durationS: 300,
      seed: 'seed-1',
      kills: 9,
      revives: 0,
      damage: 250,
      downs: 2,
    },
  ],
  bests: { bestNight: 10, mostRevives: 5, fastestVictoryS: 300, totalRuns: 25 },
};

describe('RecordsPanel', () => {
  it('starts closed and opens on toggle, firing the fetch callback once per open', () => {
    const { panel, elements, onOpen } = createFixture();

    expect(elements.panel.hidden).toBe(true);
    expect(elements.toggleButton.getAttribute('aria-expanded')).toBe('false');
    expect(panel.isOpen()).toBe(false);

    elements.toggleButton.click();
    expect(elements.panel.hidden).toBe(false);
    expect(elements.toggleButton.getAttribute('aria-expanded')).toBe('true');
    expect(panel.isOpen()).toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(1);

    elements.toggleButton.click();
    expect(elements.panel.hidden).toBe(true);
    expect(elements.toggleButton.getAttribute('aria-expanded')).toBe('false');
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('renders bests first, then the runs newest-first with labels', () => {
    const { panel, elements } = createFixture();

    panel.showResponse(RESPONSE);

    expect(elements.bestNight.textContent).toBe('10');
    expect(elements.mostRevives.textContent).toBe('5');
    expect(elements.fastestVictory.textContent).toBe('5:00');
    expect(elements.totalRuns.textContent).toBe('25');
    expect(elements.empty.hidden).toBe(true);

    const lines = (elements.runs.textContent ?? '').split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Victory');
    expect(lines[0]).toContain('Blaze');
    expect(lines[0]).toContain('Ruined Chapel');
    expect(lines[0]).toContain('Night 10');
    expect(lines[0]).toContain('Jun 10, 2026');
    expect(lines[1]).toContain('Defeat');
    expect(lines[1]).toContain('Ember');
    expect(lines[1]).toContain('The Frozen Pond');
    expect(lines[1]).toContain('Night 4');
    expect(lines[1]).toContain('Jun 9, 2026');
  });

  it('shows the empty state and renders a null fastest victory as an em dash', () => {
    const { panel, elements } = createFixture();

    panel.showResponse({
      type: 'recordsResponse',
      runs: [],
      bests: { bestNight: 0, mostRevives: 0, fastestVictoryS: null, totalRuns: 0 },
    });

    expect(elements.empty.hidden).toBe(false);
    expect(elements.runs.textContent).toBe('');
    expect(elements.fastestVictory.textContent).toBe('—');
    expect(elements.bestNight.textContent).toBe('0');
  });

  it('falls back to the raw wire ids for unknown difficulty and arena values', () => {
    const { panel, elements } = createFixture();

    panel.showResponse({
      type: 'recordsResponse',
      runs: [
        {
          runId: 'run-x',
          endedAt: '2026-01-01T12:00:00.000Z',
          outcome: 'defeat',
          difficulty: 'weird',
          arena: 'void',
          nightsReached: 1,
          durationS: 60,
          seed: 'seed-x',
          kills: 0,
          revives: 0,
          damage: 0,
          downs: 0,
        },
      ],
      bests: { bestNight: 1, mostRevives: 0, fastestVictoryS: null, totalRuns: 1 },
    });

    expect(elements.runs.textContent).toContain('weird');
    expect(elements.runs.textContent).toContain('void');
  });

  it('gates clearing behind an inline confirm: first click and Cancel send nothing', () => {
    const { panel, elements, onClear } = createFixture();
    panel.showResponse(RESPONSE);

    elements.clearButton.click();
    expect(elements.confirmRegion.hidden).toBe(false);
    expect(elements.clearButton.hidden).toBe(true);
    expect(onClear).not.toHaveBeenCalled();

    elements.cancelButton.click();
    expect(elements.confirmRegion.hidden).toBe(true);
    expect(elements.clearButton.hidden).toBe(false);
    expect(onClear).not.toHaveBeenCalled();
  });

  it('sends exactly one clear request on Confirm and empties the panel on ack', () => {
    const { panel, elements, onClear } = createFixture();
    panel.showResponse(RESPONSE);

    elements.clearButton.click();
    elements.confirmButton.click();
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(elements.confirmRegion.hidden).toBe(true);

    panel.showCleared();
    expect(elements.empty.hidden).toBe(false);
    expect(elements.runs.textContent).toBe('');
    expect(elements.bestNight.textContent).toBe('0');
    expect(elements.mostRevives.textContent).toBe('0');
    expect(elements.fastestVictory.textContent).toBe('—');
    expect(elements.totalRuns.textContent).toBe('0');
    expect(elements.clearButton.hidden).toBe(false);
  });

  it('resets any pending confirm state when a fresh response renders', () => {
    const { panel, elements } = createFixture();
    panel.showResponse(RESPONSE);
    elements.clearButton.click();
    expect(elements.confirmRegion.hidden).toBe(false);

    panel.showResponse(RESPONSE);
    expect(elements.confirmRegion.hidden).toBe(true);
    expect(elements.clearButton.hidden).toBe(false);
  });

  it('refresh() refetches only while the panel is open', () => {
    const { panel, elements, onOpen } = createFixture();

    panel.refresh();
    expect(onOpen).not.toHaveBeenCalled();

    elements.toggleButton.click();
    expect(onOpen).toHaveBeenCalledTimes(1);

    panel.refresh();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});
