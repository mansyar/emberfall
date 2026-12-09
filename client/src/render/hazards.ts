/**
 * Hazard telegraph rendering (FR-9 / AC-6): shape + motion, never color
 * alone. Each snapshot hazard entry becomes a ground-layer `Graphics` redrawn
 * every frame from pure draw parameters, so the telegraphs stay readable at
 * four-player density:
 *
 * - debris telegraph: dashed-feel outer circle plus an inner ring that
 *   shrinks toward impact (with radial ticks), pulsing as it closes;
 * - thin-ice crack: pale sheet circle with crack lines that grow outward;
 * - thin-ice open: a dark hole with a pale rim and short crack remnants.
 *
 * The pure parameter helpers are unit-testable without Pixi; the `Graphics`
 * class only consumes them.
 */
import { clamp, type SnapshotHazard } from '@emberfall/shared';
import { Container, Graphics } from 'pixi.js';

import {
  COLOR_COLD_HIGHLIGHT,
  COLOR_COOL_MID,
  COLOR_FIRE_CORE,
  COLOR_NIGHT,
  COLOR_TEXT,
} from '../game/constants';
import { DEBRIS_TELEGRAPH_MS, THIN_ICE_CRACK_MS, THIN_ICE_OPEN_MS } from '../game/hazards';

export interface HazardDrawParams {
  readonly kind: SnapshotHazard['kind'];
  readonly phase: SnapshotHazard['phase'];
  readonly xPx: number;
  readonly yPx: number;
  readonly radiusPx: number;
  /** Overall alpha of the primary shape, 0..1. */
  readonly alpha: number;
  /** Debris telegraph: shrinking inner-ring radius; otherwise 0. */
  readonly ringRadiusPx: number;
  /** Thin-ice crack growth, 0..1 (1 once open). Debris: 0. */
  readonly crackFraction: number;
  /** Thin-ice crack line count; grows with the crack fraction. Debris: 0. */
  readonly crackLineCount: number;
  readonly isOpen: boolean;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
}

/** Fraction of the telegraph still remaining, 1 (just started) down to 0. */
export function phaseRemainingFraction(phaseRemainingMs: number, totalMs: number): number {
  if (!Number.isFinite(totalMs) || totalMs <= 0) {
    return 0;
  }
  return clamp01(phaseRemainingMs / totalMs);
}

/**
 * Debris inner-ring radius: starts at the hazard radius and shrinks to
 * 35% of it at impact, so the closing motion reads even without color.
 */
export function debrisRingRadiusPx(radiusPx: number, phaseRemainingMs: number): number {
  const remaining = phaseRemainingFraction(phaseRemainingMs, DEBRIS_TELEGRAPH_MS);
  const ringFraction = 0.35 + 0.65 * remaining;
  return Math.max(0, radiusPx) * ringFraction;
}

/** Thin-ice crack growth: 0 just after cracking starts, 1 when it opens. */
export function thinIceCrackFraction(phaseRemainingMs: number): number {
  return 1 - phaseRemainingFraction(phaseRemainingMs, THIN_ICE_CRACK_MS);
}

/** Crack lines appear as the crack grows: 2 early, up to 6 near open. */
export function thinIceCrackLineCount(phaseRemainingMs: number): number {
  return 2 + Math.floor(thinIceCrackFraction(phaseRemainingMs) * 5);
}

/** Pure draw parameters for one snapshot hazard; no Pixi involved. */
export function hazardDrawParams(hazard: SnapshotHazard): HazardDrawParams {
  const base = {
    kind: hazard.kind,
    phase: hazard.phase,
    xPx: hazard.xPx,
    yPx: hazard.yPx,
    radiusPx: Math.max(0, hazard.radiusPx),
  };

  if (hazard.kind === 'debris') {
    const remaining = phaseRemainingFraction(hazard.phaseRemainingMs, DEBRIS_TELEGRAPH_MS);
    return {
      ...base,
      // Pulses harder as impact nears; the shrinking ring carries the motion.
      alpha: 0.55 + 0.45 * (1 - remaining),
      ringRadiusPx: debrisRingRadiusPx(hazard.radiusPx, hazard.phaseRemainingMs),
      crackFraction: 0,
      crackLineCount: 0,
      isOpen: false,
    };
  }

  if (hazard.phase === 'open') {
    const remaining = phaseRemainingFraction(hazard.phaseRemainingMs, THIN_ICE_OPEN_MS);
    return {
      ...base,
      alpha: 0.7 + 0.3 * remaining,
      ringRadiusPx: 0,
      crackFraction: 1,
      crackLineCount: 6,
      isOpen: true,
    };
  }

  // Thin-ice crack (and any pre-crack telegraph the wire may carry).
  const crackFraction =
    hazard.phase === 'crack' ? thinIceCrackFraction(hazard.phaseRemainingMs) : 0;
  return {
    ...base,
    alpha: 0.5 + 0.3 * crackFraction,
    ringRadiusPx: 0,
    crackFraction,
    crackLineCount: hazard.phase === 'crack' ? thinIceCrackLineCount(hazard.phaseRemainingMs) : 2,
    isOpen: false,
  };
}

/** Deterministic crack directions (radians), spread so lines never coincide. */
const CRACK_ANGLES_RAD = [0.4, 1.7, 2.9, 4.1, 5.3, 0.9] as const;

const DEBRIS_TICK_COUNT = 8;

function drawDebris(graphics: Graphics, params: HazardDrawParams): void {
  const { radiusPx, ringRadiusPx, alpha } = params;
  graphics.circle(0, 0, radiusPx).fill({ color: COLOR_COOL_MID, alpha: 0.18 * alpha });
  graphics.circle(0, 0, radiusPx).stroke({ width: 2, color: COLOR_FIRE_CORE, alpha });
  if (ringRadiusPx > 0) {
    graphics.circle(0, 0, ringRadiusPx).stroke({ width: 3, color: COLOR_FIRE_CORE, alpha });
  }
  // Radial ticks on the outer circle: a shape cue that survives grayscale.
  for (let index = 0; index < DEBRIS_TICK_COUNT; index += 1) {
    const angle = (index / DEBRIS_TICK_COUNT) * Math.PI * 2;
    const inner = radiusPx * 0.78;
    graphics.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    graphics.lineTo(Math.cos(angle) * radiusPx, Math.sin(angle) * radiusPx);
  }
  graphics.stroke({ width: 2, color: COLOR_FIRE_CORE, alpha });
  graphics.circle(0, 0, 3).fill({ color: COLOR_FIRE_CORE, alpha });
}

function drawThinIceCrack(graphics: Graphics, params: HazardDrawParams): void {
  const { radiusPx, alpha, crackFraction, crackLineCount } = params;
  graphics.circle(0, 0, radiusPx).fill({ color: COLOR_COLD_HIGHLIGHT, alpha: 0.16 * alpha });
  graphics.circle(0, 0, radiusPx).stroke({ width: 1.5, color: COLOR_COLD_HIGHLIGHT, alpha });
  graphics.moveTo(-radiusPx * 0.6, 0);
  graphics.lineTo(radiusPx * 0.6, 0);
  graphics.moveTo(0, -radiusPx * 0.6);
  graphics.lineTo(0, radiusPx * 0.6);
  graphics.stroke({ width: 1, color: COLOR_COLD_HIGHLIGHT, alpha: alpha * 0.5 });

  const lengthPx = Math.max(2, radiusPx * (0.15 + 0.85 * crackFraction));
  for (let index = 0; index < Math.min(crackLineCount, CRACK_ANGLES_RAD.length); index += 1) {
    const angle = CRACK_ANGLES_RAD[index] ?? 0;
    const midAngle = angle + 0.35;
    graphics.moveTo(0, 0);
    graphics.lineTo(Math.cos(angle) * lengthPx * 0.55, Math.sin(angle) * lengthPx * 0.55);
    graphics.lineTo(Math.cos(midAngle) * lengthPx, Math.sin(midAngle) * lengthPx);
  }
  graphics.stroke({ width: 2, color: COLOR_TEXT, alpha: Math.min(1, alpha + 0.2) });
}

function drawThinIceOpen(graphics: Graphics, params: HazardDrawParams): void {
  const { radiusPx, alpha } = params;
  // Dark hole with a pale jagged rim plus short crack remnants pointing in.
  graphics.circle(0, 0, radiusPx).fill({ color: COLOR_NIGHT, alpha: 0.88 });
  graphics.circle(0, 0, radiusPx).stroke({ width: 3, color: COLOR_COLD_HIGHLIGHT, alpha });
  for (let index = 0; index < CRACK_ANGLES_RAD.length; index += 1) {
    const angle = CRACK_ANGLES_RAD[index] ?? 0;
    const inner = radiusPx * 0.55;
    graphics.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    graphics.lineTo(Math.cos(angle) * radiusPx * 0.92, Math.sin(angle) * radiusPx * 0.92);
  }
  graphics.stroke({ width: 2, color: COLOR_COLD_HIGHLIGHT, alpha: alpha * 0.8 });
}

/**
 * True when two snapshot hazards draw identically: same kind, phase,
 * position, radius, and remaining phase time. `phaseRemainingMs` steps at
 * snapshot cadence, so between snapshots this stays true frame after frame.
 */
export function isSameHazard(
  a: SnapshotHazard | null,
  b: SnapshotHazard | null,
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return (
    a.kind === b.kind &&
    a.phase === b.phase &&
    a.xPx === b.xPx &&
    a.yPx === b.yPx &&
    a.radiusPx === b.radiusPx &&
    a.phaseRemainingMs === b.phaseRemainingMs
  );
}

/** One snapshot hazard, redrawn only when its drawn fields change. */
export class HazardVisual {
  readonly container = new Container();
  private readonly graphics = new Graphics();
  private hazard: SnapshotHazard | null = null;

  constructor() {
    this.container.addChild(this.graphics);
    this.container.visible = false;
  }

  /** Replaces the drawn hazard; `null` hides the visual. Unchanged hazards are not redrawn. */
  setHazard(hazard: SnapshotHazard | null): void {
    if (isSameHazard(this.hazard, hazard)) {
      return;
    }
    // Store a copy so a caller mutating its object cannot alias our cache.
    this.hazard = hazard === null ? null : { ...hazard };
    this.graphics.clear();
    if (hazard === null) {
      this.container.visible = false;
      return;
    }
    this.container.visible = true;
    this.container.position.set(hazard.xPx, hazard.yPx);
    const params = hazardDrawParams(hazard);
    if (params.kind === 'debris') {
      drawDebris(this.graphics, params);
    } else if (params.isOpen) {
      drawThinIceOpen(this.graphics, params);
    } else {
      drawThinIceCrack(this.graphics, params);
    }
  }

  get currentHazard(): SnapshotHazard | null {
    return this.hazard;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
