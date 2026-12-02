/**
 * M0 client entry point: lobby → room → playfield.
 *
 * Flow: the lobby asks for a name and an optional room code, opens `/ws`, sends
 * one `join`, and only starts the Pixi game after the server's `welcome`.
 */
import { CAMPSITE } from '@emberfall/content';
import {
  BASE_MAX_HP,
  type ErrorMessage,
  type RosterEntry,
  type WelcomeMessage,
} from '@emberfall/shared';

import { installDebugHook, isDebugEnabled, removeDebugHook } from './debug';
import { PING_INTERVAL_MS, STATE_SEND_INTERVAL_MS } from './game/constants';
import { Game } from './game/game';
import { GameConnection } from './net/connection';
import { Hud } from './ui/hud';
import { LobbyForm, type JoinRequest } from './ui/lobby';

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`client/index.html is missing ${selector}`);
  }
  return element;
}

const lobbySection = requireElement<HTMLElement>('#lobby');
const gameSection = requireElement<HTMLElement>('#game');
const playfieldHost = requireElement<HTMLElement>('#playfield');
const disconnectOverlay = requireElement<HTMLElement>('#disconnect');
const reloadButton = requireElement<HTMLButtonElement>('#reload-button');

const hud = new Hud({
  rosterList: requireElement<HTMLElement>('#roster-list'),
  rosterCount: requireElement<HTMLElement>('#roster-count'),
  roomCode: requireElement<HTMLElement>('#room-code-display'),
  ping: requireElement<HTMLElement>('#hud-ping'),
  status: requireElement<HTMLElement>('#hud-status'),
  fireFill: requireElement<HTMLElement>('#fire-fill'),
  fireLabel: requireElement<HTMLElement>('#fire-label'),
  enemyCount: requireElement<HTMLElement>('#enemy-count'),
  hpFill: requireElement<HTMLElement>('#hp-fill'),
  hpLabel: requireElement<HTMLElement>('#hp-label'),
  dashLabel: requireElement<HTMLElement>('#dash-label'),
  killsLabel: requireElement<HTMLElement>('#kills-label'),
  downed: requireElement<HTMLElement>('#downed'),
  ended: requireElement<HTMLElement>('#ended'),
  endedTitle: requireElement<HTMLElement>('#ended-title'),
});

const lobby = new LobbyForm(
  {
    form: requireElement<HTMLFormElement>('#lobby-form'),
    nameInput: requireElement<HTMLInputElement>('#display-name'),
    codeInput: requireElement<HTMLInputElement>('#room-code'),
    error: requireElement<HTMLElement>('#lobby-error'),
    createButton: requireElement<HTMLButtonElement>('#create-room'),
    joinButton: requireElement<HTMLButtonElement>('#join-room'),
  },
  requestJoin,
);

let game: Game | null = null;
let playerId: string | null = null;
let pendingJoin: JoinRequest | null = null;
let joined = false;
let stateTimer: number | null = null;
let pingTimer: number | null = null;
let lastPingNonce = 0;
const pingSentAt = new Map<number, number>();

const connection = new GameConnection({
  onOpen: () => {
    if (pendingJoin !== null) {
      connection.sendJoin(pendingJoin.displayName, pendingJoin.roomCode);
    }
  },
  onWelcome: handleWelcome,
  onSnapshot: (message) => {
    if (!joined || game === null) {
      return;
    }
    game.pushSnapshot(message);
    const health = game.getHealth();

    const roster: RosterEntry[] = message.players.map((player) => ({
      id: player.id,
      displayName: player.name,
    }));
    game.setRoster(roster);
    hud.updateRoster(
      message.players.map((player) => ({
        id: player.id,
        name: player.name,
        hp: player.id === playerId ? health.hp : player.hp,
        downed: player.id === playerId ? health.downed : player.downed,
      })),
    );

    hud.setFire(message.fireHp, message.fireMaxHp);
    hud.setSelfHp(health.hp, BASE_MAX_HP, health.downed);
    hud.setEnemyCount(message.enemies.length);
    const localPlayer = message.players.find((player) => player.id === playerId);
    hud.setKills(localPlayer?.kills ?? 0);
    hud.setEnded(message.ended, message.fireHp);
  },
  onShotEvent: (message) => game?.handleShotEvent(message),
  onHitResult: (message) => game?.handleHitResult(message),
  onEnemyContact: (message) => {
    if (game === null) {
      return;
    }
    game.handleEnemyContact(message);
    const health = game.getHealth();
    hud.setSelfHp(health.hp, BASE_MAX_HP, health.downed);
  },
  onError: handleError,
  onPong: handlePong,
  onClose: handleClose,
});

reloadButton.addEventListener('click', () => {
  window.location.reload();
});

hud.setPing(null);

function requestJoin(request: JoinRequest): void {
  if (joined) {
    return;
  }

  pendingJoin = request;
  lobby.setBusy(true);
  connection.connect();
}

function handleWelcome(message: WelcomeMessage): void {
  joined = true;
  pendingJoin = null;
  playerId = message.playerId;

  lobbySection.hidden = true;
  gameSection.hidden = false;
  disconnectOverlay.hidden = true;

  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    active.blur();
  }

  hud.setRoomCode(message.roomCode);
  hud.setStatus('');
  hud.setFire(CAMPSITE.fire.hp, CAMPSITE.fire.hp);
  hud.setSelfHp(BASE_MAX_HP, BASE_MAX_HP, false);
  hud.setEnemyCount(0);
  hud.setKills(0);
  hud.setDash(0);
  hud.setDowned(false);
  hud.setEnded(false, CAMPSITE.fire.hp);
  hud.updateRoster(
    message.roster.map((entry) => ({
      id: entry.id,
      name: entry.displayName,
      hp: BASE_MAX_HP,
      downed: false,
    })),
  );

  const session = new Game(message.playerId, {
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
  });
  session.setRoster(message.roster);
  game = session;
  if (isDebugEnabled(window.location.search)) {
    installDebugHook(session);
  }

  void session.start(playfieldHost).catch((error: unknown) => {
    console.error('Could not start the playfield:', error);
  });

  startTimers();
}

function handleError(message: ErrorMessage): void {
  if (joined) {
    hud.setStatus(message.message);
    return;
  }

  // The server keeps the socket open after a rejected join; start clean next time.
  pendingJoin = null;
  lobby.setBusy(false);
  lobby.showError(message.message);
  connection.close();
}

function handleClose(): void {
  stopTimers();
  removeDebugHook();

  if (joined) {
    joined = false;
    disconnectOverlay.hidden = false;
    reloadButton.focus();
    return;
  }

  if (pendingJoin !== null) {
    pendingJoin = null;
    lobby.setBusy(false);
    lobby.showError('Could not reach the server.');
  }
}

function startTimers(): void {
  stopTimers();
  stateTimer = window.setInterval(sendState, STATE_SEND_INTERVAL_MS);
  pingTimer = window.setInterval(sendPing, PING_INTERVAL_MS);
  sendPing();
}

function stopTimers(): void {
  if (stateTimer !== null) {
    window.clearInterval(stateTimer);
    stateTimer = null;
  }
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
  pingSentAt.clear();
}

function sendState(): void {
  const session = game;
  const id = playerId;
  if (session === null || id === null) {
    return;
  }

  const local = session.getLocalState();
  const health = session.getHealth();
  hud.setSelfHp(health.hp, BASE_MAX_HP, health.downed);
  hud.setDash(session.getDashCooldownMs(performance.now()));
  connection.sendState({
    playerId: id,
    x: local.x,
    y: local.y,
    aim: local.aim,
    vx: local.vx,
    vy: local.vy,
    hp: health.hp,
    downed: health.downed,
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
