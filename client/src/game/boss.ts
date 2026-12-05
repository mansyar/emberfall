/**
 * Pure boss presentation logic (FR-14–16). No Pixi, DOM, or server imports:
 * the telegraph clock, HUD model, and art plans can be unit-tested in Node.
 */
import { WARDEN } from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_STATE,
  type BossAttackMessage,
  type SnapshotBoss,
} from '@emberfall/shared';

import { COLOR_AMBER, COLOR_COLD_HIGHLIGHT } from './constants';
import type { ArtMode } from '../render/assets';
import { formatClock } from '../ui/tags';

/** Cold plate tint applied to the Warden sprite so it reads as a night threat. */
export const BOSS_COLD_TINT = COLOR_COLD_HIGHLIGHT;
/** Slow-pulsing amber core that marks the weak point (GDD §15). */
export const BOSS_WEAK_POINT_COLOR = COLOR_AMBER;
/** Danger red used for every boss telegraph. */
export const BOSS_TELEGRAPH_COLOR = '#e94560';
/** White outline that keeps the telegraph readable over the arena. */
export const BOSS_TELEGRAPH_EDGE = '#ffffff';
/** Shield Wall's event has no radius; draw a readable front arc at this size. */
export const BOSS_TELEGRAPH_WALL_RADIUS_PX = 40;
/** Summon's event has no radius; draw a readable ring at this size. */
export const BOSS_TELEGRAPH_SUMMON_RADIUS_PX = 28;
/** The Warden is a 16×16 tile drawn at 2×, like the survivor. */
export const BOSS_SPRITE_SCALE = 2;

export interface BossVisualPlan {
  readonly body: boolean;
  readonly shield: boolean;
}

export interface BossHudModel {
  readonly name: string;
  readonly hpRatio: number;
  readonly hpFill: string;
  readonly hpLabel: string;
  readonly meta: string;
  readonly enrageLabel: string;
  readonly enraged: boolean;
  readonly nightTimerHidden: boolean;
}

export interface BossWarningMarker {
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
}

export type BossTelegraphShape = 'cone' | 'arc' | 'circle' | 'ring';

export interface BossAttackView {
  readonly visible: boolean;
  readonly shape: BossTelegraphShape;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly radius: number;
  readonly arcDeg: number;
  readonly progress: number;
}

export interface BossFxEvents {
  readonly shatter: boolean;
  readonly death: { readonly x: number; readonly y: number } | null;
}

/** Maps the boss content kind to its pinned manifest id. */
export function bossSpriteForKind(kind: number): string | null {
  return kind === WARDEN.kind ? 'actor.warden' : null;
}

/** True only when the pinned sprite should be drawn; otherwise draw a shape. */
export function bossVisualPlan(
  artMode: ArtMode,
  hasBody: boolean,
  hasShield: boolean,
): BossVisualPlan {
  return {
    body: artMode === 'on' && hasBody,
    shield: artMode === 'on' && hasShield,
  };
}

/** Maps a snapshot boss to the terse DOM HUD model; null hides the whole block. */
export function bossHudModel(boss: SnapshotBoss | null): BossHudModel | null {
  if (boss === null) {
    return null;
  }

  const hpRatio = boss.maxHp > 0 ? Math.min(1, Math.max(0, boss.hp / boss.maxHp)) : 0;
  const meta: string[] = [`Phase ${boss.phase}`, `Shield ${boss.shieldUp ? 'up' : 'down'}`];
  if (boss.weakPointMs > 0) {
    meta.push('Weak point');
  }
  if (boss.state === BOSS_STATE.warning) {
    meta.push('Entering');
  }

  const enraged = boss.enrageMs <= 0;
  return {
    name: WARDEN.name,
    hpRatio,
    hpFill: `${(hpRatio * 100).toFixed(1)}%`,
    hpLabel: `HP ${Math.round(boss.hp)}/${Math.round(boss.maxHp)}`,
    meta: meta.join(' · '),
    enrageLabel: enraged ? 'Enraged' : `Enrage ${formatClock(boss.enrageMs)}`,
    enraged,
    nightTimerHidden: true,
  };
}

/** The entry warning sits on the boss while it is still materialising. */
export function bossWarningMarker(boss: SnapshotBoss): BossWarningMarker {
  return {
    visible: boss.state === BOSS_STATE.warning,
    x: boss.x,
    y: boss.y,
  };
}

function shapeFor(kind: number): BossTelegraphShape | null {
  switch (kind) {
    case BOSS_ATTACK_KIND.bash:
      return 'cone';
    case BOSS_ATTACK_KIND.wall:
      return 'arc';
    case BOSS_ATTACK_KIND.slam:
      return 'circle';
    case BOSS_ATTACK_KIND.summon:
      return 'ring';
    default:
      return null;
  }
}

/** Wall and Summon ship no radius, so their telegraphs use display-only sizes. */
function telegraphRadiusPx(shape: BossTelegraphShape, radius: number): number {
  if (radius > 0) {
    return radius;
  }
  if (shape === 'arc') {
    return BOSS_TELEGRAPH_WALL_RADIUS_PX;
  }
  if (shape === 'ring') {
    return BOSS_TELEGRAPH_SUMMON_RADIUS_PX;
  }
  return radius;
}

/**
 * Places an attack on the local clock. `offsetMs` is serverTimeMs minus the
 * local `performance.now()` taken from the newest snapshot; the telegraph is
 * hidden as soon as the server's impact time passes.
 */
export function bossAttackView(
  attack: BossAttackMessage,
  nowMs: number,
  offsetMs: number,
): BossAttackView | null {
  const shape = shapeFor(attack.attackKind);
  if (shape === null || attack.impactAtMs <= attack.startedAtMs) {
    return null;
  }

  const serverNowMs = nowMs + offsetMs;
  const progress = Math.min(
    1,
    Math.max(0, (serverNowMs - attack.startedAtMs) / (attack.impactAtMs - attack.startedAtMs)),
  );
  const visible = serverNowMs >= attack.startedAtMs && serverNowMs < attack.impactAtMs;
  return {
    visible,
    shape,
    x: attack.x,
    y: attack.y,
    angle: attack.angle,
    radius: telegraphRadiusPx(shape, attack.radius),
    arcDeg: attack.arcDeg,
    progress,
  };
}

/** Only Bash and Slam hurt the local avatar; Wall and Summon deal no player damage. */
export function bossAttackHitsPlayer(
  attack: BossAttackMessage,
  x: number,
  y: number,
  playerRadiusPx: number,
): boolean {
  if (attack.damage <= 0) {
    return false;
  }

  const reachPx = attack.radius + playerRadiusPx;
  const dx = x - attack.x;
  const dy = y - attack.y;
  const distancePx = Math.hypot(dx, dy);
  if (distancePx > reachPx) {
    return false;
  }

  if (attack.attackKind === BOSS_ATTACK_KIND.slam) {
    return true;
  }
  if (attack.attackKind !== BOSS_ATTACK_KIND.bash) {
    return false;
  }

  const bearingRad = Math.atan2(dy, dx);
  const angleDiffRad = Math.atan2(
    Math.sin(attack.angle - bearingRad),
    Math.cos(attack.angle - bearingRad),
  );
  return Math.abs(angleDiffRad) <= (attack.arcDeg * Math.PI) / 360;
}

/** Bash shoves the avatar directly away; other attacks never knock back. */
export function bossKnockbackVector(
  attack: BossAttackMessage,
  x: number,
  y: number,
): { readonly x: number; readonly y: number } {
  if (attack.attackKind !== BOSS_ATTACK_KIND.bash || attack.knockback <= 0) {
    return { x: 0, y: 0 };
  }
  const dx = x - attack.x;
  const dy = y - attack.y;
  const distancePx = Math.hypot(dx, dy);
  if (distancePx === 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: (dx / distancePx) * attack.knockback,
    y: (dy / distancePx) * attack.knockback,
  };
}

/** FX to fire when the boss block changes between two snapshots. */
export function bossFxEvents(
  previous: SnapshotBoss | null,
  current: SnapshotBoss | null,
): BossFxEvents {
  const shatter = previous !== null && current !== null && previous.shieldUp && !current.shieldUp;
  const death =
    previous !== null && (current === null || current.id !== previous.id)
      ? { x: previous.x, y: previous.y }
      : null;
  return { shatter, death };
}
