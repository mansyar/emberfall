/**
 * The Warden's world presentation: pinned art with a readable shape fallback,
 * a white entry marker, and server-timed attack telegraphs (FR-15/16).
 */
import { bossByKind, WARDEN } from '@emberfall/content';
import { BOSS_STATE, type BossAttackMessage, type SnapshotBoss } from '@emberfall/shared';
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';

import type { BossAttackView } from '../game/boss';
import {
  BOSS_COLD_TINT,
  BOSS_SPRITE_SCALE,
  BOSS_TELEGRAPH_COLOR,
  BOSS_TELEGRAPH_EDGE,
  BOSS_WEAK_POINT_COLOR,
  bossAttackView,
  bossHasShield,
  bossSpriteForKind,
  bossTelegraphInnerRadiusPx,
  bossVisualPlan,
  bossWarningMarker,
} from '../game/boss';
import {
  COLOR_DEEP_SHADOW,
  COLOR_MUTED_STONE,
  ENEMY_HIT_FLASH_MIN_INTERVAL_MS,
} from '../game/constants';
import { SLOW_MARK_COLOR, SLOW_TINT, slowMarkerPolygon } from './actors';
import type { AssetLoader } from './assets';

export const BOSS_BURST_MS = 450;

const RADIUS_PX = WARDEN.radius;
const HIT_FLASH_MS = 80;
const SHIELD_ID = 'actor.warden-shield';
const PULSE_MS = 500;

/**
 * One visual owns the boss body and its telegraph; the game adds both
 * containers to the boss layer, above the enemy layer.
 */
export class BossVisual {
  readonly container = new Container();
  readonly telegraph = new Graphics();
  readonly kind: number;

  private readonly radiusPx: number;
  private readonly body = new Container();
  private readonly shape = new Graphics();
  private readonly shieldShape = new Graphics();
  private readonly weakPoint = new Graphics();
  private readonly warning = new Graphics();
  private readonly flashRing = new Graphics();
  private readonly slowMark = new Graphics();
  private readonly bodySprite: Sprite | null;
  private readonly shieldSprite: Sprite | null;
  private readonly reducedMotion: boolean;
  private lastFlashAtMs = Number.NEGATIVE_INFINITY;
  private flashUntilMs = 0;
  private pulseKey = -1;
  private weakVisible = false;
  private warningVisible = false;
  private slowed = false;
  private boss: SnapshotBoss | null = null;

  constructor(kind: number, loader: AssetLoader | null, reducedMotion = false) {
    this.reducedMotion = reducedMotion;
    this.kind = kind;
    this.radiusPx = bossByKind(kind)?.radius ?? WARDEN.radius;
    const spriteId = bossSpriteForKind(kind);
    const bodyTexture = spriteId !== null && loader !== null ? loader.get(spriteId) : null;
    const hasShield = bossHasShield(kind);
    const shieldTexture = hasShield && loader !== null ? loader.get(SHIELD_ID) : null;
    const plan = bossVisualPlan(
      loader === null ? 'off' : 'on',
      bodyTexture !== null,
      shieldTexture !== null,
    );

    this.bodySprite = plan.body ? makeSprite(bodyTexture as Texture, 0.5, 0.72) : null;
    this.shieldSprite = plan.shield
      ? makeSprite(shieldTexture as Texture, this.radiusPx * 0.7, 2)
      : null;
    if (this.bodySprite !== null) {
      this.body.addChild(this.bodySprite);
    } else {
      this.drawBodyShape();
      this.body.addChild(this.shape);
    }
    if (hasShield) {
      if (this.shieldSprite !== null) {
        this.body.addChild(this.shieldSprite);
      } else {
        this.drawShieldShape();
        this.body.addChild(this.shieldShape);
      }
    }

    this.warning.visible = false;
    this.weakPoint.visible = false;
    this.flashRing.visible = false;
    this.container.addChild(this.body, this.weakPoint, this.warning, this.flashRing, this.slowMark);
    this.drawSlowMark();
  }

  /** Frost/indigo tint plus a shape marker, so slowdown reads without color. */
  setSlowed(slowed: boolean): void {
    if (this.slowed === slowed) {
      return;
    }
    this.slowed = slowed;
    this.body.tint = slowed ? SLOW_TINT : 0xffffff;
    this.drawSlowMark();
  }

  /** Updates body, weak point, warning marker and hit flash for this frame. */
  setState(nowMs: number, boss: SnapshotBoss): void {
    this.boss = boss;
    this.container.position.set(boss.x, boss.y);
    this.body.alpha = boss.state === BOSS_STATE.warning ? 0.55 : 1;
    if (this.shieldSprite !== null || this.shieldShape.parent !== null) {
      const shield = this.shieldSprite ?? this.shieldShape;
      shield.visible = boss.shieldUp;
    }

    const weakVisible = boss.weakPointMs > 0 && boss.shieldUp === false;
    if (weakVisible !== this.weakVisible) {
      this.weakVisible = weakVisible;
      this.weakPoint.visible = weakVisible;
      if (weakVisible) {
        this.drawWeakPoint(false);
      }
    }
    if (weakVisible) {
      const pulseKey = this.reducedMotion ? 0 : Math.floor(nowMs / PULSE_MS) % 2;
      if (pulseKey !== this.pulseKey) {
        this.pulseKey = pulseKey;
        this.drawWeakPoint(pulseKey === 1);
      }
    }

    const marker = bossWarningMarker(boss);
    this.warning.position.set(marker.x - boss.x, marker.y - boss.y);
    if (marker.visible !== this.warningVisible) {
      this.warningVisible = marker.visible;
      this.warning.visible = marker.visible;
      if (marker.visible) {
        this.drawWarning();
      }
    }

    this.flashRing.visible = nowMs < this.flashUntilMs;
  }

  /** Schedules a brief white rim on a confirmed boss hit, capped at 3 Hz. */
  flash(nowMs: number): void {
    if (nowMs - this.lastFlashAtMs < ENEMY_HIT_FLASH_MIN_INTERVAL_MS) {
      return;
    }
    this.lastFlashAtMs = nowMs;
    this.flashUntilMs = nowMs + HIT_FLASH_MS;
    this.flashRing.clear();
    this.flashRing.circle(0, 0, this.radiusPx + 2).stroke({ width: 2, color: BOSS_TELEGRAPH_EDGE });
    this.flashRing.visible = true;
  }

  /** Draws the attack window on the local clock; nothing renders after impact. */
  setAttack(nowMs: number, offsetMs: number, attack: BossAttackMessage | null): void {
    const view = attack === null ? null : bossAttackView(attack, nowMs, offsetMs);
    if (view === null || !view.visible) {
      this.telegraph.clear();
      return;
    }
    this.drawTelegraph(view);
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.telegraph.destroy();
  }

  private drawSlowMark(): void {
    this.slowMark.clear();
    if (!this.slowed) {
      return;
    }
    const radius = this.radiusPx + 6;
    for (let index = 0; index < 6; index += 1) {
      const start = (index * Math.PI) / 3;
      const end = start + Math.PI / 9;
      this.slowMark
        .moveTo(Math.cos(start) * radius, Math.sin(start) * radius)
        .lineTo(Math.cos(end) * radius, Math.sin(end) * radius)
        .stroke({ width: 2, color: SLOW_MARK_COLOR, alpha: 0.9 });
    }
    const y = -this.radiusPx - 18;
    this.slowMark
      .poly(slowMarkerPolygon(5).map((value, index) => (index % 2 === 0 ? value : value + y)))
      .fill(SLOW_MARK_COLOR);
  }

  private drawBodyShape(): void {
    const r = this.radiusPx;
    this.shape
      .poly([
        0,
        -r,
        r * 0.75,
        -r * 0.45,
        r * 0.65,
        r * 0.8,
        0,
        r,
        -r * 0.65,
        r * 0.8,
        -r * 0.75,
        -r * 0.45,
      ])
      .fill(COLOR_MUTED_STONE)
      .stroke({ width: 2, color: BOSS_COLD_TINT });
    this.shape
      .rect(-r * 0.45, -r * 0.5, r * 0.9, r * 0.6)
      .fill(COLOR_DEEP_SHADOW)
      .stroke({ width: 1, color: BOSS_COLD_TINT });
    this.shape.rect(-r * 0.28, -r * 0.34, r * 0.56, 2).fill(BOSS_COLD_TINT);
  }

  private drawShieldShape(): void {
    this.shieldShape
      .circle(this.radiusPx * 0.7, 2, this.radiusPx * 0.55)
      .fill(COLOR_DEEP_SHADOW)
      .stroke({ width: 2, color: BOSS_COLD_TINT });
    this.shieldShape
      .circle(this.radiusPx * 0.7, 2, this.radiusPx * 0.2)
      .stroke({ width: 1, color: BOSS_COLD_TINT });
  }

  private drawWeakPoint(expanded: boolean): void {
    const r = expanded ? 6 : 4;
    this.weakPoint.clear();
    this.weakPoint
      .poly([0, -r, r, 0, 0, r, -r, 0])
      .fill(BOSS_WEAK_POINT_COLOR)
      .stroke({ width: 1, color: BOSS_TELEGRAPH_EDGE });
  }

  private drawWarning(): void {
    const y = -this.radiusPx - 12;
    this.warning.clear();
    this.warning
      .poly([0, y - 8, 7, y + 2, -7, y + 2])
      .fill(BOSS_TELEGRAPH_EDGE)
      .stroke({ width: 1, color: BOSS_TELEGRAPH_COLOR });
  }

  private drawTelegraph(view: BossAttackView): void {
    const g = this.telegraph;
    g.clear();
    g.position.set(view.x, view.y);
    const fill = { color: BOSS_TELEGRAPH_COLOR, alpha: 0.18 + view.progress * 0.12 };
    const edge = { width: 2, color: BOSS_TELEGRAPH_EDGE };

    if (view.shape === 'circle') {
      g.circle(0, 0, view.radius).fill(fill).stroke(edge);
      return;
    }
    if (view.shape === 'ring') {
      g.circle(0, 0, view.radius).stroke({ width: 8, color: BOSS_TELEGRAPH_COLOR, alpha: 0.6 });
      g.circle(0, 0, view.radius + 4).stroke(edge);
      g.circle(0, 0, view.radius - 4).stroke(edge);
      return;
    }

    const halfRad = (view.arcDeg * Math.PI) / 360;
    const fromRad = view.angle - halfRad;
    const toRad = view.angle + halfRad;
    if (view.shape === 'cone') {
      g.moveTo(0, 0);
      g.arc(0, 0, view.radius, fromRad, toRad);
      g.closePath();
      g.fill(fill).stroke(edge);
      return;
    }
    g.arc(0, 0, view.radius, fromRad, toRad);
    g.arc(0, 0, bossTelegraphInnerRadiusPx(view.radius), toRad, fromRad, true);
    g.closePath();
    g.fill(fill).stroke(edge);
  }
}

function makeSprite(texture: Texture, x: number, y: number): Sprite {
  const sprite = new Sprite(texture);
  sprite.anchor.set(0.5, 0.72);
  sprite.position.set(x, y);
  sprite.scale.set(BOSS_SPRITE_SCALE);
  sprite.roundPixels = true;
  sprite.tint = BOSS_COLD_TINT;
  return sprite;
}

/** One-shot shield shatter or death burst at the boss's last position. */
export class BossBurstVisual {
  readonly container = new Container();

  private readonly shape = new Graphics();

  constructor(private readonly kind: 'shatter' | 'death') {
    this.container.addChild(this.shape);
  }

  setProgress(progress: number, reducedMotion: boolean): void {
    const p = reducedMotion ? 0.5 : Math.min(1, Math.max(0, progress));
    const radius = RADIUS_PX * (0.6 + p * 1.4);
    const alpha = 1 - p;
    const color = this.kind === 'death' ? BOSS_TELEGRAPH_COLOR : BOSS_TELEGRAPH_EDGE;
    this.shape.clear();
    this.shape.circle(0, 0, radius).stroke({ width: 3, color, alpha });
    const shards = 6;
    for (let index = 0; index < shards; index += 1) {
      const angle = (index * Math.PI * 2) / shards;
      const inner = radius * 0.7;
      const outer = radius + 5;
      this.shape
        .poly([
          Math.cos(angle) * inner,
          Math.sin(angle) * inner,
          Math.cos(angle) * outer,
          Math.sin(angle) * outer,
          Math.cos(angle + 0.12) * inner,
          Math.sin(angle + 0.12) * inner,
        ])
        .fill({ color: BOSS_TELEGRAPH_EDGE, alpha });
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
