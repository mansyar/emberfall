/**
 * The DOM HUD over the canvas: roster, room code, controls hint, ping, and
 * non-blocking status. The roster DOM is rebuilt only when the roster changes.
 */
import { MAX_PLAYERS, type RosterEntry } from '@emberfall/shared';

import { playerColor } from '../game/player-color';

export interface HudElements {
  readonly rosterList: HTMLElement;
  readonly rosterCount: HTMLElement;
  readonly roomCode: HTMLElement;
  readonly ping: HTMLElement;
  readonly status: HTMLElement;
}

export class Hud {
  private readonly elements: HudElements;
  private rosterSignature = '';

  constructor(elements: HudElements) {
    this.elements = elements;
  }

  updateRoster(roster: readonly RosterEntry[]): void {
    const signature = roster.map((entry) => `${entry.id}:${entry.displayName}`).join('|');
    if (signature === this.rosterSignature) {
      return;
    }
    this.rosterSignature = signature;

    const items: HTMLLIElement[] = [];
    for (const entry of roster) {
      const item = document.createElement('li');
      item.className = 'hud-roster-item';

      const dot = document.createElement('span');
      dot.className = 'hud-roster-dot';
      dot.style.setProperty('--player-color', playerColor(entry.id));

      const name = document.createElement('span');
      name.className = 'hud-roster-name';
      name.textContent = entry.displayName;

      item.append(dot, name);
      items.push(item);
    }

    this.elements.rosterList.replaceChildren(...items);
    this.elements.rosterCount.textContent = `${roster.length}/${MAX_PLAYERS}`;
  }

  setRoomCode(roomCode: string): void {
    this.elements.roomCode.textContent = roomCode;
  }

  setPing(rttMs: number | null): void {
    this.elements.ping.textContent = rttMs === null ? 'Ping —' : `Ping ${rttMs} ms`;
  }

  setStatus(message: string): void {
    this.elements.status.textContent = message;
  }
}
