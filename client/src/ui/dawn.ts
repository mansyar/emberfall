/**
 * The dawn panel (FR-6): a private up-to-four-card offer, stack counts, the tag
 * that teammates will see, a countdown, and Ready. The server owns picks, the
 * timeout, and catch-up; this module only reflects what it sent.
 */
import { cardById } from '@emberfall/content';
import type { OfferMessage } from '@emberfall/shared';

import { formatClock, tagLabel, tagModifier } from './tags';

/** Four cards fit one 1280×720 screen with the timer and Ready row. */
export const DAWN_MAX_CARDS = 4;

/** Visible digit key for a card slot; null when there is no slot. */
export function dawnKeyLabel(index: number): string | null {
  return Number.isInteger(index) && index >= 0 && index < DAWN_MAX_CARDS ? String(index + 1) : null;
}

/** Digit shortcut maps to the card in that slot, never to an off-screen card. */
export function pickByDigit(cards: OfferMessage['cards'], key: string): string | null {
  const index = [...key].length === 1 ? Number(key) - 1 : Number.NaN;
  return index >= 0 && index < DAWN_MAX_CARDS && index < cards.length
    ? (cards[index]?.cardId ?? null)
    : null;
}

export interface DawnElements {
  readonly container: HTMLElement;
  readonly timer: HTMLElement;
  readonly catchUp: HTMLElement;
  readonly cards: HTMLElement;
  readonly ready: HTMLButtonElement;
}

export interface DawnCallbacks {
  readonly onPick: (cardId: string) => void;
  readonly onReady: () => void;
}

export class DawnOverlay {
  private readonly elements: DawnElements;
  private readonly callbacks: DawnCallbacks;
  private offer: OfferMessage | null = null;
  private picking = false;
  private readyAvailable = false;
  private readySent = false;
  /** Element focused before a real open, restored when the modal hides. */
  private previousFocus: HTMLElement | null = null;

  constructor(elements: DawnElements, callbacks: DawnCallbacks) {
    this.elements = elements;
    this.callbacks = callbacks;
    elements.ready.addEventListener('click', this.handleReady);
    elements.container.addEventListener('keydown', this.handleKeydown);
  }

  /** Dawn started but the private offer has not arrived yet. */
  showWaiting(): void {
    this.open();
    if (this.offer === null) {
      this.renderWaiting();
    }
    this.renderReady();
  }

  /** A (possibly follow-up) private offer replaces whatever was shown. */
  showOffer(offer: OfferMessage): void {
    this.offer = offer;
    this.picking = false;
    this.open();
    this.renderCards();
    this.elements.catchUp.hidden = offer.catchUp <= 0;
    this.elements.catchUp.textContent = offer.catchUp > 0 ? `+${offer.catchUp} catch-up picks` : '';
    this.renderReady();
    this.focusFirstCard();
  }

  /** The loadout arrived; Ready becomes available even before a card is picked. */
  enableReady(): void {
    this.readyAvailable = true;
    this.renderReady();
  }

  setTimer(remainingMs: number): void {
    this.elements.timer.textContent = formatClock(remainingMs);
    if (remainingMs <= 0) {
      this.hide();
    }
  }

  hide(): void {
    const hadFocus = this.elements.container.contains(document.activeElement);
    this.elements.container.hidden = true;
    this.blurInside();
    this.restoreFocus(hadFocus);
    this.offer = null;
    this.picking = false;
    this.readyAvailable = false;
    this.readySent = false;
    this.elements.ready.disabled = true;
    this.elements.ready.textContent = 'Ready';
    this.elements.catchUp.hidden = true;
    this.elements.catchUp.textContent = '';
    this.elements.cards.replaceChildren();
  }

  private renderWaiting(): void {
    const waiting = document.createElement('p');
    waiting.className = 'dawn-waiting';
    waiting.textContent = 'Waiting for your offer…';
    this.elements.cards.replaceChildren(waiting);
  }

  private renderCards(): void {
    const offer = this.offer;
    if (offer === null) {
      this.renderWaiting();
      return;
    }

    const visible = offer.cards.slice(0, DAWN_MAX_CARDS);
    this.elements.cards.dataset.columns = String(visible.length);
    const buttons: HTMLButtonElement[] = [];
    for (const [index, entry] of visible.entries()) {
      const card = cardById(entry.cardId);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dawn-card pixel-panel pixel-panel--compact';
      button.dataset.cardId = entry.cardId;
      button.disabled = this.picking;
      const key = dawnKeyLabel(index);
      if (key !== null) {
        button.setAttribute('aria-keyshortcuts', key);
      }

      const shortcut = document.createElement('span');
      shortcut.className = 'dawn-card-key';
      shortcut.setAttribute('aria-hidden', 'true');
      shortcut.textContent = key ?? '';

      const name = document.createElement('span');
      name.className = 'dawn-card-name';
      name.textContent = card?.name ?? entry.cardId;

      const description = document.createElement('span');
      description.className = 'dawn-card-description';
      description.textContent = card?.description ?? '';

      const stack = document.createElement('span');
      stack.className = 'dawn-card-stack';
      stack.textContent = `Stack ${entry.stacks}/${card?.maxStacks ?? entry.stacks}`;

      const tag = document.createElement('span');
      tag.className = `dawn-card-tag ${tagModifier(entry.tag)}`;
      if (entry.tag === 0) {
        tag.classList.add('dawn-card-tag--neutral');
      }
      tag.textContent = tagLabel(entry.tag);
      tag.title = `${tagLabel(entry.tag)} card`;

      button.append(shortcut, name, description, stack, tag);
      button.addEventListener('click', () => this.pick(entry.cardId));
      buttons.push(button);
    }

    this.elements.cards.replaceChildren(...buttons);
  }

  private pick(cardId: string): void {
    if (this.picking) {
      return;
    }
    // One pick per offer: the server answers with a loadout and, if any picks
    // remain, a follow-up offer that re-enables the cards.
    this.picking = true;
    for (const button of this.elements.cards.querySelectorAll('button')) {
      button.disabled = true;
      button.classList.toggle('dawn-card--picked', button.dataset.cardId === cardId);
    }
    this.callbacks.onPick(cardId);
  }

  private renderReady(): void {
    this.elements.ready.textContent = this.readySent ? 'Ready ✓' : 'Ready';
    this.elements.ready.disabled = this.readySent || !this.readyAvailable;
  }

  /**
   * Keyboard players should land on the first card, not the canvas behind the
   * modal. The E2E debug hook already proves keyboard input resumes once focus
   * leaves the overlay, which `hide` guarantees.
   */
  private focusFirstCard(): void {
    const first = this.elements.cards.querySelector('button');
    first?.focus({ preventScroll: true });
  }

  /** A hidden overlay must not keep focus, or WASD stays blocked by the button. */
  private blurInside(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.elements.container.contains(active)) {
      active.blur();
    }
  }

  /** Marks the first visible moment so `hide` only restores a real open. */
  private open(): void {
    if (this.elements.container.hidden) {
      const active = document.activeElement;
      this.previousFocus = active instanceof HTMLElement ? active : null;
    }
    this.elements.container.hidden = false;
  }

  private restoreFocus(hadFocus: boolean): void {
    const previous = this.previousFocus;
    this.previousFocus = null;
    if (!hadFocus || previous === null || !previous.isConnected) {
      return;
    }
    previous.focus({ preventScroll: true });
  }

  /** Tabbable controls currently inside the panel, in DOM order. */
  private focusable(): HTMLElement[] {
    const selector =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return [...this.elements.container.querySelectorAll<HTMLElement>(selector)];
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (!this.picking && !this.elements.container.hidden && this.offer !== null) {
      const cardId = pickByDigit(this.offer.cards, event.key);
      if (cardId !== null) {
        event.preventDefault();
        this.pick(cardId);
        return;
      }
    }
    if (event.key !== 'Tab') {
      return;
    }
    const focusable = this.focusable();
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (first === undefined || last === undefined) {
      event.preventDefault();
      return;
    }

    const active = document.activeElement;
    const inside = active instanceof HTMLElement && this.elements.container.contains(active);
    if (event.shiftKey) {
      if (!inside || active === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      }
      return;
    }
    if (!inside || active === last) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  private readonly handleReady = (): void => {
    if (this.readySent || !this.readyAvailable) {
      return;
    }
    this.readySent = true;
    this.renderReady();
    this.callbacks.onReady();
  };
}
