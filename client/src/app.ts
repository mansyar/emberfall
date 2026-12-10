/**
 * Client composition root (FR-5, AC-4).
 *
 * All wiring lives inside `createApp`: importing this module never touches the
 * DOM, opens a socket, or starts a timer. `main.ts` only resolves the document,
 * calls the factory, and starts/stops the returned handle. Every collaborator
 * is injectable so a node-only unit test can drive the same handlers with fakes.
 */
import { EMBER, PRESETS } from '@emberfall/content';
import {
  BASE_MAX_HP,
  DEFAULT_ARENA_ID,
  NIGHT_PHASE,
  type ArenaId,
  type DifficultyPreset,
  type ErrorMessage,
  type RecordsBests,
  type RecordsResponseMessage,
  type RosterEntry,
  type RunRestartedMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@emberfall/shared';

import { createAudioEngine } from './audio';
import { AudioSnapshotTracker, BELL_PULSE_CUE, createDynamicMixInput } from './audio/events';
import type { DynamicMixInput } from './audio/types';
import { installDebugHook, isDebugEnabled, isDevConsoleEnabled, removeDebugHook } from './debug';
import { DevConsole, isDevToolsDisabledError } from './dev/console';
import { DomDevConsoleView } from './dev/dom-view';
import type { DevResultFrame } from './dev/frames';
import { isCooldownWeapon } from './game/ammo';
import { PING_INTERVAL_MS, STATE_SEND_INTERVAL_MS } from './game/constants';
import { normalizeArenaId } from './game/arena-selection';
import { Game } from './game/game';
import { createPlayerColors } from './game/player-color';
import { GameConnection, type ConnectionHandlers } from './net/connection';
import {
  clearReconnectToken,
  readReconnectToken,
  storeReconnectToken,
  withAuthoritativeRoomCode,
} from './net/reconnect-token';
import { readCameraMode } from './render/camera';
import {
  applyUiScale,
  formatBindingKeys,
  SettingsStore,
  shakeScaleForPercent,
} from './settings/settings';
import { loadOrMintIdentityToken } from './settings/identity';
import { AudioControls, bindAudioMuteShortcut } from './ui/audio-controls';
import { formatReconnectCountdown, reconnectExpired, RECONNECT_WINDOW_MS } from './ui/reconnect';
import type { DawnCallbacks, DawnElements } from './ui/dawn';
import { DawnOverlay } from './ui/dawn';
import {
  detectHostChange,
  formatFlareToast,
  formatStokePrompt,
  Hud,
  mergeAwayRoster,
  type HudElements,
} from './ui/hud';
import { LobbyForm, type JoinRequest, type LobbyElements } from './ui/lobby';
import { computeRecordCallouts, deriveBestsExcluding, RecordsPanel } from './ui/records';
import { EscMenu, type EscMenuCallbacks, type EscMenuElements } from './ui/menu';
import { SettingsPanel } from './ui/settings';
import type { VictoryElements } from './ui/victory';
import { VictoryOverlay } from './ui/victory';

import type {
  AppDebug,
  AppHandle,
  AppHost,
  AppOptions,
  GameFactoryArgs,
  GameView,
  MenuView,
} from './app-types';

export type {
  AppDebug,
  AppHandle,
  AppHost,
  AppOptions,
  AudioView,
  ConnectionView,
  DawnView,
  ElementLookup,
  GameFactoryArgs,
  GameView,
  HudView,
  LobbyView,
  MenuView,
  VictoryView,
} from './app-types';

function browserLookup<T extends Element>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

function browserHost(): AppHost {
  return {
    get search() {
      return window.location.search;
    },
    get activeElement() {
      return document.activeElement;
    },
    reload() {
      window.location.reload();
    },
    setInterval(handler, ms) {
      return window.setInterval(handler, ms);
    },
    clearInterval(id) {
      window.clearInterval(id);
    },
  };
}

const browserDebug: AppDebug = {
  install(game, devRunner, actions, getAudioState) {
    // The default gameFactory supplies a real Game; the view is only narrowed
    // so app.ts can be driven by a fake in node tests.
    installDebugHook(game as Game, devRunner, actions, getAudioState);
  },
  remove() {
    removeDebugHook();
  },
};

/**
 * Wires the whole client. All state is local to this call, so importing the
 * module in a node test has no side effects and each test gets a fresh app.
 */
export function createApp(options: AppOptions = {}): AppHandle {
  const lookup = options.lookup ?? browserLookup;
  const host = options.host ?? browserHost();
  const debug = options.debug ?? browserDebug;
  const audioFactory = options.audioFactory ?? createAudioEngine;
  const connectionFactory =
    options.connectionFactory ?? ((handlers: ConnectionHandlers) => new GameConnection(handlers));
  const gameFactory =
    options.gameFactory ??
    ((args: GameFactoryArgs) => new Game(args.playerId, args.callbacks, args.options));
  const hudFactory = options.hudFactory ?? ((elements: HudElements) => new Hud(elements));
  const lobbyFactory =
    options.lobbyFactory ??
    ((elements: LobbyElements, onJoin: (request: JoinRequest) => void) =>
      new LobbyForm(elements, onJoin));
  const dawnFactory =
    options.dawnFactory ??
    ((elements: DawnElements, callbacks: DawnCallbacks) => new DawnOverlay(elements, callbacks));
  const victoryFactory =
    options.victoryFactory ?? ((elements: VictoryElements) => new VictoryOverlay(elements));
  const menuFactory =
    options.menuFactory ??
    ((elements: EscMenuElements, callbacks: EscMenuCallbacks) => new EscMenu(elements, callbacks));

  function requireElement<T extends Element>(selector: string): T {
    const element = lookup<T>(selector);
    if (element === null) {
      throw new Error(`client/index.html is missing ${selector}`);
    }
    return element;
  }

  const audio = audioFactory();
  audio.bindLifecycle();
  // The audio store stays authoritative for volume; the settings store mirrors
  // it so one persisted settings record carries the full player preferences.
  const settingsStore = new SettingsStore();
  settingsStore.mirrorAudioVolume(audio.getSettings());
  const unsubscribeAudioMirror = audio.subscribe(() => {
    settingsStore.mirrorAudioVolume(audio.getSettings());
  });
  // The persistent D103 identity is loaded (or minted) once here and rides on
  // every join. Loading never throws, even with blocked storage.
  const identityToken = loadOrMintIdentityToken();
  const appRoot = lookup<HTMLElement>('#app');
  applyUiScale(appRoot, settingsStore.get().uiScale);
  const snapshotTracker = new AudioSnapshotTracker();
  /** Reused on every snapshot so the 20 Hz mix update allocates no objects. */
  const dynamicMixInput: DynamicMixInput = createDynamicMixInput();

  const hud = hudFactory({
    rosterList: requireElement<HTMLElement>('#roster-list'),
    rosterCount: requireElement<HTMLElement>('#roster-count'),
    roomCode: requireElement<HTMLElement>('#room-code-display'),
    preset: lookup<HTMLElement>('#hud-preset') ?? undefined,
    ping: requireElement<HTMLElement>('#hud-ping'),
    status: requireElement<HTMLElement>('#hud-status'),
    fireFill: requireElement<HTMLElement>('#fire-fill'),
    fireLabel: requireElement<HTMLElement>('#fire-label'),
    flareFill: requireElement<HTMLElement>('#flare-fill'),
    flareValue: requireElement<HTMLElement>('#flare-value'),
    stokePrompt: requireElement<HTMLElement>('#stoke-prompt'),
    stokePromptText: requireElement<HTMLElement>('#stoke-prompt-text'),
    nightLabel: requireElement<HTMLElement>('#night-label'),
    nightTimer: requireElement<HTMLElement>('#night-timer'),
    bossPanel: requireElement<HTMLElement>('#boss-hud'),
    bossName: requireElement<HTMLElement>('#boss-name'),
    bossHpFill: requireElement<HTMLElement>('#boss-hp-fill'),
    bossHpLabel: requireElement<HTMLElement>('#boss-hp-label'),
    bossMeta: requireElement<HTMLElement>('#boss-meta'),
    bossEnrage: requireElement<HTMLElement>('#boss-enrage'),
    enemyCount: requireElement<HTMLElement>('#enemy-count'),
    hpFill: requireElement<HTMLElement>('#hp-fill'),
    hpLabel: requireElement<HTMLElement>('#hp-label'),
    shieldFill: requireElement<HTMLElement>('#shield-fill'),
    dashLabel: requireElement<HTMLElement>('#dash-label'),
    weaponLabel: requireElement<HTMLElement>('#weapon-label'),
    ammoLabel: requireElement<HTMLElement>('#ammo-label'),
    cooldownMeter: requireElement<HTMLElement>('#cooldown-meter'),
    cooldownFill: requireElement<HTMLElement>('#cooldown-fill'),
    embersLabel: requireElement<HTMLElement>('#embers-label'),
    killsLabel: requireElement<HTMLElement>('#kills-label'),
    downed: requireElement<HTMLElement>('#downed'),
    downedTitle: requireElement<HTMLElement>('#downed-title'),
    downedText: requireElement<HTMLElement>('#downed-text'),
    downedTimer: requireElement<HTMLElement>('#downed-timer'),
    downedFill: requireElement<HTMLElement>('#downed-fill'),
    prompt: requireElement<HTMLElement>('#hud-prompt'),
    promptText: requireElement<HTMLElement>('#hud-prompt-text'),
    promptFill: requireElement<HTMLElement>('#hud-prompt-fill'),
    toast: requireElement<HTMLElement>('#hud-toast'),
    ended: requireElement<HTMLElement>('#ended'),
    endedTitle: requireElement<HTMLElement>('#ended-title'),
    endedSummary: requireElement<HTMLElement>('#ended-summary'),
    endedRestart: requireElement<HTMLButtonElement>('#ended-restart'),
    endedSeed: lookup<HTMLElement>('#ended-seed') ?? undefined,
    endedCopy: lookup<HTMLButtonElement>('#ended-copy') ?? undefined,
    controlsHint: lookup<HTMLElement>('#hud-controls-hint') ?? undefined,
  });

  const lobbySection = requireElement<HTMLElement>('#lobby');
  const gameSection = requireElement<HTMLElement>('#game');
  const playfieldHost = requireElement<HTMLElement>('#playfield');
  const disconnectOverlay = requireElement<HTMLElement>('#disconnect');
  const disconnectText = requireElement<HTMLElement>('.disconnect-text');
  const reloadButton = requireElement<HTMLButtonElement>('#reload-button');

  const lobby = lobbyFactory(
    {
      form: requireElement<HTMLFormElement>('#lobby-form'),
      nameInput: requireElement<HTMLInputElement>('#display-name'),
      codeInput: requireElement<HTMLInputElement>('#room-code'),
      error: requireElement<HTMLElement>('#lobby-error'),
      createButton: requireElement<HTMLButtonElement>('#create-room'),
      presetSelect: lookup<HTMLSelectElement>('#difficulty-preset') ?? undefined,
      arenaSelect: lookup<HTMLSelectElement>('#arena-select') ?? undefined,
      joinButton: requireElement<HTMLButtonElement>('#join-room'),
    },
    requestJoin,
  );

  // The Records panel is optional-tolerant like the Esc menu: pages/tests
  // without its markup simply have no panel, and every use below no-ops.
  const recordsToggle = lookup<HTMLButtonElement>('#records-toggle');
  const recordsPanelRegion = lookup<HTMLElement>('#records-panel');
  const recordsBestNight = lookup<HTMLElement>('#records-best-night');
  const recordsMostRevives = lookup<HTMLElement>('#records-most-revives');
  const recordsFastestVictory = lookup<HTMLElement>('#records-fastest-victory');
  const recordsTotalRuns = lookup<HTMLElement>('#records-total-runs');
  const recordsRuns = lookup<HTMLElement>('#records-runs');
  const recordsEmpty = lookup<HTMLElement>('#records-empty');
  const recordsClear = lookup<HTMLButtonElement>('#records-clear');
  const recordsConfirmRegion = lookup<HTMLElement>('#records-confirm');
  const recordsConfirmYes = lookup<HTMLButtonElement>('#records-confirm-yes');
  const recordsConfirmNo = lookup<HTMLButtonElement>('#records-confirm-no');
  const recordsPanel: RecordsPanel | null =
    recordsToggle !== null &&
    recordsPanelRegion !== null &&
    recordsBestNight !== null &&
    recordsMostRevives !== null &&
    recordsFastestVictory !== null &&
    recordsTotalRuns !== null &&
    recordsRuns !== null &&
    recordsEmpty !== null &&
    recordsClear !== null &&
    recordsConfirmRegion !== null &&
    recordsConfirmYes !== null &&
    recordsConfirmNo !== null
      ? new RecordsPanel(
          {
            toggleButton: recordsToggle,
            panel: recordsPanelRegion,
            bestNight: recordsBestNight,
            mostRevives: recordsMostRevives,
            fastestVictory: recordsFastestVictory,
            totalRuns: recordsTotalRuns,
            runs: recordsRuns,
            empty: recordsEmpty,
            clearButton: recordsClear,
            confirmRegion: recordsConfirmRegion,
            confirmButton: recordsConfirmYes,
            cancelButton: recordsConfirmNo,
          },
          {
            onOpen: () => fetchRecords(),
            onClear: () => clearRecords(),
          },
        )
      : null;

  /** Ask the server for this client's recorded-run history (no-op offline). */
  function fetchRecords(): void {
    // Ensure a socket exists (lobby before first join, or after a drop);
    // connect() no-ops while one is open/opening, and the onOpen handler
    // re-fetches via the panel refresh once the socket actually opens.
    connection.connect();
    if (connection.isOpen) {
      connection.sendRecordsRequest(identityToken);
    }
  }

  /** Ask the server to erase this client's recorded history. */
  function clearRecords(): void {
    connection.connect();
    if (connection.isOpen) {
      connection.sendClearStats(identityToken);
    }
  }

  const dawn = dawnFactory(
    {
      container: requireElement<HTMLElement>('#dawn'),
      timer: requireElement<HTMLElement>('#dawn-timer'),
      catchUp: requireElement<HTMLElement>('#dawn-catchup'),
      cards: requireElement<HTMLElement>('#dawn-cards'),
      ready: requireElement<HTMLButtonElement>('#dawn-ready'),
    },
    {
      onPick: (cardId) => pickCard(cardId),
      onReady: () => markReady(),
    },
  );

  const victory = victoryFactory({
    container: requireElement<HTMLElement>('#victory'),
    summary: requireElement<HTMLElement>('#victory-summary'),
    seed: requireElement<HTMLElement>('#victory-seed'),
    copy: requireElement<HTMLButtonElement>('#victory-copy'),
  });

  // The Esc menu is optional-tolerant: pages/tests without its markup simply
  // have no menu, and every menu operation below no-ops.
  const escMenuContainer = lookup<HTMLElement>('#esc-menu');
  const escMenuTitle = lookup<HTMLElement>('#esc-menu-title');
  const escMenuResume = lookup<HTMLButtonElement>('#esc-menu-resume');
  const escMenuLeave = lookup<HTMLButtonElement>('#esc-menu-leave');
  const escMenuSettings = lookup<HTMLElement>('#esc-menu-settings');
  const menu: MenuView | null =
    escMenuContainer !== null &&
    escMenuTitle !== null &&
    escMenuResume !== null &&
    escMenuLeave !== null &&
    escMenuSettings !== null
      ? menuFactory(
          {
            container: escMenuContainer,
            title: escMenuTitle,
            resume: escMenuResume,
            leave: escMenuLeave,
            settingsSlot: escMenuSettings,
          },
          {
            onResume: () => closeEscMenu(),
            onLeave: () => leaveRoom(),
          },
        )
      : null;

  /** Both mounts share one engine; either one's changes render in the other. */
  function mountAudioControls(prefix: 'lobby' | 'hud'): void {
    new AudioControls(audio, {
      container: requireElement<HTMLElement>(`#${prefix}-audio`),
      muteButton: requireElement<HTMLButtonElement>(`#${prefix}-audio-mute`),
      toggleButton: requireElement<HTMLButtonElement>(`#${prefix}-audio-toggle`),
      popover: requireElement<HTMLElement>(`#${prefix}-audio-popover`),
      sliders: {
        master: requireElement<HTMLInputElement>(`#${prefix}-audio-master`),
        music: requireElement<HTMLInputElement>(`#${prefix}-audio-music`),
        sfx: requireElement<HTMLInputElement>(`#${prefix}-audio-sfx`),
        ambience: requireElement<HTMLInputElement>(`#${prefix}-audio-ambience`),
      },
      values: {
        master: requireElement<HTMLElement>(`#${prefix}-audio-master-value`),
        music: requireElement<HTMLElement>(`#${prefix}-audio-music-value`),
        sfx: requireElement<HTMLElement>(`#${prefix}-audio-sfx-value`),
        ambience: requireElement<HTMLElement>(`#${prefix}-audio-ambience-value`),
      },
    });
  }

  mountAudioControls('lobby');
  mountAudioControls('hud');
  bindAudioMuteShortcut(audio);

  /** Settings panels share one store; both mounts stay in sync through it. */
  const settingsPanels: SettingsPanel[] = [];
  function mountSettingsPanel(prefix: 'lobby' | 'esc'): void {
    // Optional-tolerant like the Esc menu: pages without the markup get none.
    if (lookup(`#${prefix}-settings-toggle`) === null) {
      return;
    }
    // Bind buttons are all-or-nothing: a mount missing any of them gets the
    // panel without capture UI rather than a half-working remap.
    const bindMoveUp = lookup<HTMLButtonElement>(`#${prefix}-settings-bind-moveUp`);
    const bindMoveDown = lookup<HTMLButtonElement>(`#${prefix}-settings-bind-moveDown`);
    const bindMoveLeft = lookup<HTMLButtonElement>(`#${prefix}-settings-bind-moveLeft`);
    const bindMoveRight = lookup<HTMLButtonElement>(`#${prefix}-settings-bind-moveRight`);
    const bindDash = lookup<HTMLButtonElement>(`#${prefix}-settings-bind-dash`);
    const bindInteract = lookup<HTMLButtonElement>(`#${prefix}-settings-bind-interact`);
    const bindHelpPing = lookup<HTMLButtonElement>(`#${prefix}-settings-bind-helpPing`);
    const panel = new SettingsPanel(
      { store: settingsStore, audio },
      {
        toggleButton: requireElement<HTMLButtonElement>(`#${prefix}-settings-toggle`),
        panel: requireElement<HTMLElement>(`#${prefix}-settings-panel`),
        shakeSlider: requireElement<HTMLInputElement>(`#${prefix}-settings-shake`),
        shakeValue: requireElement<HTMLElement>(`#${prefix}-settings-shake-value`),
        uiScaleSelect: requireElement<HTMLSelectElement>(`#${prefix}-settings-ui-scale`),
        outlinesToggle: requireElement<HTMLInputElement>(`#${prefix}-settings-outlines`),
        creditsToggle: requireElement<HTMLButtonElement>(`#${prefix}-settings-credits-toggle`),
        creditsPanel: requireElement<HTMLElement>(`#${prefix}-settings-credits`),
        bindings:
          bindMoveUp !== null &&
          bindMoveDown !== null &&
          bindMoveLeft !== null &&
          bindMoveRight !== null &&
          bindDash !== null &&
          bindInteract !== null &&
          bindHelpPing !== null
            ? {
                moveUp: bindMoveUp,
                moveDown: bindMoveDown,
                moveLeft: bindMoveLeft,
                moveRight: bindMoveRight,
                dash: bindDash,
                interact: bindInteract,
                helpPing: bindHelpPing,
              }
            : undefined,
        bindingStatus: lookup<HTMLElement>(`#${prefix}-settings-bind-status`) ?? undefined,
        audio: {
          container: requireElement<HTMLElement>(`#${prefix}-settings-audio`),
          muteButton: requireElement<HTMLButtonElement>(`#${prefix}-settings-audio-mute`),
          toggleButton: requireElement<HTMLButtonElement>(`#${prefix}-settings-audio-toggle`),
          popover: requireElement<HTMLElement>(`#${prefix}-settings-audio-popover`),
          sliders: {
            master: requireElement<HTMLInputElement>(`#${prefix}-settings-audio-master`),
            music: requireElement<HTMLInputElement>(`#${prefix}-settings-audio-music`),
            sfx: requireElement<HTMLInputElement>(`#${prefix}-settings-audio-sfx`),
            ambience: requireElement<HTMLInputElement>(`#${prefix}-settings-audio-ambience`),
          },
          values: {
            master: requireElement<HTMLElement>(`#${prefix}-settings-audio-master-value`),
            music: requireElement<HTMLElement>(`#${prefix}-settings-audio-music-value`),
            sfx: requireElement<HTMLElement>(`#${prefix}-settings-audio-sfx-value`),
            ambience: requireElement<HTMLElement>(`#${prefix}-settings-audio-ambience-value`),
          },
        },
      },
    );
    settingsPanels.push(panel);
  }

  mountSettingsPanel('lobby');
  mountSettingsPanel('esc');

  let game: GameView | null = null;
  settingsStore.subscribe((settings) => {
    applyUiScale(appRoot, settings.uiScale);
    game?.setShakeScale?.(shakeScaleForPercent(settings.shakePercent));
    game?.setHighContrastOutlines?.(settings.highContrastOutlines);
    game?.setKeyBindings?.(settings.bindings);
    hud.setControlsHint?.(settings.bindings);
  });
  let playerId: string | null = null;
  const playerColors = createPlayerColors();
  let pendingJoin: JoinRequest | null = null;
  /** Locked preset from the latest welcome/snapshot; summaries keep showing it. */
  let currentPreset: DifficultyPreset | undefined = undefined;
  /** Locked arena from the latest welcome/snapshot; campsite before any welcome. */
  let currentArenaId: ArenaId = DEFAULT_ARENA_ID;
  /** Kept across welcomes so a drop can rejoin with the same name and code. */
  let lastJoin: JoinRequest | null = null;
  let joined = false;
  let leaving = false;
  let restartInFlight = false;
  let endShown = false;
  /** Latest server-acked bests; feeds the panel and the summary callouts. */
  let lastRecordsBests: RecordsBests | null = null;
  /** Bests as of run start, before this run could join the record. */
  let runStartBests: RecordsBests | null = null;
  /** Server-minted id of the run in flight, from snapshots (for callout refinement). */
  let currentRunId = '';
  /** Client clock at run start, for the immediate callout duration estimate. */
  let runStartedAtMs = 0;
  /** The end state currently showing, so a late records response can refine it. */
  let endKind: 'victory' | 'defeat' | null = null;
  /** Summary pieces of the showing end state, kept for callout refinement. */
  let lastEndSummary: {
    readonly night: number;
    readonly kills: number;
    readonly revives: number;
    readonly preset: DifficultyPreset | undefined;
    readonly arena: ArenaId | undefined;
    readonly embers: number | undefined;
    readonly seed: string;
    readonly fireHp: number;
  } | null = null;
  /** Esc menu intent (solo pause overlay, or co-op menu only). */
  let menuOpen = false;
  /** Latest snapshot `paused` flag: the server froze a solo run. */
  let snapshotPaused = false;
  /** Active (non-away) players in the latest snapshot; 1 means solo. */
  let activePlayerCount = 0;
  /** Last known room host id for the promotion toast; reset with the roster. */
  let lastKnownHostId: string | null = null;
  let reconnecting = false;
  let reconnectStartedAt = 0;
  let reconnectTimer: number | null = null;
  let devConsole: DevConsole | null = null;
  let stateTimer: number | null = null;
  let pingTimer: number | null = null;
  let lastPingNonce = 0;
  const pingSentAt = new Map<number, number>();

  /**
   * Sends the queued fresh join when a pending one exists and the socket is
   * open. Called from onOpen (the usual path) and from requestJoin, whose
   * connect() no-ops on the already-open startup socket — onOpen will never
   * fire again in that case, so the join must flush immediately.
   */
  function sendPendingJoin(): void {
    if (pendingJoin !== null && connection.isOpen) {
      connection.sendJoin(
        pendingJoin.displayName,
        pendingJoin.roomCode,
        undefined,
        pendingJoin.preset,
        pendingJoin.arenaId,
        identityToken,
      );
    }
  }

  const connection = connectionFactory({
    onOpen: () => {
      // A panel opened before the socket was ready fetches on socket open.
      recordsPanel?.refresh();
      if (reconnecting) {
        const token = readReconnectToken();
        if (token === null || lastJoin === null) {
          // No token: the server cannot reattach this seat, so start fresh.
          finishReconnectToLobby('Your reconnect window has closed. Join a room to play again.');
          return;
        }
        connection.sendJoin(
          lastJoin.displayName,
          lastJoin.roomCode,
          token,
          undefined,
          undefined,
          identityToken,
        );
        return;
      }
      sendPendingJoin();
    },
    onWelcome: handleWelcome,
    onSnapshot: (message) => {
      if (!joined || game === null) {
        return;
      }
      game.pushSnapshot(message);
      snapshotPaused = message.paused === true;
      activePlayerCount = message.players.length;
      hud.setWeapon(game.stats.weaponId);
      for (const cueId of snapshotTracker.observe(message, dynamicMixInput)) {
        audio.playCue(cueId);
      }
      audio.updateMix(dynamicMixInput);
      const health = game.getHealth();
      const clock = game.getNight();

      const away = message.away ?? [];
      const roster: RosterEntry[] = [
        ...message.players.map((player) => ({
          id: player.id,
          displayName: player.name,
        })),
        ...away,
      ];
      game.setRoster(roster);
      hud.updateRoster(
        mergeAwayRoster(
          message.players.map((player, slot) => ({
            id: player.id,
            name: player.name,
            hp: player.id === playerId ? health.hp : player.hp,
            downed: player.id === playerId ? health.downed : player.downed,
            tag: player.tag,
            embers: player.embers,
            color: playerColors.colorFor(player.id, slot),
            isHost: player.isHost === true,
          })),
          away.map((entry, slot) => ({
            id: entry.id,
            name: entry.displayName,
            hp: 0,
            downed: false,
            tag: 0,
            embers: 0,
            color: playerColors.colorFor(entry.id, message.players.length + slot),
            away: entry.away === true,
            isHost: entry.isHost === true,
          })),
        ),
      );

      const hostChange = detectHostChange(
        lastKnownHostId,
        message.players,
        away.map((entry) => ({
          id: entry.id,
          name: entry.displayName,
          isHost: entry.isHost === true,
        })),
      );
      lastKnownHostId = hostChange.hostId;
      if (hostChange.toast !== null) {
        hud.setToast(hostChange.toast);
      }

      const localPlayer = message.players.find((player) => player.id === playerId);
      if (message.preset !== undefined) {
        currentPreset = message.preset;
      }
      if (message.arenaId !== undefined) {
        // Snapshot is the source of truth for the locked arena.
        currentArenaId = normalizeArenaId(message.arenaId);
      }
      hud.setPreset(currentPreset);
      hud.setFire(message.fireHp, message.fireMaxHp);
      hud.setBoss(message.boss);
      hud.setNight(clock.night, clock.remainingMs);
      hud.setSelfHp(Math.round(health.hp), game.getMaxHp(), health.downed, health.shield ?? 0);
      const revive = game.getReviveState();
      hud.setDownedState({
        downed: health.downed,
        bleedoutMs: revive.bleedoutMs,
        spectating: revive.spectating,
      });
      const target =
        revive.targetId === null
          ? null
          : (message.players.find((player) => player.id === revive.targetId) ?? null);
      hud.setRevivePrompt({
        name: target?.name ?? null,
        channeling: revive.channeling,
        ratio: revive.durationMs > 0 ? Math.min(1, revive.progressMs / revive.durationMs) : 0,
      });
      refreshStoke(performance.now());
      hud.setEnemyCount(message.enemies.length);
      hud.setKills(localPlayer?.kills ?? 0);
      hud.setEmbers(localPlayer?.embers ?? 0, EMBER.carryCap);
      if (message.runId !== undefined && message.runId !== '') {
        currentRunId = message.runId;
      }
      applyPhase(
        clock,
        message,
        localPlayer?.kills ?? 0,
        localPlayer?.revives ?? 0,
        localPlayer?.embers,
      );
      syncEscMenu();
    },
    onShotEvent: (message) => game?.handleShotEvent(message),
    onChainArc: (message) => game?.handleChainArc(message),
    onHitResult: (message) => game?.handleHitResult(message),
    onEnemyContact: (message) => {
      if (game === null) {
        return;
      }
      game.handleEnemyContact(message);
      const health = game.getHealth();
      hud.setSelfHp(Math.round(health.hp), game.getMaxHp(), health.downed, health.shield ?? 0);
    },
    onBossAttack: (message) => {
      audio.playCue('boss.telegraph');
      game?.pushBossAttack(message, performance.now());
    },
    onOffer: (message) => dawn.showOffer(message),
    onLoadout: (message) => {
      if (game === null) {
        return;
      }
      game.applyLoadout(message.cards, message.weaponId);
      hud.setWeapon(game.stats.weaponId);
      const health = game.getHealth();
      hud.setSelfHp(Math.round(health.hp), game.getMaxHp(), health.downed, health.shield ?? 0);
      dawn.enableReady();
    },
    onError: handleError,
    onPong: handlePong,
    onRevived: (message) => {
      if (game === null) {
        return;
      }
      audio.playCue('player.revive_complete');
      game.applyRevive(message.hp, message.shield);
      const health = game.getHealth();
      hud.setSelfHp(Math.round(health.hp), game.getMaxHp(), health.downed, health.shield ?? 0);
      hud.setDownedState({ downed: false, bleedoutMs: 0, spectating: false });
      hud.setToast(`${message.byName} revived you — ${message.hp} HP`);
    },
    onReviveBurst: (message) => {
      game?.showReviveBurst(message.targetId);
      if (game !== null && message.byId === playerId && message.shield > 0) {
        // Reviver shield arrives on the burst, not on a personal `revived` event.
        game.applyReviverShield(message.shield);
        const health = game.getHealth();
        hud.setSelfHp(Math.round(health.hp), game.getMaxHp(), health.downed, health.shield ?? 0);
      }
      if (message.targetId === playerId) {
        // The target already got the personal cue and toast; never double-fire.
        return;
      }
      audio.playCue('player.revive_complete');
      const by = game?.getPlayerName(message.byId) ?? 'An ally';
      const target = game?.getPlayerName(message.targetId) ?? 'a teammate';
      hud.setToast(`${by} revived ${target}`);
    },
    onBellPulse: (message) => {
      audio.playCue(BELL_PULSE_CUE);
      game?.handleBellPulse(message);
      const health = game?.getHealth();
      if (health !== undefined && game !== null) {
        hud.setSelfHp(Math.round(health.hp), game.getMaxHp(), health.downed, health.shield ?? 0);
      }
    },
    onHelpPing: (message) => {
      audio.playPing('help');
      game?.showHelpPing(message.playerId, message.x, message.y);
      hud.setToast(`${game?.getPlayerName(message.playerId) ?? 'A teammate'} needs help`);
    },
    onFlareFired: (message) => {
      audio.playCue('flare.trigger');
      game?.showFlareBurst(message.charge, message.tier);
      hud.setToast(formatFlareToast(message));
    },
    onRunRestarted: handleRunRestarted,
    onRecordsResponse: (message) => {
      recordsPanel?.showResponse(message);
      lastRecordsBests = message.bests;
      // First-session baseline (F2): the run-start snapshot was captured
      // before any records response arrived, so adopt one from this response
      // — verbatim when it predates this run's recording, otherwise derived
      // excluding the just-finished run's row.
      if (runStartBests === null) {
        const containsCurrentRun =
          currentRunId !== '' && message.runs.some((run) => run.runId === currentRunId);
        runStartBests = containsCurrentRun
          ? deriveBestsExcluding(message.runs, currentRunId)
          : message.bests;
      }
      refineEndCallouts(message);
    },
    onRecordsCleared: () => {
      recordsPanel?.showCleared();
    },
    onDevResult: (frame) => devConsole?.handleResult(frame),
    onDevEvent: (frame) => {
      if (devConsole === null) {
        return;
      }
      devConsole.handleEvent(frame);
      if (frame.event === 'invulnerable' && frame.playerId === playerId) {
        game?.debugSetInvulnerable(frame.on === true);
      }
    },
    onClose: handleClose,
  });

  // Open the socket at startup so lobby surfaces (the Records panel) can
  // fetch before the first join; connect() no-ops while a socket exists, so
  // requestJoin's later connect() stays harmless.
  connection.connect();

  reloadButton.addEventListener('click', () => {
    if (reconnecting) {
      retryNow();
      return;
    }
    host.reload();
  });

  const restartButtons = [
    requireElement<HTMLButtonElement>('#victory-restart'),
    requireElement<HTMLButtonElement>('#ended-restart'),
  ];
  const lobbyButtons = [
    requireElement<HTMLButtonElement>('#victory-lobby'),
    requireElement<HTMLButtonElement>('#ended-lobby'),
  ];
  const endActionButtons = [...restartButtons, ...lobbyButtons];
  for (const button of restartButtons) {
    button.addEventListener('click', requestRestart);
  }
  for (const button of lobbyButtons) {
    button.addEventListener('click', leaveRoom);
  }

  hud.setPing(null);
  hud.setControlsHint?.(settingsStore.get().bindings);

  /** Pulse weapons replace the ammo count with a cooldown bar and readout. */
  function syncAmmo(nowMs: number): void {
    const status = game?.getAmmoStatus(nowMs);
    if (status === undefined) {
      return;
    }
    hud.setAmmo({
      ...status,
      progress: isCooldownWeapon(status) ? status.cooldownProgress : status.progress,
      cooldownWeapon: isCooldownWeapon(status),
      cooldownRemainingMs: status.cooldownRemainingMs,
    });
  }

  function pickCard(cardId: string): void {
    if (playerId === null) {
      return;
    }
    audio.playCue('progression.card_pick');
    connection.sendPick(playerId, cardId);
  }

  function markReady(): void {
    if (playerId === null) {
      return;
    }
    connection.sendReady(playerId, true);
  }

  /** `window.__emberfallDebug.dev` target; rejects when the console is absent. */
  function requestDevCommand(command: string): Promise<DevResultFrame> {
    if (devConsole === null) {
      return Promise.reject(new Error('The dev console is not available.'));
    }
    return devConsole.request(command);
  }

  /**
   * Drives the dawn and end overlays from the authoritative phase. Victory hides
   * the downed card and never offers a way to keep playing; defeat keeps the two
   * existing title variants. Both end states offer restart and lobby buttons.
   */
  /**
   * Snapshot the pre-run bests at run start, then fetch fresh bests for the
   * new run (summary callouts compare against the snapshot, never the fetch).
   */
  function captureRunStartBests(): void {
    runStartBests = lastRecordsBests;
    runStartedAtMs = performance.now();
    currentRunId = '';
    endKind = null;
    lastEndSummary = null;
    fetchRecords();
  }

  function clientDurationS(): number {
    return runStartedAtMs > 0
      ? Math.max(0, Math.round((performance.now() - runStartedAtMs) / 1000))
      : 0;
  }

  /**
   * Re-show the showing end state with callouts recomputed from the server
   * duration of this run's row once the summary-mount fetch lands.
   */
  function refineEndCallouts(message: RecordsResponseMessage): void {
    if (!endShown || endKind === null || lastEndSummary === null) {
      return;
    }
    const row = message.runs.find((run) => run.runId === currentRunId);
    const callouts = computeRecordCallouts(runStartBests, {
      outcome: endKind,
      nightsReached: lastEndSummary.night,
      durationS: row?.durationS ?? clientDurationS(),
    });
    const end = lastEndSummary;
    if (endKind === 'victory') {
      victory.show({
        night: end.night,
        kills: end.kills,
        revives: end.revives,
        preset: end.preset,
        arena: end.arena,
        embers: end.embers,
        callouts,
        seed: end.seed,
      });
    } else {
      hud.setEnded(true, end.fireHp, {
        night: end.night,
        kills: end.kills,
        revives: end.revives,
        preset: end.preset,
        arena: end.arena,
        embers: end.embers,
        callouts,
        seed: end.seed,
      });
    }
  }

  function applyPhase(
    clock: { night: number; phase: number; remainingMs: number },
    message: SnapshotMessage,
    kills: number,
    revives: number,
    embers?: number,
  ): void {
    const ended = clock.phase === NIGHT_PHASE.victory || clock.phase === NIGHT_PHASE.defeat;
    const outcome = clock.phase === NIGHT_PHASE.victory ? 'victory' : 'defeat';
    const callouts = ended
      ? computeRecordCallouts(runStartBests, {
          outcome,
          nightsReached: clock.night,
          durationS: clientDurationS(),
        })
      : [];
    const summary = {
      night: clock.night,
      kills,
      revives,
      preset: message.preset ?? currentPreset,
      arena: message.arenaId,
      embers,
      ...(callouts.length > 0 ? { callouts } : {}),
    };
    if (ended && !endShown) {
      // A fresh end state is a new chance to press Restart; the run's token
      // dies with the run (FR-1, FR-6).
      restartInFlight = false;
      setEndActionsBusy(false);
      clearReconnectToken();
      // The fetch's rows include this just-recorded run; its response
      // refines the callouts with the server duration (additive only).
      fetchRecords();
    }
    if (ended) {
      endKind = outcome;
      lastEndSummary = {
        night: clock.night,
        kills,
        revives,
        preset: summary.preset,
        arena: message.arenaId,
        embers,
        seed: message.roomCode,
        fireHp: message.fireHp,
      };
    }
    endShown = ended;

    if (clock.phase === NIGHT_PHASE.victory) {
      dawn.hide();
      hud.setEnded(false, message.fireHp);
      hud.setDowned(false);
      victory.show({ ...summary, seed: message.roomCode });
      return;
    }

    victory.hide();

    if (clock.phase === NIGHT_PHASE.defeat) {
      dawn.hide();
      hud.setEnded(true, message.fireHp, { ...summary, seed: message.roomCode });
      return;
    }

    hud.setEnded(false, message.fireHp);

    if (clock.phase === NIGHT_PHASE.dawn) {
      dawn.showWaiting();
      dawn.setTimer(clock.remainingMs);
      return;
    }

    dawn.hide();
  }

  function requestJoin(request: JoinRequest): void {
    if (joined || reconnecting) {
      return;
    }

    // A new-run join never inherits a previous run's token (FR-6).
    clearReconnectToken();
    lastJoin = request;
    pendingJoin = request;
    lobby.setBusy(true);
    connection.connect();
    sendPendingJoin();
  }

  function handleWelcome(message: WelcomeMessage): void {
    if (reconnecting) {
      stopReconnect();
    }
    // Every welcome carries this run's token; a rejoin replaces the used one.
    if (message.token !== undefined && message.token !== '') {
      storeReconnectToken(message.token);
    }
    // The wire room code is authoritative: a created room's code is only known
    // now, and a later rejoin must present it rather than the lobby's empty one.
    if (lastJoin !== null) {
      lastJoin = withAuthoritativeRoomCode(lastJoin, message.roomCode);
    }
    joined = true;
    leaving = false;
    restartInFlight = false;
    endShown = false;
    captureRunStartBests();
    setEndActionsBusy(false);
    pendingJoin = null;
    playerId = message.playerId;

    snapshotTracker.reset();
    audio.resetForRun();
    audio.playCue('progression.night_start');

    // The lobby (and its settings panel) is going away: disarm any capture
    // so it cannot swallow gameplay keys invisibly after the game starts.
    disarmSettingsCaptures();
    lobbySection.hidden = true;
    gameSection.hidden = false;
    disconnectOverlay.hidden = true;

    const active = host.activeElement;
    // `HTMLElement` is absent in the node-only unit environment.
    if (typeof HTMLElement !== 'undefined' && active instanceof HTMLElement) {
      active.blur();
    }

    hud.setRoomCode(message.roomCode);
    currentPreset = message.preset;
    currentArenaId = normalizeArenaId(message.arenaId);
    hud.setPreset(currentPreset);
    hud.setStatus('');
    const welcomeFireHp = PRESETS[currentPreset ?? 'blaze'].fireHp;
    hud.setFire(welcomeFireHp, welcomeFireHp);
    hud.setSelfHp(BASE_MAX_HP, BASE_MAX_HP, false);
    hud.setEnemyCount(0);
    hud.setKills(0);
    hud.setDash(0);
    hud.setNight(1, 0);
    hud.setBoss(null);
    hud.setEmbers(0, EMBER.carryCap);
    hud.setDowned(false);
    hud.setDownedState({ downed: false, bleedoutMs: 0, spectating: false });
    hud.setRevivePrompt({ name: null, channeling: false, ratio: 0 });
    hud.setStokeGauge(0);
    hud.setStokePrompt(false);
    hud.setEnded(false, PRESETS[currentPreset ?? 'blaze'].fireHp, {
      night: 1,
      kills: 0,
      revives: 0,
      preset: currentPreset,
    });
    hud.setToast('');
    lastKnownHostId = null;
    dawn.hide();
    victory.hide();
    menuOpen = false;
    snapshotPaused = false;
    activePlayerCount = message.roster.filter((entry) => entry.away !== true).length;
    syncEscMenu();
    hud.updateRoster(
      message.roster.map((entry, slot) => ({
        id: entry.id,
        name: entry.displayName,
        hp: entry.away === true ? 0 : BASE_MAX_HP,
        downed: false,
        tag: 0,
        embers: 0,
        color: playerColors.colorFor(entry.id, slot),
        away: entry.away === true,
        isHost: entry.isHost === true,
      })),
    );

    const session = gameFactory({
      playerId: message.playerId,
      callbacks: {
        sendShot: (shot) => {
          if (playerId !== null) {
            connection.sendShot({ playerId, ...shot });
          }
        },
        sendHit: (hit) => {
          if (playerId !== null) {
            connection.sendHit({ playerId, ...hit });
          }
        },
        sendRevive: (targetId) => connection.sendRevive(targetId),
        sendHelpPing: () => connection.sendHelpPing(),
        sendStoke: (phase, charge) => connection.sendStoke(phase, charge),
        onEscape: () => toggleEscMenu(),
        onHidden: () => autoPauseSolo(),
      },
      options: {
        playerColors,
        cameraMode: readCameraMode(host.search),
        audio,
        shakeScale: shakeScaleForPercent(settingsStore.get().shakePercent),
        highContrastOutlines: settingsStore.get().highContrastOutlines,
        keyBindings: settingsStore.get().bindings,
        arenaId: currentArenaId,
      },
    });
    session.setRoster(message.roster);
    game = session;
    hud.setWeapon(session.stats.weaponId);
    syncAmmo(performance.now());

    const devEnabled = isDevConsoleEnabled(host.search);

    if (devEnabled) {
      const view = DomDevConsoleView.fromDocument();
      if (view === null) {
        console.warn('The dev console markup is missing.');
      } else {
        devConsole = new DevConsole({
          view,
          send: (command, requestId) => connection.sendDevCommand(command, requestId),
          isConnected: () => connection.isOpen,
        });
      }
    }

    if (isDebugEnabled(host.search) || devEnabled) {
      debug.install(
        session,
        devEnabled ? requestDevCommand : undefined,
        { restartRun: requestRestart, leaveRoom },
        () => audio.getAudioState(),
      );
    }

    void session.start(playfieldHost).catch((error: unknown) => {
      console.error('Could not start the playfield:', error);
      session.destroy();
      if (game === session) {
        game = null;
      }
      disconnectOverlay.hidden = false;
      reloadButton.focus();
    });

    start();
  }

  function handleError(message: ErrorMessage): void {
    // Only the server decides the window is over; a rejection ends retrying.
    if (reconnecting && (message.code === 'invalid_token' || message.code === 'expired_token')) {
      finishReconnectToLobby(message.message);
      return;
    }
    if (joined) {
      // A joined client only sends text for dev commands; this exact refusal
      // means the server was started without DEV_TOOLS, so settle the console
      // instead of leaving the command pending until its timeout.
      if (
        devConsole !== null &&
        message.code === 'protocol_error' &&
        isDevToolsDisabledError(message.message)
      ) {
        devConsole.failPending(
          'Dev tools are disabled on this server (start it with DEV_TOOLS=1).',
        );
      }
      // A refused restart (`invalid_phase`) must not leave the defeat card with
      // dead buttons: re-enable the end actions as the refusal surfaces.
      restartInFlight = false;
      setEndActionsBusy(false);
      hud.setStatus(message.message);
      return;
    }

    // The server keeps the socket open after a rejected join; start clean next time.
    pendingJoin = null;
    lobby.setBusy(false);
    lobby.showError(message.message);
    connection.close();
  }

  /** Shared by both end overlays and the debug hook; restart needs a joined room. */
  function requestRestart(): void {
    if (!joined || restartInFlight) {
      // Ignore a double press (or a second player's press) until the run restarts,
      // so the server never answers with an `invalid_phase` banner.
      return;
    }
    restartInFlight = true;
    setEndActionsBusy(true);
    connection.sendRestart();
  }

  /** Keeps the end-of-run actions from firing twice while a restart is pending. */
  function setEndActionsBusy(busy: boolean): void {
    for (const button of endActionButtons) {
      button.disabled = busy;
    }
  }

  /**
   * Disarms any in-flight bind capture in both settings panels. Called on
   * every external hide path so a capture can never stay invisibly armed
   * after its panel is gone and swallow the next gameplay keypress.
   */
  function disarmSettingsCaptures(): void {
    for (const panel of settingsPanels) {
      panel.cancelCapture();
    }
  }

  /**
   * Renders the Esc menu from intent + the latest snapshot pause flag. A
   * snapshot pause alone only forces the menu in a solo run (exactly one
   * active player, the same gate `toggleEscMenu` uses to send pause): in
   * co-op a server-side dev pause must not keep trapping the menu open
   * after Resume clears the open intent but before the next snapshot.
   */
  function syncEscMenu(): void {
    if (menu === null) {
      return;
    }
    if (menuOpen || (snapshotPaused && activePlayerCount === 1)) {
      menu.show(snapshotPaused);
    } else {
      disarmSettingsCaptures();
      menu.hide();
    }
  }

  function closeEscMenu(): void {
    menuOpen = false;
    if (snapshotPaused) {
      connection.sendPause(false);
    }
    syncEscMenu();
  }

  /**
   * Esc toggles the menu. Solo (exactly one active player) also sends pause
   * intent, which the server gate either freezes or — in co-op — refuses;
   * co-op Esc therefore opens the menu without ever pausing (FR-5).
   */
  function toggleEscMenu(): void {
    if (!joined || endShown) {
      return;
    }
    if (menuOpen || (snapshotPaused && activePlayerCount === 1)) {
      closeEscMenu();
      return;
    }
    menuOpen = true;
    if (activePlayerCount === 1) {
      connection.sendPause(true);
    }
    syncEscMenu();
  }

  /** A hidden tab auto-pauses a solo run (FR-5); co-op is never paused. */
  function autoPauseSolo(): void {
    if (!joined || endShown || snapshotPaused || activePlayerCount !== 1) {
      return;
    }
    menuOpen = true;
    connection.sendPause(true);
    syncEscMenu();
  }

  /** Leaves in place; the server removes the player and closes the socket. */
  function leaveRoom(): void {
    if (!joined) {
      return;
    }
    leaving = true;
    lastKnownHostId = null;
    menuOpen = false;
    snapshotPaused = false;
    syncEscMenu();
    // Explicit leave forfeits the seat server-side; the token must not survive.
    clearReconnectToken();
    connection.sendLeave();
  }

  /** The server restarted the run: reset local combat state and every overlay. */
  function handleRunRestarted(message: RunRestartedMessage): void {
    const session = game;
    if (!joined || session === null) {
      return;
    }

    session.resetRun();
    // Restart re-scopes the seat token: keep the fresh one sent privately on
    // this notice; without one there is nothing usable left to keep.
    if (message.token !== undefined && message.token !== '') {
      storeReconnectToken(message.token);
    } else {
      clearReconnectToken();
    }
    snapshotTracker.reset();
    audio.resetForRun();
    audio.playCue('progression.night_start');
    restartInFlight = false;
    endShown = false;
    captureRunStartBests();
    setEndActionsBusy(false);
    hud.setStatus('');
    hud.setEnded(false, PRESETS[currentPreset ?? 'blaze'].fireHp, {
      night: 1,
      kills: 0,
      revives: 0,
      preset: currentPreset,
    });
    hud.setDowned(false);
    hud.setDownedState({ downed: false, bleedoutMs: 0, spectating: false });
    hud.setRevivePrompt({ name: null, channeling: false, ratio: 0 });
    hud.setStokeGauge(0);
    hud.setStokePrompt(false);
    hud.setSelfHp(Math.round(session.getHealth().hp), session.getMaxHp(), false);
    hud.setWeapon(session.stats.weaponId);
    syncAmmo(performance.now());
    hud.setDash(0);
    hud.setNight(1, session.getNight().remainingMs);
    hud.setBoss(null);
    hud.setKills(0);
    hud.setEmbers(0, EMBER.carryCap);
    hud.setToast('');
    lastKnownHostId = null;
    dawn.hide();
    victory.hide();
    menuOpen = false;
    snapshotPaused = false;
    syncEscMenu();
    disconnectOverlay.hidden = true;
  }

  /** Returns the DOM to a clean lobby without reloading the page. */
  function showLobbyScreen(): void {
    stopReconnect();
    snapshotTracker.reset();
    audio.resetToLobby();
    restartInFlight = false;
    endShown = false;
    setEndActionsBusy(false);
    lobbySection.hidden = false;
    gameSection.hidden = true;
    disconnectOverlay.hidden = true;
    currentPreset = undefined;
    currentArenaId = DEFAULT_ARENA_ID;
    hud.setRoomCode('');
    hud.setStatus('');
    hud.setBoss(null);
    hud.setEnded(false, 0);
    hud.setDowned(false);
    hud.setRevivePrompt({ name: null, channeling: false, ratio: 0 });
    hud.setStokeGauge(0);
    hud.setStokePrompt(false);
    hud.setToast('');
    lastKnownHostId = null;
    dawn.hide();
    victory.hide();
    menuOpen = false;
    snapshotPaused = false;
    syncEscMenu();
    lobby.clearError();
    lobby.setBusy(false);
    // Returning to the lobby after a run: refresh an open Records panel so a
    // just-recorded run shows up without reopening it.
    recordsPanel?.refresh();
    requireElement<HTMLInputElement>('#room-code').value = '';
    requireElement<HTMLInputElement>('#display-name').focus();
  }

  function handleClose(): void {
    // A failed retry socket closing is not a new drop; the loop keeps asking
    // until the server accepts the token or rejects the window.
    if (reconnecting) {
      return;
    }

    const wasLeaving = leaving;
    leaving = false;
    stopTimers();
    snapshotTracker.reset();
    audio.resetToLobby();
    hud.setBoss(null);
    game?.destroy();
    game = null;
    devConsole?.destroy();
    devConsole = null;
    debug.remove();

    if (joined) {
      joined = false;
      playerId = null;
      if (wasLeaving) {
        showLobbyScreen();
        return;
      }
      if (readReconnectToken() === null || lastJoin === null) {
        showLobbyScreen();
        lobby.showError('Connection lost. Join a room to play again.');
        return;
      }
      startReconnect();
      return;
    }

    if (pendingJoin !== null) {
      pendingJoin = null;
      lobby.setBusy(false);
      lobby.showError('Could not reach the server.');
    }
  }

  /** Shows the countdown overlay; the server still owns the expiry decision. */
  function startReconnect(): void {
    reconnecting = true;
    reconnectStartedAt = performance.now();
    disconnectOverlay.hidden = false;
    reloadButton.textContent = 'Rejoin now';
    updateReconnectText();
    reloadButton.focus();
    reconnectTimer = host.setInterval(reconnectTick, 1000);
  }

  function reconnectTick(): void {
    if (!reconnecting) {
      return;
    }
    // The window is gone: no reachable server will accept the token any more,
    // so stop retrying and land on the lobby path instead of looping forever.
    const remaining = RECONNECT_WINDOW_MS - (performance.now() - reconnectStartedAt);
    if (reconnectExpired(remaining)) {
      finishReconnectToLobby('Your reconnect window has closed. Join a room to play again.');
      return;
    }
    updateReconnectText();
    // connect() no-ops while a socket is still opening, so overlapping ticks
    // cannot pile up sockets.
    connection.connect();
  }

  function updateReconnectText(): void {
    const remaining = RECONNECT_WINDOW_MS - (performance.now() - reconnectStartedAt);
    disconnectText.textContent = `${formatReconnectCountdown(remaining)} Retrying automatically.`;
  }

  function stopReconnect(): void {
    reconnecting = false;
    if (reconnectTimer !== null) {
      host.clearInterval(reconnectTimer);
      reconnectTimer = null;
    }
    reloadButton.textContent = 'Reload';
  }

  /** Manual fallback: drop any half-open socket, then rejoin with the token. */
  function retryNow(): void {
    if (!reconnecting) {
      return;
    }
    connection.close();
    reconnectTick();
  }

  /** A server rejection ends retrying: forget the token and return to lobby. */
  function finishReconnectToLobby(reason: string): void {
    stopReconnect();
    clearReconnectToken();
    joined = false;
    playerId = null;
    pendingJoin = null;
    connection.close();
    showLobbyScreen();
    lobby.showError(reason);
  }

  function startTimers(): void {
    stopTimers();
    stateTimer = host.setInterval(sendState, STATE_SEND_INTERVAL_MS);
    pingTimer = host.setInterval(sendPing, PING_INTERVAL_MS);
    sendPing();
  }

  function stopTimers(): void {
    if (stateTimer !== null) {
      host.clearInterval(stateTimer);
      stateTimer = null;
    }
    if (pingTimer !== null) {
      host.clearInterval(pingTimer);
      pingTimer = null;
    }
    pingSentAt.clear();
  }

  function start(): void {
    // Bootstrap calls this before a join; only a welcome arms the send loop.
    if (!joined) {
      return;
    }
    startTimers();
  }

  function stop(): void {
    stopTimers();
  }

  function dispose(): void {
    stopReconnect();
    stopTimers();
    game?.destroy();
    game = null;
    devConsole?.destroy();
    devConsole = null;
    debug.remove();
    connection.close();
    unsubscribeAudioMirror();
    for (const panel of settingsPanels) {
      panel.destroy();
    }
    settingsPanels.length = 0;
    audio.dispose();
  }

  /** Flare gauge and hold-E prompt advance on snapshots and the 20 Hz state timer. */
  function refreshStoke(nowMs: number): void {
    const session = game;
    if (session === null) {
      return;
    }
    const stoke = session.getStokeState(nowMs);
    hud.setStokeGauge(stoke.charge);
    hud.setStokePrompt(
      stoke.charging || session.getStokeEligible(),
      formatStokePrompt(
        stoke,
        formatBindingKeys(settingsStore.get().bindings.interact) || 'your interact key',
      ),
    );
  }

  function sendState(): void {
    const session = game;
    const id = playerId;
    if (session === null || id === null) {
      return;
    }

    const local = session.getLocalState();
    const health = session.getHealth();
    const hp = Math.round(health.hp);
    hud.setSelfHp(hp, session.getMaxHp(), health.downed, health.shield ?? 0);
    hud.setDash(session.getDashCooldownMs(performance.now()));
    syncAmmo(performance.now());
    refreshStoke(performance.now());
    if (snapshotPaused) {
      // A solo pause freezes the run; sending state would fight the freeze.
      return;
    }
    connection.sendState({
      playerId: id,
      x: local.x,
      y: local.y,
      aim: local.aim,
      vx: local.vx,
      vy: local.vy,
      // Rounded up so fractional light regeneration is not ratcheted back down
      // by the server echo every 50 ms; the client owns HP anyway.
      hp: Math.ceil(health.hp),
      downed: health.downed,
      shield: Math.max(0, Math.round(health.shield ?? 0)),
    });
  }

  /** RTT probe: the server echoes the nonce, so no clock offset is involved. */
  function sendPing(): void {
    if (!connection.isOpen) {
      return;
    }

    lastPingNonce = (lastPingNonce + 1) >>> 0;
    pingSentAt.set(lastPingNonce, performance.now());
    connection.sendPing(lastPingNonce);

    if (pingSentAt.size > 16) {
      const oldest = pingSentAt.keys().next();
      if (!oldest.done) {
        pingSentAt.delete(oldest.value);
      }
    }
  }

  function handlePong(nonce: number): void {
    const sentAt = pingSentAt.get(nonce);
    if (sentAt === undefined) {
      return;
    }
    pingSentAt.delete(nonce);
    hud.setPing(Math.round(performance.now() - sentAt));
  }

  return { join: requestJoin, start, stop, dispose, audio };
}
