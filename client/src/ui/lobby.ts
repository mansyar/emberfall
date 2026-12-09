/**
 * The lobby form: name, optional room code, and the two entry actions.
 * Validation mirrors the server (`server/src/rooms.ts`) but the server remains
 * the authority; its error message is shown verbatim.
 */
import {
  DEFAULT_ARENA_ID,
  DEFAULT_DIFFICULTY_PRESET,
  isArenaId,
  isDifficultyPreset,
  type ArenaId,
  type DifficultyPreset,
} from '@emberfall/shared';

import { MAX_DISPLAY_NAME_LENGTH, ROOM_CODE_LENGTH } from '../game/constants';

/**
 * Display labels for the difficulty/arena wire ids, mirroring the lobby
 * `<option>` text in index.html. The Records panel reuses these so history
 * rows read the same words as the pickers the player chose from.
 */
export const DIFFICULTY_LABELS: Record<string, string> = {
  ember: 'Ember',
  blaze: 'Blaze',
  inferno: 'Inferno',
};

export const ARENA_LABELS: Record<string, string> = {
  campsite: 'The Campsite',
  chapel: 'Ruined Chapel',
  pond: 'The Frozen Pond',
};

export interface JoinRequest {
  readonly displayName: string;
  readonly roomCode: string;
  /**
   * The creator's difficulty pick; only a create carries it. Joining by code
   * never sends one (the room's locked preset wins server-side).
   */
  readonly preset?: DifficultyPreset;
  /**
   * The creator's arena pick; only a create carries it, mirroring `preset`.
   * Joining by code never sends one (the room's locked arena wins server-side).
   */
  readonly arenaId?: ArenaId;
}

export interface LobbyElements {
  readonly form: HTMLFormElement;
  readonly nameInput: HTMLInputElement;
  readonly codeInput: HTMLInputElement;
  readonly error: HTMLElement;
  readonly createButton: HTMLButtonElement;
  readonly joinButton: HTMLButtonElement;
  /** Creator difficulty picker; absent in older markup/tests means Blaze. */
  readonly presetSelect?: HTMLSelectElement;
  /** Creator arena picker; absent in older markup/tests means the campsite. */
  readonly arenaSelect?: HTMLSelectElement;
}

type LobbyAction = 'create' | 'join';

export class LobbyForm {
  private readonly elements: LobbyElements;
  private readonly onJoin: (request: JoinRequest) => void;

  constructor(elements: LobbyElements, onJoin: (request: JoinRequest) => void) {
    this.elements = elements;
    this.onJoin = onJoin;

    elements.form.addEventListener('submit', this.handleSubmit);
    elements.createButton.addEventListener('click', this.handleCreate);
    elements.joinButton.addEventListener('click', this.handleJoin);
    elements.codeInput.addEventListener('input', this.handleCodeInput);
  }

  showError(message: string): void {
    this.elements.error.textContent = message;
  }

  clearError(): void {
    this.elements.error.textContent = '';
  }

  /** Disables both entry actions while a socket is opening or a join is in flight. */
  setBusy(isBusy: boolean): void {
    this.elements.createButton.disabled = isBusy;
    this.elements.joinButton.disabled = isBusy;
    if (this.elements.presetSelect !== undefined) {
      this.elements.presetSelect.disabled = isBusy;
    }
    if (this.elements.arenaSelect !== undefined) {
      this.elements.arenaSelect.disabled = isBusy;
    }
    this.elements.form.setAttribute('aria-busy', String(isBusy));
  }

  private readonly handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    const hasCode = this.elements.codeInput.value.trim().length > 0;
    this.submit(hasCode ? 'join' : 'create');
  };

  private readonly handleCreate = (): void => {
    this.submit('create');
  };

  private readonly handleJoin = (): void => {
    this.submit('join');
  };

  /** Codes are case-insensitive; showing uppercase matches the server's alphabet. */
  private readonly handleCodeInput = (): void => {
    const input = this.elements.codeInput;
    const upper = input.value.toUpperCase();
    if (input.value !== upper) {
      input.value = upper;
    }
  };

  private submit(action: LobbyAction): void {
    this.clearError();

    const displayName = this.elements.nameInput.value.trim();
    if (displayName.length === 0) {
      this.showError('Enter a name to play.');
      this.elements.nameInput.focus();
      return;
    }
    if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
      this.showError(`Names are at most ${MAX_DISPLAY_NAME_LENGTH} characters.`);
      this.elements.nameInput.focus();
      return;
    }

    const roomCode = this.elements.codeInput.value.trim().toUpperCase();
    if (action === 'join' && roomCode.length !== ROOM_CODE_LENGTH) {
      this.showError(`Room codes are ${ROOM_CODE_LENGTH} characters.`);
      this.elements.codeInput.focus();
      return;
    }

    const selected = this.elements.presetSelect?.value;
    const preset = isDifficultyPreset(selected) ? selected : DEFAULT_DIFFICULTY_PRESET;
    const selectedArena = this.elements.arenaSelect?.value;
    const arenaId = isArenaId(selectedArena) ? selectedArena : DEFAULT_ARENA_ID;
    this.onJoin({
      displayName,
      roomCode: action === 'join' ? roomCode : '',
      ...(action === 'create' ? { preset, arenaId } : {}),
    });
  }
}
