import {
  NIGHT_PHASE,
  type RecordsResponseMessage,
  type RecordsRun,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@emberfall/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  createApp,
  type AppDebug,
  type AppHandle,
  type AppHost,
  type AudioView,
  type ConnectionView,
  type DawnView,
  type ElementLookup,
  type GameFactoryArgs,
  type GameView,
  type HudView,
  type LobbyView,
  type VictoryView,
} from '../../client/src/app';
import { PING_INTERVAL_MS, STATE_SEND_INTERVAL_MS } from '../../client/src/game/constants';
import type { ConnectionHandlers } from '../../client/src/net/connection';
import type { EscMenuCallbacks } from '../../client/src/ui/menu';

/** Minimal DOM node: the composition root only reads fields and listeners. */
class FakeElement {
  hidden = false;
  disabled = false;
  value = '';
  textContent: string | null = null;
  focusCalls = 0;

  private readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    let bucket = this.listeners.get(type);
    if (bucket === undefined) {
      bucket = new Set();
      this.listeners.set(type, bucket);
    }
    bucket.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  fire(type: string): void {
    for (const listener of Array.from(this.listeners.get(type) ?? [])) {
      listener();
    }
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  focus(): void {
    this.focusCalls += 1;
  }
}

class FakeHost implements AppHost {
  search = '';
  activeElement: unknown = null;
  reloadCalls = 0;
  readonly live = new Map<number, { readonly handler: () => void; readonly ms: number }>();
  readonly cleared: number[] = [];
  private nextId = 1;

  reload(): void {
    this.reloadCalls += 1;
  }

  setInterval(handler: () => void, ms: number): number {
    const id = this.nextId;
    this.nextId += 1;
    this.live.set(id, { handler, ms });
    return id;
  }

  clearInterval(id: number): void {
    this.live.delete(id);
    this.cleared.push(id);
  }
}

/** Socket surface used by the wiring; call assertions use vitest spies. */
class FakeConnection {
  handlers: ConnectionHandlers | null = null;
  isOpen = true;
  readonly connect = vi.fn();
  readonly close = vi.fn();
  readonly sendJoin = vi.fn();
  readonly sendState = vi.fn();
  readonly sendPick = vi.fn();
  readonly sendReady = vi.fn();
  readonly sendShot = vi.fn();
  readonly sendHit = vi.fn();
  readonly sendRevive = vi.fn();
  readonly sendHelpPing = vi.fn();
  readonly sendStoke = vi.fn();
  readonly sendPing = vi.fn();
  readonly sendRestart = vi.fn();
  readonly sendPause = vi.fn();
  readonly sendLeave = vi.fn();
  readonly sendDevCommand = vi.fn();
  readonly sendRecordsRequest = vi.fn();
  readonly sendClearStats = vi.fn();
}

/** Fakes implement only the methods `createApp` calls; casts bridge the rest. */
function makeViews() {
  return {
    hud: {
      setAmmo: vi.fn(),
      setWeapon: vi.fn(),
      updateRoster: vi.fn(),
      setFire: vi.fn(),
      setBoss: vi.fn(),
      setNight: vi.fn(),
      setSelfHp: vi.fn(),
      setDownedState: vi.fn(),
      setRevivePrompt: vi.fn(),
      setEnemyCount: vi.fn(),
      setKills: vi.fn(),
      setEmbers: vi.fn(),
      setPing: vi.fn(),
      setEnded: vi.fn(),
      setDowned: vi.fn(),
      setToast: vi.fn(),
      setDash: vi.fn(),
      setStokeGauge: vi.fn(),
      setStokePrompt: vi.fn(),
      setRoomCode: vi.fn(),
      setPreset: vi.fn(),
      setStatus: vi.fn(),
    },
    lobby: { setBusy: vi.fn(), showError: vi.fn(), clearError: vi.fn() },
    dawn: {
      showOffer: vi.fn(),
      enableReady: vi.fn(),
      hide: vi.fn(),
      showWaiting: vi.fn(),
      setTimer: vi.fn(),
    },
    victory: { show: vi.fn(), hide: vi.fn() },
    menu: { show: vi.fn(), hide: vi.fn() },
  };
}

function makeAudio() {
  return {
    bindLifecycle: vi.fn(),
    playCue: vi.fn(),
    playWeaponFire: vi.fn(),
    playPing: vi.fn(),
    updateMix: vi.fn(),
    resetForRun: vi.fn(),
    resetToLobby: vi.fn(),
    getAudioState: vi.fn(() => ({})),
    dispose: vi.fn(),
    getSettings: vi.fn(() => ({
      master: 0.8,
      music: 0.55,
      sfx: 0.85,
      ambience: 0.65,
      muted: false,
    })),
    setVolume: vi.fn(),
    toggleMute: vi.fn(),
    subscribe: vi.fn(() => () => undefined),
    unlock: vi.fn(),
  };
}

function makeGame() {
  let phase: number = NIGHT_PHASE.night;
  return {
    args: null as GameFactoryArgs | null,
    setPhase(next: number): void {
      phase = next;
    },
    stats: { weaponId: 1 },
    start: vi.fn(() => Promise.resolve()),
    destroy: vi.fn(),
    resetRun: vi.fn(),
    setRoster: vi.fn(),
    pushSnapshot: vi.fn(),
    getAmmoStatus: vi.fn(() => undefined),
    getHealth: vi.fn(() => ({ hp: 100, downed: false, shield: 0 })),
    getNight: vi.fn(() => ({ night: 1, phase, remainingMs: 12_000 })),
    getMaxHp: vi.fn(() => 100),
    getReviveState: vi.fn(() => ({
      bleedoutMs: 0,
      spectating: false,
      targetId: null,
      channeling: false,
      durationMs: 0,
      progressMs: 0,
    })),
    handleShotEvent: vi.fn(),
    handleChainArc: vi.fn(),
    handleHitResult: vi.fn(),
    handleEnemyContact: vi.fn(),
    pushBossAttack: vi.fn(),
    applyLoadout: vi.fn(),
    applyRevive: vi.fn(),
    applyReviverShield: vi.fn(),
    getPlayerName: vi.fn(() => 'Ally'),
    handleBellPulse: vi.fn(),
    showHelpPing: vi.fn(),
    showFlareBurst: vi.fn(),
    showReviveBurst: vi.fn(),
    getStokeState: vi.fn(() => ({ charge: 0, charging: false })),
    getStokeEligible: vi.fn(() => false),
    getLocalState: vi.fn(() => ({ x: 0, y: 0, aim: 0, vx: 0, vy: 0 })),
    getDashCooldownMs: vi.fn(() => 0),
    debugSetInvulnerable: vi.fn(),
  };
}

function welcome(): WelcomeMessage {
  return {
    type: 'welcome',
    playerId: 'p1',
    roomCode: 'EMBER',
    roster: [{ id: 'p1', displayName: 'Runner' }],
  };
}

function snapshot(): SnapshotMessage {
  return {
    type: 'snapshot',
    tick: 1,
    serverTimeMs: 1_000,
    roomCode: 'EMBER',
    night: 1,
    phase: NIGHT_PHASE.night,
    remainingMs: 12_000,
    lightRadius: 200,
    flareCharge: 0,
    fireHp: 60,
    fireMaxHp: 60,
    ended: false,
    players: [
      {
        id: 'p1',
        name: 'Runner',
        x: 0,
        y: 0,
        aim: 0,
        hp: 100,
        downed: false,
        kills: 3,
        embers: 1,
        tag: 0,
        bleedoutMs: 0,
        revives: 1,
        weaponId: 1,
        shield: 0,
      },
    ],
    embers: [],
    enemies: [],
    projectiles: [],
    boss: null,
  };
}

interface Fixture {
  readonly app: AppHandle;
  readonly host: FakeHost;
  readonly connection: FakeConnection;
  readonly views: ReturnType<typeof makeViews>;
  readonly audio: ReturnType<typeof makeAudio>;
  readonly game: ReturnType<typeof makeGame>;
  readonly elements: Map<string, FakeElement>;
  readonly menuCallbacks: { current: EscMenuCallbacks | null };
}

function createFixture(): Fixture {
  const elements = new Map<string, FakeElement>();
  const lookup: ElementLookup = <T extends Element>(selector: string): T | null => {
    let element = elements.get(selector);
    if (element === undefined) {
      element = new FakeElement();
      elements.set(selector, element);
    }
    return element as unknown as T;
  };

  const host = new FakeHost();
  const connection = new FakeConnection();
  const views = makeViews();
  const audio = makeAudio();
  const game = makeGame();
  const menuCallbacks: { current: EscMenuCallbacks | null } = { current: null };
  const debug: AppDebug = { install: vi.fn(), remove: vi.fn() };

  const app = createApp({
    lookup,
    host,
    connectionFactory: (handlers) => {
      connection.handlers = handlers;
      return connection as unknown as ConnectionView;
    },
    gameFactory: (args) => {
      game.args = args;
      return game as unknown as GameView;
    },
    audioFactory: () => audio as unknown as AudioView,
    debug,
    hudFactory: () => views.hud as unknown as HudView,
    lobbyFactory: () => views.lobby as unknown as LobbyView,
    dawnFactory: () => views.dawn as unknown as DawnView,
    victoryFactory: () => views.victory as unknown as VictoryView,
    menuFactory: (_elements, callbacks) => {
      menuCallbacks.current = callbacks;
      return views.menu as unknown as { show(paused: boolean): void; hide(): void };
    },
  });

  return { app, host, connection, views, audio, game, elements, menuCallbacks };
}

/**
 * Dispatchable stand-in for the global window, installed so the real settings
 * panels register their capture listeners where a test can press keys.
 */
class FakeCaptureWindow {
  private readonly listeners = new Map<string, Set<(event: FakeCaptureKeyEvent) => void>>();

  addEventListener(type: string, listener: (event: FakeCaptureKeyEvent) => void): void {
    let bucket = this.listeners.get(type);
    if (bucket === undefined) {
      bucket = new Set();
      this.listeners.set(type, bucket);
    }
    bucket.add(listener);
  }

  removeEventListener(type: string, listener: (event: FakeCaptureKeyEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  /** Dispatch a keydown; returns the event so tests can assert capture handling. */
  press(key: string): FakeCaptureKeyEvent {
    const event: FakeCaptureKeyEvent = {
      key,
      repeat: false,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault(): void {
        this.defaultPrevented = true;
      },
      stopPropagation(): void {
        this.propagationStopped = true;
      },
    };
    for (const listener of Array.from(this.listeners.get('keydown') ?? [])) {
      listener(event);
    }
    return event;
  }
}

interface FakeCaptureKeyEvent {
  readonly key: string;
  readonly repeat: boolean;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

function installFakeWindow(): {
  readonly window: FakeCaptureWindow;
  readonly restore: () => void;
} {
  const fake = new FakeCaptureWindow();
  const host = globalThis as { window?: unknown };
  host.window = fake;
  return {
    window: fake,
    restore(): void {
      delete host.window;
    },
  };
}

/** Snapshot with the given roster and pause flag (server dev-pause shape). */
function snapshotWithPlayers(playerIds: readonly string[], paused: boolean): SnapshotMessage {
  const base = snapshot();
  const first = base.players[0];
  if (first === undefined) {
    throw new Error('snapshot fixture needs a player');
  }
  return {
    ...base,
    paused,
    players: playerIds.map((id) => ({ ...first, id, name: id })),
  };
}

describe('createApp', () => {
  it('imports in a node environment without touching the document', () => {
    expect(typeof createApp).toBe('function');
    expect(globalThis.document).toBeUndefined();
  });

  it('connects at startup so lobby records fetches can send before joining', () => {
    const fixture = createFixture();
    expect(fixture.connection.connect).toHaveBeenCalledTimes(1);
  });

  it('joins, sends the pending join on open, and arms timers on welcome', () => {
    const fixture = createFixture();
    const { app, host, connection, views, game, audio } = fixture;

    // A bootstrap start is inert: the welcome is what arms the send loop.
    app.start();
    expect(host.live.size).toBe(0);

    app.join({ displayName: 'Runner', roomCode: 'EMBER' });
    expect(views.lobby.setBusy).toHaveBeenCalledWith(true);
    // Once at startup (lobby records) and once from requestJoin; the real
    // connection no-ops while a socket exists.
    expect(connection.connect).toHaveBeenCalledTimes(2);
    // The already-open startup socket flushes the pending join immediately
    // rather than waiting for an onOpen that will never fire again.
    expect(connection.sendJoin).toHaveBeenCalledTimes(1);

    connection.handlers?.onOpen();
    expect(connection.sendJoin).toHaveBeenCalledWith(
      'Runner',
      'EMBER',
      undefined,
      undefined,
      undefined,
      expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
    );

    connection.handlers?.onWelcome(welcome());
    expect(game.args?.playerId).toBe('p1');
    expect(views.hud.setRoomCode).toHaveBeenCalledWith('EMBER');
    expect(views.hud.updateRoster).toHaveBeenCalled();
    expect(audio.resetForRun).toHaveBeenCalledTimes(1);
    expect([...host.live.values()].map((entry) => entry.ms)).toEqual([
      STATE_SEND_INTERVAL_MS,
      PING_INTERVAL_MS,
    ]);
    expect(connection.sendPing).toHaveBeenCalledTimes(1);

    app.stop();
    expect(host.live.size).toBe(0);
    expect(host.cleared).toHaveLength(2);

    app.start();
    expect(host.live.size).toBe(2);

    app.dispose();
    expect(host.live.size).toBe(0);
    expect(connection.close).toHaveBeenCalledTimes(1);
    expect(game.destroy).toHaveBeenCalledTimes(1);
    expect(audio.dispose).toHaveBeenCalledTimes(1);
  });

  it('routes an authoritative snapshot phase to the end overlays', () => {
    const fixture = createFixture();
    const { connection, views, game } = fixture;

    connection.handlers?.onWelcome(welcome());
    game.setPhase(NIGHT_PHASE.victory);
    connection.handlers?.onSnapshot(snapshot());

    expect(game.pushSnapshot).toHaveBeenCalledTimes(1);
    expect(views.dawn.hide).toHaveBeenCalled();
    expect(views.hud.setEnded).toHaveBeenCalledWith(false, 60);
    expect(views.victory.show).toHaveBeenCalledWith({
      night: 1,
      kills: 3,
      revives: 1,
      embers: 1,
      seed: 'EMBER',
    });
  });

  it('calls out a first victory on the first run when the summary-mount response adopts a derived baseline', () => {
    const fixture = createFixture();
    const { connection, views, game } = fixture;

    // Welcome arrives with NO prior records response (panel never opened):
    // captureRunStartBests snapshots a null baseline.
    connection.handlers?.onWelcome(welcome());
    game.setPhase(NIGHT_PHASE.victory);
    connection.handlers?.onSnapshot({ ...snapshot(), runId: 'run-42' });

    // No callout yet: the pre-run baseline was null.
    expect(views.victory.show).toHaveBeenLastCalledWith({
      night: 1,
      kills: 3,
      revives: 1,
      embers: 1,
      seed: 'EMBER',
    });

    // The summary-mount response already contains this run's row with zeroed
    // prior bests; the baseline is derived excluding run-42, so refinement
    // shows the callout.
    const finishedRun: RecordsRun = {
      runId: 'run-42',
      endedAt: '2026-12-10T01:00:00.000Z',
      outcome: 'victory',
      difficulty: 'ember',
      arena: 'campsite',
      nightsReached: 1,
      durationS: 42,
      seed: 'EMBER',
      kills: 3,
      revives: 1,
      damage: 0,
      downs: 0,
    };
    const response: RecordsResponseMessage = {
      type: 'recordsResponse',
      runs: [finishedRun],
      bests: { bestNight: 1, mostRevives: 1, fastestVictoryS: 42, totalRuns: 1 },
    };
    connection.handlers!.onRecordsResponse!(response);

    // The fixture run finished on night 1 with no prior rows, so both the
    // best-night and first-victory lines are correct; assert containment.
    expect(views.victory.show).toHaveBeenLastCalledWith(
      expect.objectContaining({
        callouts: expect.arrayContaining(['First victory!', 'New best night: 1']),
      }),
    );
  });

  it('adopts the response bests as the baseline when the response predates this run', () => {
    const fixture = createFixture();
    const { connection, views, game } = fixture;

    connection.handlers?.onWelcome(welcome());
    // A records response arrives before any snapshot carries a run id; the
    // baseline must adopt its bests verbatim (no current run to exclude).
    const response: RecordsResponseMessage = {
      type: 'recordsResponse',
      runs: [],
      bests: { bestNight: 10, mostRevives: 2, fastestVictoryS: null, totalRuns: 3 },
    };
    connection.handlers!.onRecordsResponse!(response);

    game.setPhase(NIGHT_PHASE.victory);
    connection.handlers?.onSnapshot({ ...snapshot(), runId: 'run-77' });

    expect(views.victory.show).toHaveBeenLastCalledWith(
      expect.objectContaining({ callouts: ['First victory!'] }),
    );
  });

  it('shows the waiting dawn card on a dawn phase', () => {
    const fixture = createFixture();
    const { connection, views, game } = fixture;

    connection.handlers?.onWelcome(welcome());
    game.setPhase(NIGHT_PHASE.dawn);
    connection.handlers?.onSnapshot(snapshot());

    expect(views.victory.hide).toHaveBeenCalled();
    expect(views.dawn.showWaiting).toHaveBeenCalledTimes(1);
    expect(views.dawn.setTimer).toHaveBeenCalledWith(12_000);
  });

  it('does not force the Esc menu open for a co-op dev pause, but a solo pause still shows it', () => {
    const fixture = createFixture();
    const { connection, views } = fixture;
    connection.handlers?.onWelcome(welcome());

    views.menu.show.mockClear();
    views.menu.hide.mockClear();
    connection.handlers?.onSnapshot(snapshotWithPlayers(['p1', 'p2'], true));
    expect(views.menu.show).not.toHaveBeenCalled();
    expect(views.menu.hide).toHaveBeenCalled();

    connection.handlers?.onSnapshot(snapshotWithPlayers(['p1'], true));
    expect(views.menu.show).toHaveBeenCalledWith(true);
  });

  it('lets Resume close the Esc menu during a co-op dev pause', () => {
    const fixture = createFixture();
    const { connection, views, game } = fixture;
    connection.handlers?.onWelcome(welcome());
    connection.handlers?.onSnapshot(snapshotWithPlayers(['p1', 'p2'], false));

    game.args?.callbacks.onEscape?.();
    expect(views.menu.show).toHaveBeenCalledWith(false);

    connection.handlers?.onSnapshot(snapshotWithPlayers(['p1', 'p2'], true));

    views.menu.show.mockClear();
    views.menu.hide.mockClear();
    fixture.menuCallbacks.current?.onResume();
    expect(connection.sendPause).toHaveBeenCalledWith(false);
    expect(views.menu.show).not.toHaveBeenCalled();
    expect(views.menu.hide).toHaveBeenCalled();
  });

  it('opens the Esc menu on Esc during a co-op dev pause without sending pause', () => {
    const fixture = createFixture();
    const { connection, views, game } = fixture;
    connection.handlers?.onWelcome(welcome());
    connection.handlers?.onSnapshot(snapshotWithPlayers(['p1', 'p2'], true));

    views.menu.show.mockClear();
    views.menu.hide.mockClear();
    connection.sendPause.mockClear();
    game.args?.callbacks.onEscape?.();
    expect(views.menu.show).toHaveBeenCalledWith(true);
    expect(connection.sendPause).not.toHaveBeenCalled();
  });

  it('disarms an armed Esc-menu settings capture when Resume hides the menu', () => {
    const installed = installFakeWindow();
    try {
      const fixture = createFixture();
      const { app, connection, views, elements, game } = fixture;
      connection.handlers?.onWelcome(welcome());

      game.args?.callbacks.onEscape?.();
      expect(views.menu.show).toHaveBeenCalled();

      const button = elements.get('#esc-settings-bind-moveUp');
      expect(button).toBeDefined();
      button?.fire('click');
      expect(button?.textContent).not.toBe('W, ↑');

      fixture.menuCallbacks.current?.onResume();
      expect(views.menu.hide).toHaveBeenCalled();

      const event = installed.window.press('i');
      expect(event.defaultPrevented).toBe(false);
      expect(event.propagationStopped).toBe(false);
      expect(button?.textContent).toBe('W, ↑');

      app.dispose();
    } finally {
      installed.restore();
    }
  });

  it('disarms an armed lobby settings capture when a welcome starts the game', () => {
    const installed = installFakeWindow();
    try {
      const fixture = createFixture();
      const { app, connection, elements } = fixture;

      const button = elements.get('#lobby-settings-bind-moveUp');
      expect(button).toBeDefined();
      button?.fire('click');
      expect(button?.textContent).not.toBe('W, ↑');

      connection.handlers?.onWelcome(welcome());

      const event = installed.window.press('i');
      expect(event.defaultPrevented).toBe(false);
      expect(event.propagationStopped).toBe(false);
      expect(button?.textContent).toBe('W, ↑');

      app.dispose();
    } finally {
      installed.restore();
    }
  });
});
