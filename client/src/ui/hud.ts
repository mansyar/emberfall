/**
 * The DOM HUD over the canvas: roster, fire, own HP and dash, overlays, room
 * code, controls hint, ping, and non-blocking status. The roster DOM is rebuilt
 * only when its visible state changes.
 */
import { PISTOL, REVIVE, STOKE, weaponById } from '@emberfall/content';
import {
  MAX_PLAYERS,
  type ArenaId,
  type DifficultyPreset,
  type SnapshotBoss,
} from '@emberfall/shared';

import { bossHudModel } from '../game/boss';
import { playerColor } from '../game/player-color';
import {
  formatBindingKeys,
  formatControlsHint,
  healBindings,
  type KeyBindings,
} from '../settings/settings';
import { ARENA_LABELS } from './lobby';
import { formatClock, tagModifier, tagName } from './tags';

export interface HudRosterEntry {
  readonly id: string;
  readonly name: string;
  readonly hp: number;
  readonly downed: boolean;
  /** Card tag, visible to everyone; 0 means no cards yet. */
  readonly tag: number;
  readonly embers: number;
  /** Roster-seat color; falls back to the stable id hash when omitted. */
  readonly color?: string;
  /** Away seats are held server-side but out of play; shown with a text badge. */
  readonly away?: boolean;
  /** Room host (authoritative snapshot `isHost`); shown with a text badge. */
  readonly isHost?: boolean;
}

/**
 * Appends the server's away list to the active snapshot roster as text-marked
 * entries. The server owns the list, so a forfeited seat disappears the tick
 * it is dropped from it — unlike absence inference, which can never prune
 * (FR-7, NFR-4).
 */
export function mergeAwayRoster(
  active: readonly HudRosterEntry[],
  away: readonly HudRosterEntry[],
): HudRosterEntry[] {
  const present = new Set(active.map((entry) => entry.id));
  const merged = [...active];
  for (const entry of away) {
    if (!present.has(entry.id)) {
      merged.push({ ...entry, away: true });
    }
  }
  return merged;
}

/**
 * Pure host-change detection across snapshots (FR-6). Tracks the last known
 * host id, not the instantaneous snapshot host: a host absent from `players[]`
 * while away yields no toast and does not clear the tracker, so the same host
 * returning to play stays silent. The first host seen is recorded silently so
 * late joiners and room creators get no spurious toast. An away seat-holder
 * can be the current host (flagged on `away`), so the away list is consulted
 * when no active player is flagged; a promotion to an away holder toasts.
 * A hostless snapshot (no flagged entry anywhere) never toasts and never
 * clears the tracker.
 */
export function detectHostChange(
  lastKnownHostId: string | null,
  players: readonly { readonly id: string; readonly name: string; readonly isHost?: boolean }[],
  away: readonly { readonly id: string; readonly name: string; readonly isHost?: boolean }[] = [],
): { hostId: string | null; toast: string | null } {
  const current =
    players.find((player) => player.isHost === true) ?? away.find((entry) => entry.isHost === true);
  if (current === undefined) {
    return { hostId: lastKnownHostId, toast: null };
  }
  if (lastKnownHostId === null || current.id === lastKnownHostId) {
    return { hostId: current.id, toast: null };
  }
  return { hostId: current.id, toast: `${current.name} is now the host` };
}

/** Dedupe signature for `updateRoster`; includes the host flag so the badge updates. */
export function buildRosterSignature(entries: readonly HudRosterEntry[]): string {
  return entries
    .map(
      (entry) =>
        `${entry.id}:${entry.name}:${entry.hp}:${entry.downed}:${entry.tag}:${entry.embers}:${entry.color ?? ''}:${entry.away === true ? 'a' : ''}:${entry.isHost === true ? 'h' : ''}`,
    )
    .join('|');
}

export interface HudElements {
  readonly rosterList: HTMLElement;
  readonly rosterCount: HTMLElement;
  readonly roomCode: HTMLElement;
  /** Locked preset line under the room code; absent in older fixtures. */
  readonly preset?: HTMLElement;
  readonly ping: HTMLElement;
  readonly status: HTMLElement;
  readonly fireFill: HTMLElement;
  readonly fireLabel: HTMLElement;
  readonly flareFill: HTMLElement;
  readonly flareValue: HTMLElement;
  readonly stokePrompt: HTMLElement;
  readonly stokePromptText: HTMLElement;
  readonly nightLabel: HTMLElement;
  readonly nightTimer: HTMLElement;
  readonly bossPanel: HTMLElement;
  readonly bossName: HTMLElement;
  readonly bossHpFill: HTMLElement;
  readonly bossHpLabel: HTMLElement;
  readonly bossMeta: HTMLElement;
  readonly bossEnrage: HTMLElement;
  readonly enemyCount: HTMLElement;
  readonly hpFill: HTMLElement;
  readonly hpLabel: HTMLElement;
  readonly shieldFill: HTMLElement;
  readonly dashLabel: HTMLElement;
  readonly weaponLabel: HTMLElement;
  readonly ammoLabel: HTMLElement;
  readonly cooldownMeter: HTMLElement;
  readonly cooldownFill: HTMLElement;
  readonly embersLabel: HTMLElement;
  readonly killsLabel: HTMLElement;
  readonly downed: HTMLElement;
  readonly downedTitle: HTMLElement;
  readonly downedText: HTMLElement;
  readonly downedTimer: HTMLElement;
  readonly downedFill: HTMLElement;
  readonly prompt: HTMLElement;
  readonly promptText: HTMLElement;
  readonly promptFill: HTMLElement;
  readonly toast: HTMLElement;
  readonly ended: HTMLElement;
  readonly endedTitle: HTMLElement;
  readonly endedSummary: HTMLElement;
  readonly endedRestart: HTMLButtonElement;
  /** Defeat seed line and copy button; absent in older fixtures (no-op then). */
  readonly endedSeed?: HTMLElement;
  readonly endedCopy?: HTMLButtonElement;
  /** Controls hint line; absent in older fixtures (the static text then stays). */
  readonly controlsHint?: HTMLElement;
}

export interface DownedState {
  readonly downed: boolean;
  readonly bleedoutMs: number;
  readonly spectating: boolean;
}

export interface RevivePromptState {
  readonly name: string | null;
  readonly channeling: boolean;
  readonly ratio: number;
}

export interface DownedView {
  readonly title: string;
  readonly text: string;
  readonly timer: string;
}

export interface RevivePromptView {
  readonly text: string;
  readonly visible: boolean;
}

export interface RunSummary {
  readonly night: number;
  readonly kills: number;
  readonly revives: number;
  /** Locked difficulty preset; shown in the end-of-run summary when known. */
  readonly preset?: DifficultyPreset;
  /** Locked arena; shown in the end-of-run summary when known. */
  readonly arena?: ArenaId;
  /** The local player's carried ember count, when the snapshot carries it. */
  readonly embers?: number;
  /** Personal-best callout lines (FR-8), when the finished run set a record. */
  readonly callouts?: readonly string[];
  /** Shareable seed (the room code); the defeat panel offers copy when present. */
  readonly seed?: string;
}

/** Player-facing preset name (GDD §14.3), capitalized for HUD/summary lines. */
export function formatPresetName(preset: DifficultyPreset): string {
  switch (preset) {
    case 'ember':
      return 'Ember';
    case 'blaze':
      return 'Blaze';
    case 'inferno':
      return 'Inferno';
    default: {
      const unhandled: never = preset;
      throw new Error(`Unhandled difficulty preset: ${String(unhandled)}`);
    }
  }
}

function barWidth(hp: number, maxHp: number): string {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) {
    return '0%';
  }
  const ratio = Math.max(0, Math.min(1, hp / maxHp));
  return `${ratio * 100}%`;
}

/** HP and overshield are two numbers, not a color-only ring (FR-11). */
export function formatHpLabel(hp: number, shield: number): string {
  const health = Math.max(0, Math.round(Number.isFinite(hp) ? hp : 0));
  const overshield = Math.max(0, Math.round(Number.isFinite(shield) ? shield : 0));
  return overshield > 0 ? `HP ${health} +${overshield}` : `HP ${health}`;
}

/** Width of the overshield overlay, capped to the same max HP scale. */
export function shieldWidth(shield: number, maxHp: number): string {
  return barWidth(Math.max(0, Number.isFinite(shield) ? shield : 0), maxHp);
}

export interface WeaponStatusView {
  readonly text: string;
  /** Fill increases as the pulse weapon cools down. */
  readonly fill: string;
  readonly cooldown: boolean;
}

/**
 * Pulse weapons show a cooldown readout and bar instead of an ammo count; the
 * weapon name stays in its own label, so the ammo line stays terse (FR-12).
 */
export function formatWeaponStatus(status: {
  readonly rounds: number;
  readonly magazineSize: number;
  readonly reloading: boolean;
  readonly progress: number;
  readonly cooldownWeapon?: boolean;
  readonly cooldownRemainingMs?: number;
  readonly cooldownProgress?: number;
}): WeaponStatusView {
  if (status.cooldownWeapon === true) {
    const remainingMs = Math.max(
      0,
      Number.isFinite(status.cooldownRemainingMs) ? (status.cooldownRemainingMs ?? 0) : 0,
    );
    const rawProgress = status.cooldownProgress ?? status.progress;
    const progress = Number.isFinite(rawProgress) ? Math.max(0, Math.min(1, rawProgress)) : 0;
    return {
      text: remainingMs <= 0 ? 'Ready' : `Cooling ${(remainingMs / 1000).toFixed(1)}s`,
      fill: barWidth(1 - progress, 1),
      cooldown: true,
    };
  }
  const percent = Math.round(Math.max(0, Math.min(1, status.progress)) * 100);
  return {
    text: status.reloading
      ? `Reloading ${percent}%`
      : `Ammo ${status.rounds}/${status.magazineSize}`,
    fill: '0%',
    cooldown: false,
  };
}

/** Canonical content name for the active weapon; unknown ids keep the starter. */
export function formatWeaponName(weaponId: string): string {
  return weaponById(weaponId)?.name ?? PISTOL.name;
}

/** `Bleedout 12.4s`; the timer is text, never ring-only. */
export function formatBleedout(ms: number): string {
  const remainingMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  return `Bleedout ${(remainingMs / 1000).toFixed(1)}s`;
}

export function formatDownedState(state: DownedState, interactKeyLabel = 'E'): DownedView | null {
  if (!state.downed) {
    return null;
  }
  if (state.spectating) {
    return {
      title: 'Spectating',
      text: 'Dawn is the only way back. Your team fights on.',
      timer: 'Waiting for dawn',
    };
  }
  return {
    title: 'You are down',
    text: `An ally can revive you — hold ${interactKeyLabel} beside you.`,
    timer: formatBleedout(state.bleedoutMs),
  };
}

export function formatRevivePrompt(
  state: RevivePromptState,
  interactKeyLabel = 'E',
): RevivePromptView {
  if (state.name === null) {
    return { text: '', visible: false };
  }
  if (state.channeling) {
    return { text: `Reviving ${state.name}`, visible: true };
  }
  if (state.ratio > 0) {
    return { text: `Revive interrupted — hold ${interactKeyLabel}`, visible: true };
  }
  return { text: `Hold ${interactKeyLabel} to revive ${state.name}`, visible: true };
}

export function formatSummary(summary: RunSummary): string {
  const preset = summary.preset === undefined ? '' : ` · ${formatPresetName(summary.preset)}`;
  const arena =
    summary.arena === undefined ? '' : ` · ${ARENA_LABELS[summary.arena] ?? summary.arena}`;
  const embers = summary.embers === undefined ? '' : ` · Embers ${summary.embers}`;
  const callouts = (summary.callouts ?? []).map((line) => `\n${line}`).join('');
  return `Nights ${summary.night} · Kills ${summary.kills} · Revives ${summary.revives}${preset}${arena}${embers}${callouts}`;
}

export interface FlareResult {
  readonly charge: number;
  readonly cleared: number;
  readonly emberHeal: number;
}

/** The three player-facing dawn messages, verbatim (no font-icon substitutions). */
export function formatFlareToast(result: FlareResult): string {
  if (result.charge === 0) {
    return 'Dawn flare: no charge — no embers earned.';
  }
  if (result.cleared > 0) {
    return `Dawn flare: cleared ${result.cleared} — fire +${result.emberHeal}.`;
  }
  return 'Dawn flare: nothing left to burn.';
}

export const DEFAULT_STOKE_PROMPT = 'Hold E to stoke the fire';

/**
 * Idle holds show the action; charging holds show the integer gauge. The key
 * label follows the interact binding (FR-9) and defaults to the pre-remap `E`.
 */
export function formatStokePrompt(
  state: {
    readonly charging: boolean;
    readonly charge: number;
  },
  interactKeyLabel = 'E',
): string {
  return state.charging
    ? `Stoking — ${state.charge}%`
    : `Hold ${interactKeyLabel} to stoke the fire`;
}

export class Hud {
  private readonly elements: HudElements;

  private rosterSignature = '';
  /** Current interact key label for the downed/revive prompts (FR-9); `E` until hinted. */
  private interactKeyLabel = 'E';
  private bossPresent = false;
  private ended = false;
  private endedFocusReturn: Element | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(elements: HudElements) {
    this.elements = elements;
    elements.endedCopy?.addEventListener('click', this.handleEndedCopy);
  }

  /** Defeat seed copy, mirroring the victory overlay's clipboard pattern. */
  private readonly handleEndedCopy = (): void => {
    const copy = this.elements.endedCopy;
    if (copy === undefined) {
      return;
    }
    const seed = this.elements.endedSeed?.textContent ?? '';
    if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
      this.selectEndedSeed();
      copy.textContent = 'Press Ctrl+C';
      return;
    }
    navigator.clipboard.writeText(seed).then(
      () => {
        copy.textContent = 'Copied';
      },
      (error: unknown) => {
        console.warn('Clipboard write failed; selecting the seed instead', error);
        this.selectEndedSeed();
        copy.textContent = 'Press Ctrl+C';
      },
    );
  };

  /** The fallback: a real text selection the player can copy by hand. */
  private selectEndedSeed(): void {
    const seedElement = this.elements.endedSeed;
    if (
      seedElement === undefined ||
      typeof document === 'undefined' ||
      typeof window === 'undefined'
    ) {
      return;
    }
    const range = document.createRange?.();
    const selection = window.getSelection?.();
    if (range === undefined || selection === null || selection === undefined) {
      return;
    }
    range.selectNodeContents(seedElement);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  /** Returns focus to wherever it was before the defeat card took it. */
  private restoreEndedFocus(): void {
    const previous = this.endedFocusReturn;
    this.endedFocusReturn = null;
    if (previous instanceof HTMLElement && previous.isConnected) {
      previous.focus();
    }
  }

  /**
   * Renders the roster exactly as given: callers merge the server's away list
   * in with a text badge instead of colour alone (FR-7, NFR-4).
   */
  updateRoster(roster: readonly HudRosterEntry[]): void {
    const entries = roster;
    const signature = buildRosterSignature(entries);
    if (signature === this.rosterSignature) {
      return;
    }
    this.rosterSignature = signature;

    const items: HTMLLIElement[] = [];
    for (const entry of entries) {
      const item = document.createElement('li');
      item.className = entry.away
        ? 'hud-roster-item hud-roster-item--away'
        : entry.downed
          ? 'hud-roster-item hud-roster-item--downed'
          : 'hud-roster-item';

      const dot = document.createElement('span');
      dot.className = 'hud-roster-dot';
      dot.style.setProperty('--player-color', entry.color ?? playerColor(entry.id));

      const name = document.createElement('span');
      name.className = 'hud-roster-name';
      name.textContent = entry.name;

      item.append(dot, name);

      if (entry.away === true) {
        // Brackets give the badge a shape; the word carries the meaning even
        // when colour or pixel glyphs are unavailable.
        const away = document.createElement('span');
        away.className = 'hud-roster-hp';
        away.textContent = '[Away]';
        away.title = 'This player is away and may rejoin';
        item.append(away);
        if (entry.isHost === true) {
          const host = document.createElement('span');
          host.className = 'hud-roster-host';
          host.textContent = '[Host]';
          host.title = 'Room host';
          item.append(host);
        }
        items.push(item);
        continue;
      }

      if (entry.isHost === true) {
        const host = document.createElement('span');
        host.className = 'hud-roster-host';
        host.textContent = '[Host]';
        host.title = 'Room host';
        item.append(host);
      }

      const hp = document.createElement('span');
      hp.className = 'hud-roster-hp';
      hp.textContent = `HP ${Math.round(entry.hp)}`;
      item.append(hp);

      if (entry.tag > 0) {
        const tag = document.createElement('span');
        tag.className = `hud-roster-tag ${tagModifier(entry.tag)}`;
        tag.textContent = tagName(entry.tag);
        tag.title = `Picked a ${tagName(entry.tag)} card`;
        item.append(tag);
      }

      if (entry.embers > 0) {
        const embers = document.createElement('span');
        embers.className = 'hud-roster-embers';
        embers.textContent = `${entry.embers} embers`;
        embers.title = `Carrying ${entry.embers} embers`;
        item.append(embers);
      }

      items.push(item);
    }

    this.elements.rosterList.replaceChildren(...items);
    this.elements.rosterCount.textContent = `${entries.length}/${MAX_PLAYERS}`;
  }

  setFire(hp: number, maxHp: number): void {
    this.elements.fireFill.style.setProperty('--meter-fill', barWidth(hp, maxHp));
    this.elements.fireLabel.textContent = `Fire ${Math.max(0, Math.round(hp))}/${Math.round(maxHp)}`;
  }

  /** Integer 0..`STOKE.maxCharge`, shown as both a bar fill and a number. */
  setStokeGauge(charge: number): void {
    const value = Number.isFinite(charge)
      ? Math.max(0, Math.min(STOKE.maxCharge, Math.floor(charge)))
      : 0;
    this.elements.flareFill.style.setProperty('--meter-fill', `${value}%`);
    this.elements.flareValue.textContent = `${value}%`;
  }

  setStokePrompt(visible: boolean, text: string = DEFAULT_STOKE_PROMPT): void {
    this.elements.stokePromptText.textContent = text;
    this.elements.stokePrompt.hidden = !visible || this.ended;
  }

  setNight(night: number, remainingMs: number): void {
    this.elements.nightLabel.textContent = `Night ${night}`;
    this.elements.nightTimer.hidden = this.bossPresent;
    if (!this.bossPresent) {
      this.elements.nightTimer.textContent = formatClock(remainingMs);
    }
  }

  /** Replaces the night countdown block with the boss read-out (FR-14). */
  setBoss(boss: SnapshotBoss | null): void {
    const model = bossHudModel(boss);
    this.bossPresent = model !== null;
    this.elements.bossPanel.hidden = model === null;
    this.elements.nightTimer.hidden = this.bossPresent;
    if (model === null) {
      return;
    }

    this.elements.bossName.textContent = model.name;
    this.elements.bossHpFill.style.setProperty('--meter-fill', model.hpFill);
    this.elements.bossHpLabel.textContent = model.hpLabel;
    this.elements.bossMeta.textContent = model.meta;
    this.elements.bossEnrage.textContent = model.enrageLabel;
    this.elements.bossEnrage.classList.toggle('hud-boss-enrage--active', model.enraged);
  }

  setEmbers(carried: number, cap: number): void {
    this.elements.embersLabel.textContent = `Embers ${carried}/${cap}`;
  }

  setSelfHp(hp: number, maxHp: number, downed: boolean, shield = 0): void {
    this.elements.hpFill.style.setProperty('--meter-fill', barWidth(hp, maxHp));
    this.elements.shieldFill.style.setProperty('--meter-fill', shieldWidth(shield, maxHp));
    this.elements.shieldFill.hidden = shield <= 0;
    this.elements.hpLabel.textContent = formatHpLabel(hp, shield);
    this.setDowned(downed);
  }

  setEnemyCount(count: number): void {
    this.elements.enemyCount.textContent = `Enemies ${count}`;
  }

  setKills(kills: number): void {
    this.elements.killsLabel.textContent = `Kills ${kills}`;
  }

  setDash(remainingMs: number): void {
    this.elements.dashLabel.textContent =
      remainingMs <= 0 ? 'Dash ready' : `Dash ${(remainingMs / 1000).toFixed(1)}s`;
  }

  /** Title-case weapon name beside the ammo readout; safe to call every frame. */
  setWeapon(weaponId: string): void {
    const name = formatWeaponName(weaponId);
    if (this.elements.weaponLabel.textContent !== name) {
      this.elements.weaponLabel.textContent = name;
    }
  }

  /** `Ammo 7/12`, `Reloading 64%`, or the Dawn Bell cooldown readout. */
  setAmmo(status: Parameters<typeof formatWeaponStatus>[0]): void {
    const view = formatWeaponStatus(status);
    this.elements.ammoLabel.textContent = view.text;
    this.elements.cooldownMeter.hidden = !view.cooldown;
    if (view.cooldown) {
      this.elements.cooldownFill.style.setProperty('--meter-fill', view.fill);
    }
  }

  setDowned(downed: boolean): void {
    this.elements.downed.hidden = !downed || this.ended;
  }

  /** Refines the downed panel: wisp timer or the spectate-until-dawn copy. */
  setDownedState(state: DownedState): void {
    const view = formatDownedState(state, this.interactKeyLabel);
    if (view === null) {
      this.elements.downed.hidden = true;
      return;
    }
    this.elements.downedTitle.textContent = view.title;
    this.elements.downedText.textContent = view.text;
    this.elements.downedTimer.textContent = view.timer;
    const bleedoutMs = state.spectating ? 0 : state.bleedoutMs;
    const fill = barWidth(bleedoutMs, REVIVE.bleedoutMs);
    this.elements.downedFill.style.setProperty('--meter-fill', fill);
    this.elements.downed.hidden = this.ended;
  }

  /** The hold-interact prompt for the nearest downed ally, with its channel bar. */
  setRevivePrompt(state: RevivePromptState): void {
    const view = formatRevivePrompt(state, this.interactKeyLabel);
    this.elements.promptText.textContent = view.text;
    this.elements.promptFill.style.setProperty('--meter-fill', barWidth(state.ratio, 1));
    this.elements.prompt.hidden = !view.visible || this.ended;
  }

  /** Non-blocking one-line notice; a new toast replaces the pending timer. */
  setToast(message: string, ttlMs = 2500): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    const text = message.trim();
    if (text.length === 0) {
      this.elements.toast.textContent = '';
      this.elements.toast.hidden = true;
      return;
    }
    this.elements.toast.textContent = text;
    this.elements.toast.hidden = false;
    const clear = (): void => {
      this.toastTimer = null;
      this.elements.toast.textContent = '';
      this.elements.toast.hidden = true;
    };
    this.toastTimer = setTimeout(clear, Math.max(0, ttlMs));
  }

  setEnded(ended: boolean, fireHp: number, summary?: RunSummary): void {
    const wasEnded = this.ended;
    this.ended = ended;
    this.elements.ended.hidden = !ended;
    if (summary !== undefined) {
      this.elements.endedSummary.textContent = formatSummary(summary);
    }
    if (
      summary !== undefined &&
      this.elements.endedSeed !== undefined &&
      this.elements.endedCopy !== undefined
    ) {
      // The app re-renders the ending on every snapshot; only reset the copy
      // affordance for a new ending or a changed seed, or the "Copied"
      // feedback would be wiped within a tick (mirrors the victory dedupe).
      const seed = summary.seed ?? '';
      if (!wasEnded || this.elements.endedSeed.textContent !== seed) {
        this.elements.endedSeed.textContent = seed;
        this.elements.endedCopy.textContent = 'Copy seed';
      }
    }
    this.elements.endedSummary.hidden = !ended;
    if (!ended) {
      if (wasEnded) {
        this.restoreEndedFocus();
      }
      return;
    }
    this.elements.downed.hidden = true;
    this.elements.prompt.hidden = true;
    this.elements.stokePrompt.hidden = true;
    this.elements.endedTitle.textContent = fireHp <= 0 ? 'The fire is out' : 'The night is lost';
    if (!wasEnded) {
      this.endedFocusReturn = document.activeElement;
      this.elements.endedRestart.focus();
    }
  }

  setRoomCode(roomCode: string): void {
    this.elements.roomCode.textContent = roomCode;
  }

  /** The locked preset for this run; an absent value keeps the last shown name. */
  setPreset(preset: DifficultyPreset | undefined): void {
    if (preset === undefined || this.elements.preset === undefined) {
      return;
    }
    this.elements.preset.textContent = formatPresetName(preset);
  }

  /**
   * Controls hint rendered from the current bindings; updates on rebind
   * (FR-9). Also refreshes the interact label the downed/revive prompts use,
   * so they follow a rebind live like the hint does.
   */
  setControlsHint(bindings: KeyBindings): void {
    this.interactKeyLabel =
      formatBindingKeys(healBindings(bindings).interact) || 'your interact key';
    if (this.elements.controlsHint === undefined) {
      return;
    }
    this.elements.controlsHint.textContent = formatControlsHint(bindings);
  }

  setPing(rttMs: number | null): void {
    this.elements.ping.textContent = rttMs === null ? 'Ping —' : `Ping ${rttMs} ms`;
  }

  setStatus(message: string): void {
    this.elements.status.textContent = message;
  }
}
