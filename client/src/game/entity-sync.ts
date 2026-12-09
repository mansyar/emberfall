/**
 * Snapshot-to-visual synchronization for players, enemies, embers, and globs,
 * plus the readability tells and revive presentation derived from that state.
 */
import { CINDER, enemyByKind, REVIVE, SHADE, SPITTER } from '@emberfall/content';
import { NIGHT_PHASE, type RosterEntry, type SnapshotEnemy } from '@emberfall/shared';
import { resolveTell, type EnemyTell } from '../render/actors';
import { EmberVisual, EnemyVisual, GlobVisual } from '../render/fx';
import { createHelpPingMarker } from '../render/markers';
import { bleedoutRingRatio, PlayerVisual, type PlayerReviveState } from '../render/playfield';

import { PLAYER_RADIUS_PX } from './constants';
import type { EnemyVisualShape, GameInternals } from './visuals-types';
import type { InterpolatedEnemy } from './interpolation';
import { helpPingRemainingMs } from './revive';
import {
  createVisualMotion,
  smoothVisualMotion,
  stepLocalMotion,
  stepVisualMotion,
} from './visual-motion';

/** Ignited actors emit at most 3 times per second (NFR-4 flash rule). */
export const BURN_EMIT_INTERVAL_MS = 1000 / 3;

export function burnGateKey(kind: 'enemy' | 'boss', id: number | string): string {
  return `${kind}:${id}`;
}

/**
 * Pure selector for burning actors whose ember emission is due. The caller
 * records the emission time in the gate map so flashes never exceed 3 Hz.
 */
export function dueBurnIds(
  enemies: readonly InterpolatedEnemy[],
  bossBurning: boolean,
  nowMs: number,
  gateAtMs: ReadonlyMap<string, number>,
): { readonly enemyIds: readonly number[]; readonly bossDue: boolean } {
  const enemyIds: number[] = [];
  for (const enemy of enemies) {
    if (!enemy.burning) {
      continue;
    }
    const key = burnGateKey('enemy', enemy.id);
    const lastMs = gateAtMs.get(key);
    if (lastMs === undefined || nowMs - lastMs >= BURN_EMIT_INTERVAL_MS) {
      enemyIds.push(enemy.id);
    }
  }
  const bossLastMs = gateAtMs.get(burnGateKey('boss', 'boss'));
  const bossDue =
    bossBurning && (bossLastMs === undefined || nowMs - bossLastMs >= BURN_EMIT_INTERVAL_MS);
  return { enemyIds, bossDue };
}

export class EntitySync {
  constructor(private readonly self: GameInternals) {}

  /** Replaces the roster, keeping existing avatars so colors never flicker. */
  applyRoster(roster: readonly RosterEntry[]): void {
    const self = this.self;
    const present = new Set(roster.map((entry) => entry.id));

    for (const [id, visual] of self.visuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      self.visuals.delete(id);
      self.remoteMotion.delete(id);
      self.playerColors.remove(id);
    }

    for (const [slot, entry] of roster.entries()) {
      self.rosterSlots.set(entry.id, slot);
      const visual = this.ensureVisual(entry.id, entry.displayName);
      if (entry.id === self.localPlayerId) {
        visual.setPosition(self.localState.x, self.localState.y);
        visual.setAim(self.aimRad);
      }
    }
  }

  private ensureVisual(id: string, name: string): PlayerVisual {
    const existing = this.self.visuals.get(id);
    if (existing !== undefined) {
      existing.setName(name);
      return existing;
    }
    const visual = new PlayerVisual(
      name,
      this.self.playerColors.colorFor(id, this.self.rosterSlots.get(id)),
      this.self.artLoader,
    );
    this.self.visuals.set(id, visual);
    this.self.playerLayer.addChild(visual.container);
    return visual;
  }

  /** Local velocity comes from the actual rendered movement delta. */
  updateLocalMotion(nowMs: number, visual: PlayerVisual): void {
    const self = this.self;
    visual.setMotion(
      stepLocalMotion(
        self.localMotion,
        nowMs,
        self.localState.x,
        self.localState.y,
        self.localState.vx,
        self.localState.vy,
        self.reducedMotion,
      ),
    );
  }

  private updateRemoteMotion(
    visual: PlayerVisual,
    id: string,
    x: number,
    y: number,
    nowMs: number,
  ): void {
    const self = this.self;
    let motion = self.remoteMotion.get(id);
    if (motion === undefined) {
      motion = createVisualMotion(id, x, y, nowMs);
      self.remoteMotion.set(id, motion);
    } else {
      smoothVisualMotion(motion, x, y, nowMs);
    }
    visual.setMotion(stepVisualMotion(motion, nowMs, self.reducedMotion));
  }

  private updateEnemyMotion(
    visual: EnemyVisualShape,
    id: number,
    x: number,
    y: number,
    nowMs: number,
  ): void {
    const self = this.self;
    let motion = self.enemyMotion.get(id);
    if (motion === undefined) {
      motion = createVisualMotion(`enemy:${id}`, x, y, nowMs);
      self.enemyMotion.set(id, motion);
    } else {
      smoothVisualMotion(motion, x, y, nowMs);
    }
    visual.setMotion(stepVisualMotion(motion, nowMs, self.reducedMotion));
  }

  /** Reuses one visual per enemy id, rebuilding when kind or max HP changes. */
  syncEnemies(nowMs: number): void {
    const self = this.self;
    const present = new Set<number>();
    const enemies = self.timeline.sampleEnemies(nowMs);
    for (const enemy of enemies) {
      present.add(enemy.id);
      const definition = enemyByKind(enemy.kind) ?? SHADE;
      let visual = self.enemyVisuals.get(enemy.id);
      if (
        visual !== undefined &&
        (visual.kind !== definition.kind || self.enemyVisualMaxHp.get(visual) !== enemy.maxHp)
      ) {
        visual.container.removeFromParent();
        visual.destroy();
        visual = undefined;
      }
      if (visual === undefined) {
        visual = new EnemyVisual(
          definition.kind,
          enemy.maxHp,
          definition.radius,
          self.artLoader,
          self.reducedMotion,
          self.highContrastOutlines,
        );
        self.enemyVisualMaxHp.set(visual, enemy.maxHp);
        self.enemyVisuals.set(enemy.id, visual);
        self.enemyLayer.addChild(visual.container);
        self.vfx?.emit('spawn', enemy.x, enemy.y);
      }
      visual.setState(enemy.x, enemy.y, enemy.hp, enemy.maxHp);
      this.updateEnemyMotion(visual, enemy.id, enemy.x, enemy.y, nowMs);
      const tell = this.tellFor(enemy, definition.radius);
      visual.setTell(tell.kind, tell.angleRad);
      visual.update(nowMs);
    }

    // Burning enemies and the boss shed rising embers. The shared gate keeps
    // the flash cadence below the 3 Hz accessibility limit (NFR-4).
    const due = dueBurnIds(enemies, self.latestBoss?.burning ?? false, nowMs, self.burnGateAtMs);
    for (const id of due.enemyIds) {
      const visual = self.enemyVisuals.get(id);
      if (visual !== undefined) {
        self.vfx?.emit('burn', visual.container.x, visual.container.y);
      }
      self.burnGateAtMs.set(burnGateKey('enemy', id), nowMs);
    }
    if (due.bossDue && self.bossVisual !== null) {
      self.vfx?.emit('burn', self.bossVisual.container.x, self.bossVisual.container.y);
      self.burnGateAtMs.set(burnGateKey('boss', 'boss'), nowMs);
    }

    for (const [id, visual] of self.enemyVisuals) {
      if (present.has(id)) {
        continue;
      }
      if (!self.ended && self.phase === NIGHT_PHASE.night) {
        self.vfx?.emit('death', visual.container.x, visual.container.y);
      }
      visual.container.removeFromParent();
      visual.destroy();
      self.enemyVisuals.delete(id);
      self.enemyMotion.delete(id);
      self.burnGateAtMs.delete(burnGateKey('enemy', id));
    }
  }

  /**
   * Readability tell from simulation-visible state only. Priority is
   * fuse > contact > aim > none; it never predicts or changes an attack.
   */
  private tellFor(
    enemy: Omit<SnapshotEnemy, 'burning'>,
    radiusPx: number,
  ): { kind: EnemyTell; angleRad: number } {
    const self = this.self;
    let contact = false;
    let nearestDistance = Number.POSITIVE_INFINITY;
    let nearestX = enemy.x;
    let nearestY = enemy.y;
    const contactRangePx = radiusPx + PLAYER_RADIUS_PX + 4;

    for (const player of self.latestPlayers) {
      if (player.downed || player.hp <= 0) {
        continue;
      }
      const dx = player.x - enemy.x;
      const dy = player.y - enemy.y;
      const distance = Math.hypot(dx, dy);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestX = player.x;
        nearestY = player.y;
      }
      if (distance <= contactRangePx) {
        contact = true;
      }
    }

    const aim = enemy.kind === SPITTER.kind && nearestDistance <= 320;

    let fuse = false;
    if (enemy.kind === CINDER.kind) {
      const motion = self.enemyMotion.get(enemy.id);
      const speed =
        motion === undefined ? Number.POSITIVE_INFINITY : Math.hypot(motion.vx, motion.vy);
      const fireDistance = Math.hypot(
        enemy.x - self.arenaContent.fire.x,
        enemy.y - self.arenaContent.fire.y,
      );
      fuse = fireDistance <= 30 && speed < 20;
    }

    return {
      kind: resolveTell({ fuse, contact, aim }),
      angleRad: Math.atan2(nearestY - enemy.y, nearestX - enemy.x),
    };
  }

  /** Dropped embers are decorative here; the server owns pickup and carry. */
  syncEmbers(nowMs: number): void {
    const self = this.self;
    const present = new Set<number>();
    for (const ember of self.latestEmbers) {
      present.add(ember.id);
      let visual = self.emberVisuals.get(ember.id);
      if (visual === undefined) {
        visual = new EmberVisual(self.artLoader, self.reducedMotion);
        self.emberVisuals.set(ember.id, visual);
        self.emberLayer.addChild(visual.container);
        self.vfx?.emit('ember', ember.x, ember.y);
      }
      visual.setPosition(ember.x, ember.y);
      visual.update(nowMs);
    }
    for (const [id, visual] of self.emberVisuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      self.emberVisuals.delete(id);
    }
  }

  /** Spitter globs in flight; damage arrives as an `enemyContact`. */
  syncGlobs(): void {
    const self = this.self;
    const present = new Set<number>();
    for (const glob of self.latestGlobs) {
      present.add(glob.id);
      let visual = self.globVisuals.get(glob.id);
      if (visual === undefined) {
        visual = new GlobVisual(glob.radius, self.artLoader);
        self.globVisuals.set(glob.id, visual);
        self.globLayer.addChild(visual.container);
      }
      visual.setPosition(glob.x, glob.y);
    }
    for (const [id, visual] of self.globVisuals) {
      if (present.has(id)) {
        continue;
      }
      visual.container.removeFromParent();
      visual.destroy();
      self.globVisuals.delete(id);
    }
  }

  /** Per-avatar revive visuals: local state for us, the snapshot for everyone else. */
  reviveStateFor(id: string, nowMs: number): PlayerReviveState {
    const self = this.self;
    const isLocal = id === self.localPlayerId;
    const snapshot = isLocal ? undefined : self.latestPlayers.find((player) => player.id === id);
    const downed = isLocal ? self.health.downed : (snapshot?.downed ?? false);
    const bleedoutMs = isLocal ? self.bleedoutMs : (snapshot?.bleedoutMs ?? 0);
    return {
      downed,
      bleedoutRatio: downed ? bleedoutRingRatio(bleedoutMs, REVIVE.bleedoutMs) : 0,
      reviveRatio:
        self.revive.targetId === id && self.revive.durationMs > 0
          ? Math.min(1, self.revive.progressMs / self.revive.durationMs)
          : 0,
      burstRatio: this.reviveBurstRatio(id, nowMs),
      reducedMotion: self.reducedMotion,
    };
  }

  private reviveBurstRatio(id: string, nowMs: number): number | null {
    const untilMs = this.self.reviveBursts.get(id);
    if (untilMs === undefined) {
      return null;
    }
    const ratio = (untilMs - nowMs) / REVIVE_BURST_MS;
    if (ratio <= 0) {
      this.self.reviveBursts.delete(id);
      return null;
    }
    return Math.min(1, ratio);
  }

  /** A revive completed: ring the target's avatar for 450 ms. */
  showReviveBurst(targetId: string): void {
    this.self.reviveBursts.set(targetId, performance.now() + REVIVE_BURST_MS);
  }

  /** A downed player pinged: replace the previous marker, anchored in the world. */
  showHelpPing(x: number, y: number): void {
    this.clearHelpPing();
    const marker = createHelpPingMarker(this.self.reducedMotion);
    marker.container.position.set(x, y);
    this.self.effectLayer.addChild(marker.container);
    this.self.helpPing = { marker, untilMs: performance.now() + REVIVE.pingTtlMs };
  }

  clearHelpPing(): void {
    const ping = this.self.helpPing;
    if (ping === null) {
      return;
    }
    ping.marker.container.removeFromParent();
    ping.marker.destroy();
    this.self.helpPing = null;
  }

  updateHelpPing(nowMs: number): void {
    const ping = this.self.helpPing;
    if (ping === null) {
      return;
    }
    const remainingMs = helpPingRemainingMs(ping.untilMs, nowMs);
    if (remainingMs === 0) {
      this.clearHelpPing();
      return;
    }
    ping.marker.setProgress(remainingMs / REVIVE.pingTtlMs);
  }

  /** Player avatars: local plus interpolated remotes. */
  syncPlayers(nowMs: number): void {
    const self = this.self;
    const localVisual = self.visuals.get(self.localPlayerId);
    if (localVisual !== undefined) {
      localVisual.setPosition(self.localState.x, self.localState.y);
      localVisual.setAim(self.aimRad);
      this.updateLocalMotion(nowMs, localVisual);
      localVisual.setReviveState(this.reviveStateFor(self.localPlayerId, nowMs));
    }
    for (const player of self.timeline.sample(nowMs, self.localPlayerId)) {
      const visual = this.ensureVisual(player.id, player.name);
      visual.setPosition(player.x, player.y);
      visual.setAim(player.aim);
      this.updateRemoteMotion(visual, player.id, player.x, player.y, nowMs);
      visual.setReviveState(this.reviveStateFor(player.id, nowMs));
    }
  }

  reset(): void {
    const self = this.self;
    for (const visual of self.enemyVisuals.values()) {
      visual.container.removeFromParent();
      visual.destroy();
    }
    self.enemyVisuals.clear();
    self.enemyMotion.clear();
    for (const visual of self.emberVisuals.values()) {
      visual.container.removeFromParent();
      visual.destroy();
    }
    self.emberVisuals.clear();
    for (const visual of self.globVisuals.values()) {
      visual.container.removeFromParent();
      visual.destroy();
    }
    self.globVisuals.clear();
    self.reviveBursts.clear();
    this.clearHelpPing();
    self.latestPlayers = [];
    self.latestEnemies = [];
    self.latestEmbers = [];
    self.latestGlobs = [];
    self.burnGateAtMs.clear();
  }

  destroy(): void {
    const self = this.self;
    for (const visual of self.visuals.values()) {
      visual.destroy();
    }
    self.visuals.clear();
    for (const visual of self.enemyVisuals.values()) {
      visual.destroy();
    }
    self.enemyVisuals.clear();
    for (const visual of self.emberVisuals.values()) {
      visual.destroy();
    }
    self.emberVisuals.clear();
    for (const visual of self.globVisuals.values()) {
      visual.destroy();
    }
    self.globVisuals.clear();
    this.clearHelpPing();
  }
}

const REVIVE_BURST_MS = 450;
