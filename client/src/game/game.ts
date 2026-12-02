/**
 * The in-room client: Pixi application, local simulation, and remote avatars.
 *
 * Authority stays where the GDD puts it (§16): this client owns its own position
 * and sends it at 20 Hz; remote positions come from interpolated snapshots.
 */
import type { RosterEntry, SnapshotMessage } from '@emberfall/shared';
import { Application, Container } from 'pixi.js';

import { createPlayfieldBackground, PlayerVisual } from '../render/playfield';
import { PLAYFIELD_HEIGHT_PX, PLAYFIELD_WIDTH_PX } from './constants';
import { KeyboardInput } from './input';
import { SnapshotTimeline } from './interpolation';
import { stepMovement, type MovementState } from './movement';
import { playerColor } from './player-color';

export interface LocalState {
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  readonly vx: number;
  readonly vy: number;
}

function centeredState(): MovementState {
  return {
    x: PLAYFIELD_WIDTH_PX / 2,
    y: PLAYFIELD_HEIGHT_PX / 2,
    vx: 0,
    vy: 0,
  };
}

export class Game {
  private readonly localPlayerId: string;
  private readonly input = new KeyboardInput(window);
  private readonly timeline = new SnapshotTimeline();
  private readonly visuals = new Map<string, PlayerVisual>();
  private readonly backgroundLayer = new Container();
  private readonly playerLayer = new Container();

  private app: Application | undefined;
  private localState: MovementState = centeredState();
  private aimRad = 0;
  private pointer: { x: number; y: number } | null = null;

  constructor(localPlayerId: string) {
    this.localPlayerId = localPlayerId;
  }

  async start(host: HTMLElement): Promise<void> {
    if (this.app !== undefined) {
      return;
    }

    const app = new Application();
    await app.init({
      width: PLAYFIELD_WIDTH_PX,
      height: PLAYFIELD_HEIGHT_PX,
      antialias: true,
    });

    this.backgroundLayer.addChild(createPlayfieldBackground());
    app.stage.addChild(this.backgroundLayer, this.playerLayer);
    app.canvas.classList.add('playfield-canvas');
    host.append(app.canvas);

    this.app = app;
    app.canvas.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('resize', this.handleResize);
    this.handleResize();

    app.ticker.add(this.handleTick);
  }

  /** Replaces the roster, keeping existing avatars so colors never flicker. */
  setRoster(roster: readonly RosterEntry[]): void {
    const present = new Set<string>();
    for (const entry of roster) {
      present.add(entry.id);
      const visual = this.ensureVisual(entry.id, entry.displayName);
      if (entry.id === this.localPlayerId) {
        visual.setPosition(this.localState.x, this.localState.y);
        visual.setAim(this.aimRad);
      }
    }

    for (const [id, visual] of this.visuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      this.visuals.delete(id);
    }
  }

  pushSnapshot(message: SnapshotMessage): void {
    this.timeline.push({
      tick: message.tick,
      receivedAtMs: performance.now(),
      players: message.players,
    });
  }

  getLocalState(): LocalState {
    return {
      x: this.localState.x,
      y: this.localState.y,
      aim: this.aimRad,
      vx: this.localState.vx,
      vy: this.localState.vy,
    };
  }

  private ensureVisual(id: string, name: string): PlayerVisual {
    const existing = this.visuals.get(id);
    if (existing !== undefined) {
      existing.setName(name);
      return existing;
    }

    const visual = new PlayerVisual(name, playerColor(id));
    this.visuals.set(id, visual);
    this.playerLayer.addChild(visual.container);
    return visual;
  }

  private update(deltaMS: number): void {
    this.localState = stepMovement(this.localState, this.input.read(), deltaMS);

    if (this.pointer !== null) {
      const dx = this.pointer.x - this.localState.x;
      const dy = this.pointer.y - this.localState.y;
      if (dx !== 0 || dy !== 0) {
        this.aimRad = Math.atan2(dy, dx);
      }
    }

    const localVisual = this.visuals.get(this.localPlayerId);
    if (localVisual !== undefined) {
      localVisual.setPosition(this.localState.x, this.localState.y);
      localVisual.setAim(this.aimRad);
    }

    for (const player of this.timeline.sample(performance.now(), this.localPlayerId)) {
      const visual = this.ensureVisual(player.id, player.name);
      visual.setPosition(player.x, player.y);
      visual.setAim(player.aim);
    }
  }

  private readonly handleTick = (): void => {
    if (this.app === undefined) {
      return;
    }
    this.update(this.app.ticker.deltaMS);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const canvas = this.app?.canvas;
    if (canvas === undefined) {
      return;
    }

    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }

    this.pointer = {
      x: ((event.clientX - rect.left) / rect.width) * PLAYFIELD_WIDTH_PX,
      y: ((event.clientY - rect.top) / rect.height) * PLAYFIELD_HEIGHT_PX,
    };
  };

  /** Integer scale keeps the pixel grid crisp; CSS owns the actual size. */
  private readonly handleResize = (): void => {
    const fit = Math.min(
      window.innerWidth / PLAYFIELD_WIDTH_PX,
      window.innerHeight / PLAYFIELD_HEIGHT_PX,
    );
    const scale = Math.max(1, Math.floor(fit));
    document.documentElement.style.setProperty('--playfield-scale', String(scale));
  };
}
