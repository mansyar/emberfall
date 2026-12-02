/**
 * The DOM HUD over the canvas: roster, fire, own HP and dash, overlays, room
 * code, controls hint, ping, and non-blocking status. The roster DOM is rebuilt
 * only when its visible state changes.
 */
import { MAX_PLAYERS } from '@emberfall/shared';

import { playerColor } from '../game/player-color';

export interface HudRosterEntry {
  readonly id: string;
  readonly name: string;
  readonly hp: number;
  readonly downed: boolean;
}

export interface HudElements {
  readonly rosterList: HTMLElement;
  readonly rosterCount: HTMLElement;
  readonly roomCode: HTMLElement;
  readonly ping: HTMLElement;
  readonly status: HTMLElement;
  readonly fireFill: HTMLElement;
  readonly fireLabel: HTMLElement;
  readonly enemyCount: HTMLElement;
  readonly hpFill: HTMLElement;
  readonly hpLabel: HTMLElement;
  readonly dashLabel: HTMLElement;
  readonly killsLabel: HTMLElement;
  readonly downed: HTMLElement;
  readonly ended: HTMLElement;
  readonly endedTitle: HTMLElement;
}

function barWidth(hp: number, maxHp: number): string {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) {
    return '0%';
  }
  const ratio = Math.max(0, Math.min(1, hp / maxHp));
  return `${ratio * 100}%`;
}

export class Hud {
  private readonly elements: HudElements;
  private rosterSignature = '';
  private ended = false;

  constructor(elements: HudElements) {
    this.elements = elements;
  }

  updateRoster(roster: readonly HudRosterEntry[]): void {
    const signature = roster
      .map((entry) => `${entry.id}:${entry.name}:${entry.hp}:${entry.downed}`)
      .join('|');
    if (signature === this.rosterSignature) {
      return;
    }
    this.rosterSignature = signature;

    const items: HTMLLIElement[] = [];
    for (const entry of roster) {
      const item = document.createElement('li');
      item.className = entry.downed ? 'hud-roster-item hud-roster-item--downed' : 'hud-roster-item';

      const dot = document.createElement('span');
      dot.className = 'hud-roster-dot';
      dot.style.setProperty('--player-color', playerColor(entry.id));

      const name = document.createElement('span');
      name.className = 'hud-roster-name';
      name.textContent = entry.name;

      const hp = document.createElement('span');
      hp.className = 'hud-roster-hp';
      hp.textContent = `HP ${entry.hp}`;

      item.append(dot, name, hp);
      items.push(item);
    }

    this.elements.rosterList.replaceChildren(...items);
    this.elements.rosterCount.textContent = `${roster.length}/${MAX_PLAYERS}`;
  }

  setFire(hp: number, maxHp: number): void {
    this.elements.fireFill.style.setProperty('--meter-fill', barWidth(hp, maxHp));
    this.elements.fireLabel.textContent = `Fire ${Math.max(0, Math.round(hp))}/${Math.round(maxHp)}`;
  }

  setSelfHp(hp: number, maxHp: number, downed: boolean): void {
    this.elements.hpFill.style.setProperty('--meter-fill', barWidth(hp, maxHp));
    this.elements.hpLabel.textContent = `HP ${hp}`;
    this.setDowned(downed);
  }

  setEnemyCount(count: number): void {
    this.elements.enemyCount.textContent = `Shades ${count}`;
  }

  setKills(kills: number): void {
    this.elements.killsLabel.textContent = `Kills ${kills}`;
  }

  setDash(remainingMs: number): void {
    this.elements.dashLabel.textContent =
      remainingMs <= 0 ? 'Dash ready' : `Dash ${(remainingMs / 1000).toFixed(1)}s`;
  }

  setDowned(downed: boolean): void {
    this.elements.downed.hidden = !downed || this.ended;
  }

  setEnded(ended: boolean, fireHp: number): void {
    this.ended = ended;
    this.elements.ended.hidden = !ended;
    if (!ended) {
      return;
    }
    this.elements.downed.hidden = true;
    this.elements.endedTitle.textContent = fireHp <= 0 ? 'The fire is out' : 'The night is lost';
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
