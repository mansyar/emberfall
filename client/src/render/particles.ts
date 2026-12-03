/**
 * Bounded, allocation-free particle pool for the art VFX path (FR-7, NFR-8).
 *
 * A fixed pool of 192 sprites is created once and reused forever. A full pool
 * overwrites its oldest slot instead of growing. Missing textures are skipped so
 * a broken asset never blocks the rest of the burst.
 */
import { Container, Graphics, Sprite, Texture } from 'pixi.js';

import type { AssetLoader } from './assets';
import type { AfterimageSink } from './vfx';

export const PARTICLE_POOL_SIZE = 192;

export type ParticleStyle = 'spark' | 'smoke' | 'dirt' | 'flame' | 'ring';

export interface ParticleGroup {
  readonly textureId: string;
  readonly count: number;
  readonly speedMinPxPerSec: number;
  readonly speedMaxPxPerSec: number;
  readonly ttlMinMs: number;
  readonly ttlMaxMs: number;
  readonly scaleMin: number;
  readonly scaleMax: number;
  /** Final scale for grow-style particles such as the spawn ring. */
  readonly scaleEnd: number;
  /** Full cone width in radians; `Math.PI * 2` is a full circle. */
  readonly spreadRad: number;
  /** Base direction in radians before the spread is applied. */
  readonly directionRad: number;
  readonly blend: 'add' | 'normal';
  readonly motion: 'burst' | 'ring';
  readonly style: ParticleStyle;
  readonly dragPerSec: number;
  /** Optional tint for the grayscale Particle Pack sprites. */
  readonly tint: string;
}

export interface ParticleBurst {
  /** Origin, filled by the emitter after the pure spec is built. */
  x: number;
  y: number;
  readonly seed: number;
  readonly groups: readonly ParticleGroup[];
}

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ageMs: number;
  ttlMs: number;
  scaleStart: number;
  scaleEnd: number;
  dragPerSec: number;
  readonly sprite: Sprite;
}

/** Small, fast deterministic PRNG so the same burst seed replays identically. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp(min: number, max: number, ratio: number): number {
  return min + (max - min) * ratio;
}

/** Builds the Pixi side of the afterimage pool: three pooled body discs. */
export function createAfterimageSink(parent: Container): AfterimageSink {
  const container = new Container();
  container.eventMode = 'none';
  parent.addChild(container);
  const graphics: Graphics[] = [];

  return {
    show(slot: number, x: number, y: number, radiusPx: number, color: string): void {
      let image = graphics[slot];
      if (image === undefined) {
        image = new Graphics();
        graphics[slot] = image;
        container.addChild(image);
      }
      image.clear();
      image
        .circle(0, 0, Math.max(1, radiusPx))
        .fill({ color, alpha: 0.5 })
        .stroke({ width: 1, color, alpha: 0.8 });
      image.position.set(x, y);
      image.alpha = 0.5;
      image.visible = true;
    },
    fade(slot: number, alpha: number): void {
      const image = graphics[slot];
      if (image !== undefined) {
        image.alpha = alpha;
      }
    },
    hide(slot: number): void {
      const image = graphics[slot];
      if (image !== undefined) {
        image.visible = false;
      }
    },
  };
}

export class ParticleSystem {
  readonly container = new Container();

  private readonly loader: AssetLoader | null;
  private readonly reducedMotion: boolean;
  private readonly particles: PooledParticle[] = [];
  private cursor = 0;
  private destroyed = false;

  get activeCount(): number {
    let count = 0;
    for (const particle of this.particles) {
      if (particle.active) {
        count += 1;
      }
    }
    return count;
  }

  constructor(parent: Container, loader: AssetLoader | null, reducedMotion: boolean) {
    this.loader = loader;
    this.reducedMotion = reducedMotion;
    this.container.eventMode = 'none';
    parent.addChild(this.container);

    for (let index = 0; index < PARTICLE_POOL_SIZE; index += 1) {
      const sprite = new Sprite(Texture.EMPTY);
      sprite.anchor.set(0.5);
      sprite.roundPixels = true;
      sprite.visible = false;
      this.container.addChild(sprite);
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        ageMs: 0,
        ttlMs: 0,
        scaleStart: 1,
        scaleEnd: 1,
        dragPerSec: 0,
        sprite,
      });
    }
  }

  spawnBurst(spec: ParticleBurst): void {
    if (this.destroyed) {
      return;
    }

    const random = mulberry32(spec.seed);
    for (const group of spec.groups) {
      if (group.count <= 0) {
        continue;
      }
      const texture = this.loader?.get(group.textureId) ?? null;
      if (texture === null) {
        continue;
      }

      for (let index = 0; index < group.count; index += 1) {
        const angle = group.directionRad + (random() - 0.5) * group.spreadRad;
        const speed =
          group.motion === 'ring'
            ? 0
            : lerp(group.speedMinPxPerSec, group.speedMaxPxPerSec, random());
        const ttlMs = this.capTtl(lerp(group.ttlMinMs, group.ttlMaxMs, random()));
        const scale = lerp(group.scaleMin, group.scaleMax, random());
        const spin = (random() - 0.5) * 4;

        this.activate(
          texture as Texture,
          spec.x,
          spec.y,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          ttlMs,
          scale,
          group.scaleEnd > 0 ? group.scaleEnd : scale,
          group.dragPerSec,
          group.blend,
          group.tint,
          spin,
        );
      }
    }
  }

  update(dtMs: number): void {
    if (this.destroyed || !Number.isFinite(dtMs) || dtMs <= 0) {
      return;
    }
    const deltaMs = Math.min(dtMs, 100);
    const deltaSec = deltaMs / 1000;

    for (const particle of this.particles) {
      if (!particle.active) {
        continue;
      }
      particle.ageMs += deltaMs;
      if (particle.ageMs >= particle.ttlMs) {
        particle.active = false;
        particle.sprite.visible = false;
        continue;
      }

      if (particle.dragPerSec > 0) {
        const drag = Math.exp(-particle.dragPerSec * deltaSec);
        particle.vx *= drag;
        particle.vy *= drag;
      }
      particle.x += particle.vx * deltaSec;
      particle.y += particle.vy * deltaSec;

      const progress = particle.ageMs / particle.ttlMs;
      const scale = particle.scaleStart + (particle.scaleEnd - particle.scaleStart) * progress;
      particle.sprite.position.set(particle.x, particle.y);
      particle.sprite.scale.set(scale);
      particle.sprite.alpha = 1 - progress;
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    for (const particle of this.particles) {
      particle.active = false;
    }
    this.container.destroy({ children: true });
  }

  private capTtl(ttlMs: number): number {
    const ttl = Math.max(1, ttlMs);
    return this.reducedMotion ? Math.min(ttl, 160) : ttl;
  }

  private activate(
    texture: Texture,
    x: number,
    y: number,
    vx: number,
    vy: number,
    ttlMs: number,
    scaleStart: number,
    scaleEnd: number,
    dragPerSec: number,
    blend: 'add' | 'normal',
    tint: string,
    spin: number,
  ): void {
    const particle = this.particles[this.cursor];
    if (particle === undefined) {
      return;
    }
    // The ring buffer cursor is always the oldest slot once the pool is full.
    this.cursor = (this.cursor + 1) % PARTICLE_POOL_SIZE;

    particle.active = true;
    particle.x = x;
    particle.y = y;
    particle.vx = vx;
    particle.vy = vy;
    particle.ageMs = 0;
    particle.ttlMs = ttlMs;
    particle.scaleStart = scaleStart;
    particle.scaleEnd = scaleEnd;
    particle.dragPerSec = dragPerSec;

    const sprite = particle.sprite;
    sprite.texture = texture;
    sprite.position.set(x, y);
    sprite.scale.set(scaleStart);
    sprite.rotation = spin;
    sprite.alpha = 1;
    sprite.blendMode = blend === 'add' ? 'add' : 'normal';
    sprite.tint = tint;
    sprite.visible = true;
  }
}
