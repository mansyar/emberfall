/**
 * The fire's light and the arena vignette (FR-4, GDD §18).
 *
 * The radius is server-owned and arrives through `setRadius`; nothing here
 * derives it. The warm disc is additive so it brightens the ground instead of
 * hiding it, while the edge vignette stays away from the lit area.
 */
import { Container, Graphics } from 'pixi.js';

import {
  COLOR_FIRE_CORE,
  COLOR_FIRE_MID,
  COLOR_NIGHT,
  PLAYFIELD_HEIGHT_PX,
  PLAYFIELD_WIDTH_PX,
} from '../game/constants';

export interface LightVisual {
  readonly container: Container;
  setRadius(radiusPx: number): void;
  destroy(): void;
}

/** A soft edge darkening that never reaches into the fire's light. */
const VIGNETTE_BANDS: readonly number[] = [0.16, 0.1, 0.06, 0.03];
const VIGNETTE_BAND_PX = 24;

const DISC_ALPHA = 0.1;
const RIM_ALPHA = 0.35;

/** The art light: additive warm disc, thin rim, and edge vignette. */
export class ArtLightVisual implements LightVisual {
  readonly container = new Container();

  private readonly disc = new Graphics();
  private readonly rim = new Graphics();
  private readonly vignette = new Graphics();
  private radiusPx = -1;

  constructor(x: number, y: number, arenaWidth: number, arenaHeight: number) {
    this.container.position.set(x, y);
    this.vignette.position.set(-x, -y);
    this.disc.blendMode = 'add';
    this.container.addChild(this.vignette, this.disc, this.rim);
    this.drawVignette(arenaWidth, arenaHeight);
  }

  /** Redraw only when the server radius actually changes. */
  setRadius(radiusPx: number): void {
    const next = Number.isFinite(radiusPx) ? Math.max(0, radiusPx) : 0;
    if (next === this.radiusPx) {
      return;
    }
    this.radiusPx = next;

    this.disc.clear();
    this.rim.clear();
    const visible = next > 0;
    this.disc.visible = visible;
    this.rim.visible = visible;
    if (!visible) {
      return;
    }

    this.disc.circle(0, 0, next).fill({ color: COLOR_FIRE_MID, alpha: DISC_ALPHA });
    this.rim.circle(0, 0, next).stroke({ width: 2, color: COLOR_FIRE_CORE, alpha: RIM_ALPHA });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private drawVignette(width: number, height: number): void {
    this.vignette.clear();
    VIGNETTE_BANDS.forEach((alpha, index) => {
      const inset = index * VIGNETTE_BAND_PX;
      const right = width - inset - VIGNETTE_BAND_PX;
      const bottom = height - inset - VIGNETTE_BAND_PX;
      this.vignette
        .rect(0, inset, width, VIGNETTE_BAND_PX)
        .rect(0, bottom, width, VIGNETTE_BAND_PX)
        .rect(inset, 0, VIGNETTE_BAND_PX, height)
        .rect(right, 0, VIGNETTE_BAND_PX, height)
        .fill({ color: COLOR_NIGHT, alpha });
    });
  }
}

/** The original shape light, kept for `?art=off`. */
export class ShapeLightVisual implements LightVisual {
  readonly container = new Container();

  private readonly disc = new Graphics();
  private radiusPx = -1;

  constructor(x: number, y: number) {
    this.container.position.set(x, y);
    this.container.addChild(this.disc);
  }

  setRadius(radiusPx: number): void {
    if (radiusPx === this.radiusPx) {
      return;
    }
    this.radiusPx = radiusPx;
    this.disc.clear();
    this.disc
      .circle(0, 0, Math.max(0, radiusPx))
      .fill({ color: COLOR_FIRE_MID, alpha: 0.08 })
      .stroke({ width: 1, color: COLOR_FIRE_MID, alpha: 0.4 });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/** Build the art light for an arena; the vignette is sized from the arena. */
export function createLightVisual(
  x: number,
  y: number,
  arenaWidth = PLAYFIELD_WIDTH_PX,
  arenaHeight = PLAYFIELD_HEIGHT_PX,
): LightVisual {
  return new ArtLightVisual(x, y, arenaWidth, arenaHeight);
}
