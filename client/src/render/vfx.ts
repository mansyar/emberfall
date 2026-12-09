/**
 * Art VFX: pure burst specs, a pooled emitter wrapper, a trauma shake model,
 * and bounded dash afterimages (FR-7, FR-11).
 *
 * Every texture is addressed by the Phase 1 manifest id. A missing texture or an
 * absent loader degrades to nothing; it never blocks the shape renderer.
 */
import { PLAYER_VISUAL_RADIUS_PX, SHAKE_AMPLITUDE_PX } from '../game/constants';
import { clampShakeScale } from '../game/feedback';
import type { AssetLoader } from './assets';
import type { ParticleBurst, ParticleGroup, ParticleSystem } from './particles';

export type { ParticleBurst, ParticleGroup } from './particles';

export type VfxKind =
  | 'muzzle'
  | 'impact'
  | 'death'
  | 'dash'
  | 'spawn'
  | 'hit'
  | 'ember'
  | 'cone'
  | 'burn'
  | 'bell'
  | 'crit';

/** Every `fx.*` texture in the manifest is authored at 512x512. */
export const FX_TEXTURE_PX = 512;

const BODY_DIAMETER_PX = PLAYER_VISUAL_RADIUS_PX * 2;

/**
 * One "body" of sprite size, expressed as a texture fraction. `ParticleSystem`
 * scales sprites by texture fraction, so sizing must be derived from the body
 * diameter in pixels and converted back.
 */
export function bodyScale(bodies: number): number {
  return (bodies * BODY_DIAMETER_PX) / FX_TEXTURE_PX;
}

type GroupInput = Partial<ParticleGroup> &
  Pick<ParticleGroup, 'textureId' | 'count' | 'style' | 'blend'>;

function particleGroup(input: GroupInput): ParticleGroup {
  return {
    speedMinPxPerSec: 0,
    speedMaxPxPerSec: 0,
    ttlMinMs: 1,
    ttlMaxMs: 1,
    scaleMin: 1,
    scaleMax: 1,
    scaleEnd: 0,
    spreadRad: 0,
    directionRad: 0,
    motion: 'burst',
    dragPerSec: 0,
    tint: '#ffffff',
    ...input,
  };
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

const TAU = Math.PI * 2;

function groupsFor(kind: VfxKind, angle: number): readonly ParticleGroup[] {
  switch (kind) {
    case 'muzzle':
      return [
        particleGroup({
          textureId: 'fx.muzzle_01',
          count: 3,
          speedMinPxPerSec: 40,
          speedMaxPxPerSec: 90,
          ttlMinMs: 80,
          ttlMaxMs: 120,
          scaleMin: bodyScale(0.5),
          scaleMax: bodyScale(0.7),
          spreadRad: 0.7,
          directionRad: angle,
          style: 'spark',
          blend: 'add',
          tint: '#ffe9b0',
        }),
      ];
    case 'impact':
      return [
        particleGroup({
          textureId: 'fx.spark_01',
          count: 5,
          speedMinPxPerSec: 60,
          speedMaxPxPerSec: 140,
          ttlMinMs: 120,
          ttlMaxMs: 180,
          scaleMin: bodyScale(0.35),
          scaleMax: bodyScale(0.5),
          spreadRad: TAU,
          directionRad: angle,
          style: 'spark',
          blend: 'add',
          tint: '#ffe9b0',
        }),
      ];
    case 'hit':
      return [
        particleGroup({
          textureId: 'fx.spark_02',
          count: 2,
          speedMinPxPerSec: 60,
          speedMaxPxPerSec: 120,
          ttlMinMs: 90,
          ttlMaxMs: 130,
          scaleMin: bodyScale(0.25),
          scaleMax: bodyScale(0.35),
          spreadRad: 1.2,
          directionRad: angle,
          style: 'spark',
          blend: 'add',
          tint: '#ffe9b0',
        }),
      ];
    case 'death':
      return [
        particleGroup({
          textureId: 'fx.smoke_01',
          count: 4,
          speedMinPxPerSec: 10,
          speedMaxPxPerSec: 30,
          ttlMinMs: 250,
          ttlMaxMs: 320,
          scaleMin: bodyScale(0.9),
          scaleMax: bodyScale(1.1),
          spreadRad: TAU,
          style: 'smoke',
          blend: 'normal',
          tint: '#8e86a8',
          dragPerSec: 0.6,
        }),
        particleGroup({
          textureId: 'fx.star_01',
          count: 3,
          speedMinPxPerSec: 60,
          speedMaxPxPerSec: 140,
          ttlMinMs: 180,
          ttlMaxMs: 180,
          scaleMin: bodyScale(0.5),
          scaleMax: bodyScale(0.7),
          spreadRad: TAU,
          style: 'spark',
          blend: 'add',
          tint: '#ffe9b0',
        }),
      ];
    case 'dash':
      return [
        particleGroup({
          textureId: 'fx.dirt_01',
          count: 4,
          speedMinPxPerSec: 30,
          speedMaxPxPerSec: 70,
          ttlMinMs: 220,
          ttlMaxMs: 300,
          scaleMin: bodyScale(0.6),
          scaleMax: bodyScale(0.8),
          spreadRad: 1,
          directionRad: angle + Math.PI,
          style: 'dirt',
          blend: 'normal',
          tint: '#8e86a8',
          dragPerSec: 1.2,
        }),
      ];
    case 'spawn':
      return [
        particleGroup({
          textureId: 'fx.circle_01',
          count: 1,
          ttlMinMs: 250,
          ttlMaxMs: 250,
          scaleMin: bodyScale(0.6),
          scaleMax: bodyScale(0.6),
          scaleEnd: bodyScale(1.6),
          motion: 'ring',
          style: 'ring',
          blend: 'add',
          tint: '#ffb347',
        }),
      ];
    case 'ember':
      return [
        particleGroup({
          textureId: 'fx.flame_01',
          count: 1,
          speedMinPxPerSec: 0,
          speedMaxPxPerSec: 10,
          ttlMinMs: 450,
          ttlMaxMs: 450,
          scaleMin: bodyScale(0.3),
          scaleMax: bodyScale(0.35),
          spreadRad: 0.2,
          style: 'flame',
          blend: 'add',
          tint: '#e8622c',
        }),
      ];
    case 'cone':
      // Embers blown forward inside the 50-degree flame cone.
      return [
        particleGroup({
          textureId: 'fx.flame_01',
          count: 6,
          speedMinPxPerSec: 90,
          speedMaxPxPerSec: 220,
          ttlMinMs: 120,
          ttlMaxMs: 160,
          scaleMin: bodyScale(0.16),
          scaleMax: bodyScale(0.28),
          spreadRad: (50 * Math.PI) / 360,
          directionRad: angle,
          style: 'flame',
          blend: 'add',
          tint: '#ffb347',
        }),
        particleGroup({
          textureId: 'fx.flame_02',
          count: 3,
          speedMinPxPerSec: 40,
          speedMaxPxPerSec: 120,
          ttlMinMs: 90,
          ttlMaxMs: 160,
          scaleMin: bodyScale(0.1),
          scaleMax: bodyScale(0.18),
          spreadRad: (50 * Math.PI) / 360,
          directionRad: angle,
          style: 'flame',
          blend: 'add',
          tint: '#ffe9b0',
        }),
      ];
    case 'bell':
      // Art-only companion to the geometry ring; never the sole indicator.
      return [
        particleGroup({
          textureId: 'fx.circle_01',
          count: 1,
          ttlMinMs: 400,
          ttlMaxMs: 400,
          scaleMin: bodyScale(0.6),
          scaleMax: bodyScale(0.6),
          scaleEnd: bodyScale(8),
          motion: 'ring',
          style: 'ring',
          blend: 'add',
          tint: '#ffe9b0',
        }),
      ];
    case 'crit':
      return [
        particleGroup({
          textureId: 'fx.star_01',
          count: 3,
          speedMinPxPerSec: 30,
          speedMaxPxPerSec: 90,
          ttlMinMs: 140,
          ttlMaxMs: 200,
          scaleMin: bodyScale(0.25),
          scaleMax: bodyScale(0.4),
          spreadRad: TAU,
          directionRad: angle,
          style: 'spark',
          blend: 'add',
          tint: '#ffb347',
        }),
      ];
    case 'burn':
      // Slow rising embers for an ignited enemy or boss.
      return [
        particleGroup({
          textureId: 'fx.flame_01',
          count: 2,
          speedMinPxPerSec: 12,
          speedMaxPxPerSec: 45,
          ttlMinMs: 320,
          ttlMaxMs: 480,
          scaleMin: bodyScale(0.14),
          scaleMax: bodyScale(0.24),
          spreadRad: 0.5,
          directionRad: -Math.PI / 2,
          style: 'flame',
          blend: 'add',
          tint: '#ffb347',
        }),
      ];
    default:
      return [];
  }
}

function reduceGroups(groups: readonly ParticleGroup[]): readonly ParticleGroup[] {
  return groups
    .filter((group) => group.style !== 'smoke')
    .map((group) => ({
      ...group,
      count: Math.max(1, Math.floor(group.count / 2)),
      ttlMinMs: Math.min(group.ttlMinMs, 160),
      ttlMaxMs: Math.min(group.ttlMaxMs, 160),
    }));
}

/** Pure, deterministic burst spec shared by the emitter and the unit tests. */
export function vfxBurst(kind: VfxKind, angle: number, reducedMotion: boolean): ParticleBurst {
  const safeAngle = Number.isFinite(angle) ? angle : 0;
  const groups = groupsFor(kind, safeAngle);
  return {
    x: 0,
    y: 0,
    seed: fnv1a(`${kind}:${safeAngle.toFixed(5)}`),
    groups: reducedMotion ? reduceGroups(groups) : groups,
  };
}

/** Wraps the particle pool behind the game-facing event API. */
export class VfxSystem {
  readonly enabled: boolean;

  private readonly particles: ParticleSystem;
  private readonly reducedMotion: boolean;
  private destroyed = false;

  constructor(particles: ParticleSystem, loader: AssetLoader | null, reducedMotion: boolean) {
    this.enabled = loader !== null;
    this.reducedMotion = reducedMotion;
    this.particles = particles;
  }

  get activeParticles(): number {
    return this.particles.activeCount;
  }

  emit(kind: VfxKind, x: number, y: number, angle = 0): void {
    if (!this.enabled || this.destroyed) {
      return;
    }
    const burst = vfxBurst(kind, angle, this.reducedMotion);
    burst.x = x;
    burst.y = y;
    this.particles.spawnBurst(burst);
  }

  update(dtMs: number): void {
    if (this.destroyed) {
      return;
    }
    this.particles.update(dtMs);
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.particles.destroy();
  }
}

export interface ShakeOffset {
  x: number;
  y: number;
}

const TRAUMA_DECAY_PER_SEC = 0.9;

/**
 * Trauma-based screen shake: callers add trauma on a kill, `update` decays it at
 * 0.9 per second, and `sample` returns a bounded deterministic offset. Reduced
 * motion always samples zero. The returned object is reused, so the frame loop
 * does not allocate.
 */
export class ScreenShake {
  private trauma = 0;
  private readonly offset: ShakeOffset = { x: 0, y: 0 };
  private readonly reducedMotion: boolean;
  private shakeScale = 1;

  constructor(reducedMotion = false, shakeScale = 1) {
    this.reducedMotion = reducedMotion;
    this.shakeScale = clampShakeScale(shakeScale);
  }

  get level(): number {
    return this.trauma;
  }

  /** Intensity multiplier from the shake setting; 0 disables shake entirely. */
  get scale(): number {
    return this.shakeScale;
  }

  setScale(scale: number): void {
    this.shakeScale = clampShakeScale(scale);
  }

  addTrauma(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      return;
    }
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dtMs: number): void {
    if (!Number.isFinite(dtMs) || dtMs <= 0) {
      return;
    }
    this.trauma = Math.max(0, this.trauma - (TRAUMA_DECAY_PER_SEC * dtMs) / 1000);
  }

  sample(nowMs: number): ShakeOffset {
    if (this.reducedMotion || this.trauma <= 0 || this.shakeScale <= 0) {
      this.offset.x = 0;
      this.offset.y = 0;
      return this.offset;
    }
    const timeMs = Number.isFinite(nowMs) ? nowMs : 0;
    const magnitude = SHAKE_AMPLITUDE_PX * this.shakeScale * this.trauma * this.trauma;
    this.offset.x = Math.sin(timeMs * 0.09) * magnitude;
    this.offset.y = Math.cos(timeMs * 0.13) * magnitude;
    return this.offset;
  }
}

export const AFTERIMAGE_CAPACITY = 3;
export const AFTERIMAGE_TTL_MS = 120;
export const AFTERIMAGE_ALPHA = 0.5;

/** Rendering seam so the pool stays pure and testable without Pixi. */
export interface AfterimageSink {
  show(slot: number, x: number, y: number, radiusPx: number, color: string): void;
  fade(slot: number, alpha: number): void;
  hide(slot: number): void;
}

interface Afterimage {
  ageMs: number;
  active: boolean;
}

/**
 * Three-slot dash afterimage pool. Each image is a body-colored snapshot that
 * fades over 120 ms. The pool never grows and emits nothing under reduced
 * motion. A sink renders the slots; the pool itself is pure state.
 */
export class AfterimagePool {
  readonly capacity: number;

  private readonly reducedMotion: boolean;
  private readonly sink: AfterimageSink | undefined;
  private readonly images: Afterimage[] = [];
  private cursor = 0;
  private destroyed = false;

  constructor(reducedMotion = false, capacity = AFTERIMAGE_CAPACITY, sink?: AfterimageSink) {
    this.reducedMotion = reducedMotion;
    this.capacity = Math.max(1, Math.floor(capacity));
    this.sink = sink;

    for (let index = 0; index < this.capacity; index += 1) {
      this.images.push({ ageMs: 0, active: false });
    }
  }

  get activeCount(): number {
    let count = 0;
    for (const image of this.images) {
      if (image.active) {
        count += 1;
      }
    }
    return count;
  }

  spawn(x: number, y: number, radiusPx: number, color: string): void {
    if (this.destroyed || this.reducedMotion) {
      return;
    }
    const slot = this.cursor;
    const image = this.images[slot];
    if (image === undefined) {
      return;
    }
    this.cursor = (slot + 1) % this.capacity;

    image.ageMs = 0;
    image.active = true;
    this.sink?.show(slot, x, y, radiusPx, color);
    this.sink?.fade(slot, AFTERIMAGE_ALPHA);
  }

  update(dtMs: number): void {
    if (this.destroyed || !Number.isFinite(dtMs) || dtMs <= 0) {
      return;
    }
    const deltaMs = Math.min(dtMs, 1000);
    for (let slot = 0; slot < this.images.length; slot += 1) {
      const image = this.images[slot];
      if (image === undefined || !image.active) {
        continue;
      }
      image.ageMs += deltaMs;
      if (image.ageMs >= AFTERIMAGE_TTL_MS) {
        image.active = false;
        this.sink?.hide(slot);
        continue;
      }
      this.sink?.fade(slot, AFTERIMAGE_ALPHA * (1 - image.ageMs / AFTERIMAGE_TTL_MS));
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    for (let slot = 0; slot < this.images.length; slot += 1) {
      this.sink?.hide(slot);
    }
  }
}
