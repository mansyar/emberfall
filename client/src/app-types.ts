/**
 * Injectable surface of the client composition root (FR-5, AC-4).
 *
 * Every collaborator the app drives is described here as a `Pick` of the real
 * class or a small interface, so a node-only test can supply fakes. These are
 * declarations only: `client/src/app.ts` owns the wiring and re-exports them.
 */
import type { AudioEngine } from './audio';
import type { DevResultFrame } from './dev/frames';
import type { Game, GameCallbacks, GameOptions } from './game/game';
import type { ConnectionHandlers, GameConnection } from './net/connection';
import type { DawnCallbacks, DawnElements, DawnOverlay } from './ui/dawn';
import type { Hud, HudElements } from './ui/hud';
import type { JoinRequest, LobbyElements, LobbyForm } from './ui/lobby';
import type { EscMenu, EscMenuCallbacks, EscMenuElements } from './ui/menu';
import type { VictoryElements, VictoryOverlay } from './ui/victory';

/** Injectable element lookup; `client/src/main.ts` supplies `document.querySelector`. */
export type ElementLookup = <T extends Element>(selector: string) => T | null;

/** Browser globals the app needs, wrapped so node tests can supply fakes. */
export interface AppHost {
  readonly search: string;
  readonly activeElement: unknown;
  reload(): void;
  setInterval(handler: () => void, ms: number): number;
  clearInterval(id: number): void;
}

/** The HUD slice the composition root drives. */
export type HudView = Pick<
  Hud,
  | 'setAmmo'
  | 'setWeapon'
  | 'updateRoster'
  | 'setFire'
  | 'setBoss'
  | 'setNight'
  | 'setSelfHp'
  | 'setDownedState'
  | 'setRevivePrompt'
  | 'setEnemyCount'
  | 'setKills'
  | 'setEmbers'
  | 'setPing'
  | 'setEnded'
  | 'setDowned'
  | 'setToast'
  | 'setDash'
  | 'setStokeGauge'
  | 'setStokePrompt'
  | 'setRoomCode'
  | 'setPreset'
  | 'setStatus'
  | 'setControlsHint'
>;

export type LobbyView = Pick<LobbyForm, 'setBusy' | 'showError' | 'clearError'>;
export type DawnView = Pick<
  DawnOverlay,
  'showOffer' | 'enableReady' | 'hide' | 'showWaiting' | 'setTimer'
>;
export type VictoryView = Pick<VictoryOverlay, 'show' | 'hide'>;
export type MenuView = Pick<EscMenu, 'show' | 'hide'>;

/** Everything the app sends through the socket. */
export type ConnectionView = Pick<
  GameConnection,
  | 'isOpen'
  | 'connect'
  | 'close'
  | 'sendJoin'
  | 'sendState'
  | 'sendPick'
  | 'sendReady'
  | 'sendShot'
  | 'sendHit'
  | 'sendRevive'
  | 'sendHelpPing'
  | 'sendStoke'
  | 'sendPing'
  | 'sendRestart'
  | 'sendLeave'
  | 'sendPause'
  | 'sendRecordsRequest'
  | 'sendClearStats'
  | 'sendDevCommand'
>;

/** Audio surface shared by the controls, the game, and the mix tracker. */
export type AudioView = Pick<
  AudioEngine,
  | 'bindLifecycle'
  | 'playCue'
  | 'playWeaponFire'
  | 'playPing'
  | 'updateMix'
  | 'resetForRun'
  | 'resetToLobby'
  | 'getAudioState'
  | 'dispose'
  | 'getSettings'
  | 'setVolume'
  | 'toggleMute'
  | 'setMuted'
  | 'setHidden'
  | 'setMusicState'
  | 'subscribe'
  | 'unlock'
>;

/** Game slice used by the wiring; the debug hook gets a narrowed adapter below. */
export type GameView = Pick<
  Game,
  | 'stats'
  | 'start'
  | 'destroy'
  | 'resetRun'
  | 'setRoster'
  | 'pushSnapshot'
  | 'getAmmoStatus'
  | 'getHealth'
  | 'getNight'
  | 'getMaxHp'
  | 'getReviveState'
  | 'handleShotEvent'
  | 'handleChainArc'
  | 'handleHitResult'
  | 'handleEnemyContact'
  | 'pushBossAttack'
  | 'applyLoadout'
  | 'applyRevive'
  | 'applyReviverShield'
  | 'getPlayerName'
  | 'handleBellPulse'
  | 'showHelpPing'
  | 'showFlareBurst'
  | 'showReviveBurst'
  | 'getStokeState'
  | 'getStokeEligible'
  | 'getLocalState'
  | 'getDashCooldownMs'
  | 'setShakeScale'
  | 'setHighContrastOutlines'
  | 'setKeyBindings'
  | 'debugSetInvulnerable'
>;

export interface GameFactoryArgs {
  readonly playerId: string;
  readonly callbacks: GameCallbacks;
  readonly options: GameOptions;
}

/** `window.__emberfallDebug` installation, kept injectable for headless tests. */
export interface AppDebug {
  install(
    game: GameView,
    devRunner: ((command: string) => Promise<DevResultFrame>) | undefined,
    actions: { readonly restartRun: () => void; readonly leaveRoom: () => void },
    getAudioState: () => ReturnType<AudioEngine['getAudioState']>,
  ): void;
  remove(): void;
}

export interface AppOptions {
  readonly lookup?: ElementLookup;
  readonly host?: AppHost;
  readonly connectionFactory?: (handlers: ConnectionHandlers) => ConnectionView;
  readonly gameFactory?: (args: GameFactoryArgs) => GameView;
  readonly audioFactory?: () => AudioView;
  readonly debug?: AppDebug;
  readonly hudFactory?: (elements: HudElements) => HudView;
  readonly lobbyFactory?: (
    elements: LobbyElements,
    onJoin: (request: JoinRequest) => void,
  ) => LobbyView;
  readonly dawnFactory?: (elements: DawnElements, callbacks: DawnCallbacks) => DawnView;
  readonly victoryFactory?: (elements: VictoryElements) => VictoryView;
  readonly menuFactory?: (elements: EscMenuElements, callbacks: EscMenuCallbacks) => MenuView;
}

export interface AppHandle {
  join(request: JoinRequest): void;
  /** Starts the send loop; a no-op until a welcome has joined a room. */
  start(): void;
  /** Stops the send loop and ping probe without tearing down the UI. */
  stop(): void;
  /** Stops timers, destroys the session, closes the socket, and frees audio. */
  dispose(): void;
  readonly audio: AudioView;
}
