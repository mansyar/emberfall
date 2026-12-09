/**
 * The victory overlay (FR-10, FR-13): nights survived, the local kill count,
 * and the room code as the shareable seed. Copy confirms visibly and falls back
 * to a selectable line when the clipboard is unavailable.
 */
import type { ArenaId, DifficultyPreset } from '@emberfall/shared';

import { formatSummary } from './hud';

export interface VictoryElements {
  readonly container: HTMLElement;
  readonly summary: HTMLElement;
  readonly seed: HTMLElement;
  readonly copy: HTMLButtonElement;
}

export interface VictorySummary {
  readonly night: number;
  readonly kills: number;
  readonly revives: number;
  readonly seed: string;
  /** Locked difficulty preset, shown in the victory summary when known. */
  readonly preset?: DifficultyPreset;
  /** Locked arena, shown in the victory summary when known. */
  readonly arena?: ArenaId;
  /** The local player's carried ember count, when the snapshot carries it. */
  readonly embers?: number;
  /** Personal-best callout lines (FR-8), when the finished run set a record. */
  readonly callouts?: readonly string[];
}

export class VictoryOverlay {
  private readonly elements: VictoryElements;
  private signature = '';

  constructor(elements: VictoryElements) {
    this.elements = elements;
    elements.copy.addEventListener('click', this.handleCopy);
  }

  show(summary: VictorySummary): void {
    // Snapshots arrive 20×/s; only re-render when the summary changes so the
    // `Copied` confirmation is not wiped immediately.
    const signature = `${summary.night}:${summary.kills}:${summary.revives}:${summary.seed}:${summary.preset ?? ''}:${summary.arena ?? ''}:${summary.embers ?? ''}:${(summary.callouts ?? []).join('|')}`;
    if (!this.elements.container.hidden && signature === this.signature) {
      return;
    }
    this.signature = signature;
    this.elements.container.hidden = false;
    this.elements.summary.textContent = formatSummary(summary);
    this.elements.seed.textContent = summary.seed;
    this.elements.copy.textContent = 'Copy seed';
  }

  hide(): void {
    this.elements.container.hidden = true;
    this.signature = '';
  }

  private readonly handleCopy = (): void => {
    const seed = this.elements.seed.textContent ?? '';
    if (navigator.clipboard === undefined) {
      this.selectSeed();
      this.elements.copy.textContent = 'Press Ctrl+C';
      return;
    }
    navigator.clipboard.writeText(seed).then(
      () => {
        this.elements.copy.textContent = 'Copied';
      },
      (error: unknown) => {
        console.warn('Clipboard write failed; selecting the seed instead', error);
        this.selectSeed();
        this.elements.copy.textContent = 'Press Ctrl+C';
      },
    );
  };

  /** The fallback: a real text selection the player can copy by hand. */
  private selectSeed(): void {
    const range = document.createRange();
    range.selectNodeContents(this.elements.seed);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}
