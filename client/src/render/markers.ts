/**
 * World-anchored Help ping for downed players (FR-8). A ring and a text label,
 * never a texture, so it renders the same with art on and `?art=off`.
 */
import { Container, Graphics, Text } from 'pixi.js';

import { COLOR_COLD_HIGHLIGHT, COLOR_TEXT } from '../game/constants';

const RING_RADIUS_PX = 14;

export interface HelpPingMarker {
  readonly container: Container;
  /** 1 the moment it appears, fading to 0 at the end of the TTL. */
  setProgress(ratio: number): void;
  destroy(): void;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

export function createHelpPingMarker(reducedMotion: boolean): HelpPingMarker {
  const container = new Container();

  const ring = new Graphics();
  ring.circle(0, 0, RING_RADIUS_PX).stroke({ width: 2, color: COLOR_COLD_HIGHLIGHT });

  const label = new Text({
    text: 'Help!',
    style: {
      fontFamily: 'Kenpixel',
      fontSize: 12,
      fill: COLOR_TEXT,
      align: 'center',
    },
  });
  label.anchor.set(0.5, 1);
  label.position.set(0, -RING_RADIUS_PX - 4);

  container.addChild(ring, label);

  return {
    container,
    setProgress(ratio: number): void {
      const clamped = clamp01(ratio);
      container.alpha = clamped;
      const pulse = reducedMotion ? 1 : 1 + 0.08 * Math.sin(performance.now() / 160);
      container.scale.set(pulse);
    },
    destroy(): void {
      container.destroy({ children: true });
    },
  };
}
