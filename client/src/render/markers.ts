/**
 * World-anchored Help ping for downed players (FR-8). A ring and a text label,
 * never a texture, so it renders the same with art on and `?art=off`.
 */
import { Container, Graphics, Text } from 'pixi.js';

import { COLOR_COLD_HIGHLIGHT, COLOR_FIRE_MID, COLOR_TEXT } from '../game/constants';

const RING_RADIUS_PX = 14;
/** Shared Warmth aura radius (FR-10), kept in sync with `AURA_RADIUS_PX`. */
export const AURA_MARKER_RADIUS_PX = 80;
const AURA_DASH_COUNT = 12;
const AURA_SNAP_PX = 2;

/** Pixel-snapped dash endpoints on the 80 px aura circle; pure geometry. */
export function auraDashSegments(
  radiusPx = AURA_MARKER_RADIUS_PX,
  count = AURA_DASH_COUNT,
): ReadonlyArray<readonly [{ x: number; y: number }, { x: number; y: number }]> {
  const dashes: Array<[{ x: number; y: number }, { x: number; y: number }]> = [];
  const total = Math.max(2, Math.round(count));
  const snap = (value: number): number => Math.round(value / AURA_SNAP_PX) * AURA_SNAP_PX;
  for (let index = 0; index < total; index += 1) {
    const start = (index * 2 * Math.PI) / total;
    const end = start + (2 * Math.PI) / total / 2;
    dashes.push([
      { x: snap(Math.cos(start) * radiusPx), y: snap(Math.sin(start) * radiusPx) },
      { x: snap(Math.cos(end) * radiusPx), y: snap(Math.sin(end) * radiusPx) },
    ]);
  }
  return dashes;
}

export interface AuraRingMarker {
  readonly container: Container;
  destroy(): void;
}

/** Subtle static dashed ring marking the 80 px Shared Warmth heal radius. */
export function createAuraRingMarker(): AuraRingMarker {
  const container = new Container();
  const ring = new Graphics();
  for (const [start, end] of auraDashSegments()) {
    ring.moveTo(start.x, start.y).lineTo(end.x, end.y);
  }
  ring.stroke({ width: 2, color: COLOR_FIRE_MID, alpha: 0.5 });
  container.addChild(ring);
  return {
    container,
    destroy(): void {
      container.destroy({ children: true });
    },
  };
}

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
