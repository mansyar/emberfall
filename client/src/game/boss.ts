/**
 * Pure boss presentation logic (FR-14–16). No Pixi, DOM, or server imports:
 * the telegraph clock, HUD model, and art plans can be unit-tested in Node.
 */
import {
  bossByKind,
  CAMPSITE,
  GAUNT,
  WARDEN,
  type Arena,
  type Boss,
  type BossAttack,
  type BossAttackId,
} from '@emberfall/content';
import {
  BOSS_ATTACK_KIND,
  BOSS_STATE,
  type BossAttackKind,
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
/**
 * Shield Wall's event has no radius; draw the tell at the real front-arc
 * engagement range so a shooter standing 200 px ahead still sees it.
 */
export const BOSS_TELEGRAPH_WALL_RADIUS_PX = 520;
/**
 * Shield Wall's filled band must start inside the Warden's standoff and defence
 * zone: the server blocks the whole 120° front arc at any distance, so a hole
 * from 35% of the outer radius would hide the tell from the closest shooters.
 */
export const BOSS_TELEGRAPH_INNER_RADIUS_PX = 24;
export function bossTelegraphInnerRadiusPx(radius: number): number {
  return Math.min(radius * 0.35, BOSS_TELEGRAPH_INNER_RADIUS_PX);
}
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

/** Countdown starts only inside this window; before it the HUD stays quiet. */
export const BOSS_ENRAGE_TELL_MS = 90_000;

/** Pinned art for the two bosses; unknown kinds fall back to a drawn shape. */
const BOSS_SPRITE_BY_KIND: Readonly<Record<number, string>> = {
  [WARDEN.kind]: 'actor.warden',
  [GAUNT.kind]: 'actor.gaunt',
};

/** Resolves art by `boss.kind`; content lookup keeps unknown kinds off either sprite. */
export function bossSpriteForKind(kind: number): string | null {
  if (bossByKind(kind) === undefined) {
    return null;
  }
  return BOSS_SPRITE_BY_KIND[kind] ?? null;
}

/** Only bosses carrying a wall attack wear a shield; the Gaunt fights shieldless. */
export function bossHasShield(kind: number): boolean {
  return bossByKind(kind)?.attacks.some((attack) => attack.id === 'wall') ?? false;
}

/** Resolves the HUD name from content, never hard-coded to the Warden. */
export function bossNameForKind(kind: number): string {
  return bossByKind(kind)?.name ?? 'Boss';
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
  const meta: string[] = [`Phase ${boss.phase}`];
  if (bossHasShield(boss.kind)) {
    meta.push(`Shield ${boss.shieldUp ? 'up' : 'down'}`);
  }
  if (boss.weakPointMs > 0) {
    meta.push('Weak point');
  }
  if (boss.state === BOSS_STATE.warning) {
    meta.push('Entering');
  }

  const enraged = boss.enrageMs <= 0;
  const enrageLabel = enraged
    ? 'Enraged'
    : boss.enrageMs <= BOSS_ENRAGE_TELL_MS
      ? `Enrage ${formatClock(boss.enrageMs)}`
      : '';
  return {
    name: bossNameForKind(boss.kind),
    hpRatio,
    hpFill: `${(hpRatio * 100).toFixed(1)}%`,
    hpLabel: `HP ${Math.round(boss.hp)}/${Math.round(boss.maxHp)}`,
    meta: meta.join(' · '),
    enrageLabel,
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

/**
 * Resolves a tell from the wire event, not the boss id. Warden's Summon is a
 * harmless ring; the Gaunt's triple grave reuses that wire kind but ships a
 * damaging full-circle hitbox, which must read as a ground circle.
 */
function shapeFor(attack: BossAttackMessage): BossTelegraphShape | null {
  switch (attack.attackKind) {
    case BOSS_ATTACK_KIND.bash:
      return 'cone';
    case BOSS_ATTACK_KIND.wall:
      return 'arc';
    case BOSS_ATTACK_KIND.slam:
      return 'circle';
    case BOSS_ATTACK_KIND.summon:
      return attack.damage > 0 && attack.radius > 0 && attack.arcDeg >= 360 ? 'circle' : 'ring';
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
  const shape = shapeFor(attack);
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

  const shape = shapeFor(attack);
  const dx = x - attack.x;
  const dy = y - attack.y;
  const distancePx = Math.hypot(dx, dy);
  if (shape === 'circle') {
    return distancePx <= attack.radius + playerRadiusPx;
  }
  if (shape !== 'cone' || distancePx > attack.radius + playerRadiusPx) {
    return false;
  }

  const bearingRad = Math.atan2(dy, dx);
  const angleDiffRad = Math.atan2(
    Math.sin(attack.angle - bearingRad),
    Math.cos(attack.angle - bearingRad),
  );
  return Math.abs(angleDiffRad) <= (attack.arcDeg * Math.PI) / 360;
}

/** Every damaging cone or ground circle fires the impact cue, not just Warden's two. */
export function bossAttackHasImpact(attack: BossAttackMessage): boolean {
  const shape = shapeFor(attack);
  return attack.damage > 0 && (shape === 'cone' || shape === 'circle');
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

/**
 * A snapshot invalidates the pending attack when the boss is gone or now
 * reports a different (or no) attack. A snapshot reporting the same active
 * kind is not a cancel: the attack event follows its start snapshot in the
 * same tick (F1).
 */
export function shouldCancelBossAttack(
  boss: SnapshotBoss | null,
  pending: BossAttackMessage | null,
): boolean {
  if (pending === null) {
    return false;
  }
  if (boss === null) {
    return true;
  }
  return boss.attackKind === BOSS_ATTACK_KIND.none || boss.attackKind !== pending.attackKind;
}

/**
 * Mirrors the server's content-id → wire-kind carriage so a mid-join client can
 * rebuild any boss's tell from the snapshot, including the Gaunt's reused kinds.
 */
const WIRE_KIND_BY_ATTACK_ID: Readonly<Partial<Record<BossAttackId, BossAttackKind>>> = {
  bash: BOSS_ATTACK_KIND.bash,
  wall: BOSS_ATTACK_KIND.wall,
  slam: BOSS_ATTACK_KIND.slam,
  summon: BOSS_ATTACK_KIND.summon,
  reaping_sweep: BOSS_ATTACK_KIND.bash,
  grave_slam: BOSS_ATTACK_KIND.slam,
  triple_grave: BOSS_ATTACK_KIND.summon,
};

function attackForKind(config: Boss, kind: BossAttackKind): BossAttack | undefined {
  return config.attacks.find((attack) => WIRE_KIND_BY_ATTACK_ID[attack.id] === kind);
}

/**
 * Builds the attack a mid-join client missed from the snapshot's own state.
 * Geometry comes from content resolved by kind (never by array position) and
 * the id is client-only, so it can never be mistaken for a server event (F2).
 */
export function synthesizeBossAttack(
  boss: SnapshotBoss,
  serverTimeMs: number,
  attackId: number,
  arena: Arena = CAMPSITE,
): BossAttackMessage | null {
  if (boss.attackKind === BOSS_ATTACK_KIND.none || boss.state === BOSS_STATE.warning) {
    return null;
  }
  // A lingering active kind with no time left already hit the client; rebuilding
  // it would deal a second instance of damage under a fresh client-only id.
  if (boss.attackImpactMs <= 0) {
    return null;
  }
  const config = bossByKind(boss.kind);
  const attack = config === undefined ? undefined : attackForKind(config, boss.attackKind);
  if (attack === undefined) {
    return null;
  }

  const angle = Math.atan2(arena.fire.y - boss.y, arena.fire.x - boss.x);
  let radiusPx = 0;
  let arcDeg = 360;
  let damage = 0;
  let fireDamage = 0;
  let knockbackPx = 0;
  switch (attack.id) {
    case 'bash':
    case 'reaping_sweep':
      radiusPx = attack.rangePx;
      arcDeg = attack.arcDeg;
      damage = attack.playerDamage;
      fireDamage = attack.fireDamage;
      knockbackPx = attack.knockbackPx;
      break;
    case 'wall':
      arcDeg = attack.blockArcDeg;
      break;
    case 'slam':
    case 'grave_slam':
    case 'triple_grave':
      radiusPx = attack.radiusPx;
      damage = attack.playerDamage;
      fireDamage = attack.fireDamage;
      break;
    case 'summon':
      break;
  }
  return {
    type: 'bossAttack',
    attackId,
    attackKind: boss.attackKind,
    x: boss.x,
    y: boss.y,
    angle,
    startedAtMs: serverTimeMs,
    impactAtMs: serverTimeMs + boss.attackImpactMs,
    radius: radiusPx,
    arcDeg,
    damage,
    fireDamage,
    knockback: knockbackPx,
  };
}

export interface BossImpactTarget {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

export interface BossImpactEffect {
  /** Positive HP the client's health helper must remove. */
  readonly damage: number;
  readonly knockback: { readonly x: number; readonly y: number };
}

/** The real impact calculation shared by the game loop and its unit tests (F5). */
export function bossImpactFor(
  attack: BossAttackMessage,
  target: BossImpactTarget,
): BossImpactEffect | null {
  if (!bossAttackHitsPlayer(attack, target.x, target.y, target.radiusPx)) {
    return null;
  }
  return {
    damage: attack.damage,
    knockback: bossKnockbackVector(attack, target.x, target.y),
  };
}

/** Due-time plus once-per-attack guard used before applying an impact (F5). */
export function bossImpactDue(
  attack: BossAttackMessage,
  nowMs: number,
  offsetMs: number,
  appliedIds: ReadonlySet<number>,
): boolean {
  return nowMs + offsetMs >= attack.impactAtMs && !appliedIds.has(attack.attackId);
}

/**
 * The complete per-attack resolution: timing, once-only marking, and geometry.
 * The game loop calls this, so tests exercise the very path that touches HP.
 */
export function resolveBossImpact(
  attack: BossAttackMessage,
  nowMs: number,
  offsetMs: number,
  appliedIds: Set<number>,
  target: BossImpactTarget,
): BossImpactEffect | null {
  if (!bossImpactDue(attack, nowMs, offsetMs, appliedIds)) {
    return null;
  }
  appliedIds.add(attack.attackId);
  return bossImpactFor(attack, target);
}
