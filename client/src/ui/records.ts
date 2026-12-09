import type { RecordsResponseMessage, RecordsRun } from '@emberfall/shared';

import { ARENA_LABELS, DIFFICULTY_LABELS } from './lobby';

/** Structural element seams so unit tests can inject lightweight fakes. */
export interface RecordsTextElement {
  textContent: string | null;
}

export interface RecordsPanelElement {
  hidden: string | boolean;
  textContent: string | null;
}

export interface RecordsButtonElement {
  hidden: string | boolean;
  textContent: string | null;
  setAttribute(name: string, value: string): void;
  addEventListener(type: 'click', listener: () => void): void;
}

export interface RecordsElements {
  readonly toggleButton: RecordsButtonElement;
  readonly panel: RecordsPanelElement;
  readonly bestNight: RecordsTextElement;
  readonly mostRevives: RecordsTextElement;
  readonly fastestVictory: RecordsTextElement;
  readonly totalRuns: RecordsTextElement;
  readonly runs: RecordsTextElement;
  readonly empty: RecordsPanelElement;
  readonly clearButton: RecordsButtonElement;
  readonly confirmRegion: RecordsPanelElement;
  readonly confirmButton: RecordsButtonElement;
  readonly cancelButton: RecordsButtonElement;
}

export interface RecordsCallbacks {
  /** Fired when the panel opens and when refresh() is called while open. */
  readonly onOpen: () => void;
  /** Fired once when the inline clear confirmation is accepted. */
  readonly onClear: () => void;
}

const EMPTY_STATE_TEXT = 'No recorded runs yet — finish a night to start your history.';
const ZERO_BESTS = { bestNight: 0, mostRevives: 0, fastestVictoryS: null, totalRuns: 0 } as const;

function formatDurationS(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatRunDate(endedAtIso: string): string {
  const date = new Date(endedAtIso);
  if (Number.isNaN(date.getTime())) {
    return endedAtIso;
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function outcomeLabel(run: RecordsRun): string {
  return run.outcome === 'victory' ? 'Victory' : 'Defeat';
}

function difficultyLabel(difficulty: string): string {
  return DIFFICULTY_LABELS[difficulty] ?? difficulty;
}

function arenaLabel(arena: string): string {
  return ARENA_LABELS[arena] ?? arena;
}

/**
 * The lobby Records panel: the caller's server-scoped run history (bests
 * first, then recent runs), reachable without starting a run, plus a
 * confirm-gated "Clear my stats". DOM-agnostic over structural element
 * seams; rendering writes plain text/lines so unit tests need no DOM.
 */
export class RecordsPanel {
  private open = false;

  constructor(
    private readonly elements: RecordsElements,
    private readonly callbacks: RecordsCallbacks,
  ) {
    elements.panel.hidden = true;
    elements.toggleButton.setAttribute('aria-expanded', 'false');
    elements.confirmRegion.hidden = true;
    elements.clearButton.hidden = false;
    elements.toggleButton.addEventListener('click', () => {
      this.setOpen(!this.open);
    });
    elements.clearButton.addEventListener('click', () => {
      elements.confirmRegion.hidden = false;
      elements.clearButton.hidden = true;
    });
    elements.cancelButton.addEventListener('click', () => {
      this.resetConfirm();
    });
    elements.confirmButton.addEventListener('click', () => {
      this.resetConfirm();
      this.callbacks.onClear();
    });
  }

  isOpen(): boolean {
    return this.open;
  }

  /** Re-fetch through the open callback; a no-op while the panel is closed. */
  refresh(): void {
    if (this.open) {
      this.callbacks.onOpen();
    }
  }

  showResponse(message: RecordsResponseMessage): void {
    this.resetConfirm();
    this.renderBests(message.bests);
    this.elements.empty.textContent = EMPTY_STATE_TEXT;
    if (message.runs.length === 0) {
      this.elements.runs.textContent = '';
      this.elements.empty.hidden = false;
      return;
    }
    this.elements.empty.hidden = true;
    this.elements.runs.textContent = message.runs
      .map(
        (run) =>
          `${outcomeLabel(run)} · ${difficultyLabel(run.difficulty)} · ${arenaLabel(run.arena)} · Night ${run.nightsReached} · ${formatRunDate(run.endedAt)}`,
      )
      .join('\n');
  }

  /** Render the post-clear empty state once the server acks the clear. */
  showCleared(): void {
    this.resetConfirm();
    this.renderBests(ZERO_BESTS);
    this.elements.empty.textContent = EMPTY_STATE_TEXT;
    this.elements.runs.textContent = '';
    this.elements.empty.hidden = false;
  }

  private setOpen(open: boolean): void {
    this.open = open;
    this.elements.panel.hidden = !open;
    this.elements.toggleButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      this.callbacks.onOpen();
    }
  }

  private renderBests(bests: RecordsResponseMessage['bests']): void {
    this.elements.bestNight.textContent = String(bests.bestNight);
    this.elements.mostRevives.textContent = String(bests.mostRevives);
    this.elements.fastestVictory.textContent =
      bests.fastestVictoryS == null ? '—' : formatDurationS(bests.fastestVictoryS);
    this.elements.totalRuns.textContent = String(bests.totalRuns);
  }

  private resetConfirm(): void {
    this.elements.confirmRegion.hidden = true;
    this.elements.clearButton.hidden = false;
  }
}
