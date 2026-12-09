/**
 * Boss telegraph, impact, and burst presentation. The pure attack/tell maths
 * lives in `boss.ts`; this controller owns the Pixi visuals and the once-only
 * scheduling state that the frame loop mutates.
 */
import { BOSS_ATTACK_KIND, type BossAttackMessage, type SnapshotMessage } from '@emberfall/shared';
import { BossBurstVisual, BOSS_BURST_MS, BossVisual } from '../render/boss';

import {
  bossAttackHasImpact,
  bossFxEvents,
  bossImpactDue,
  resolveBossImpact,
  shouldCancelBossAttack,
  synthesizeBossAttack,
} from './boss';
import { applyLocalContact } from './combat-controller';
import { PLAYER_RADIUS_PX } from './constants';
import type { PendingBossAttack } from './core-types';
import type { GameInternals } from './visuals-types';

type BurstKind = 'shatter' | 'death';

export class BossController {
  /**
   * Sequential attacks (the Gaunt's three grave circles) keep every event
   * until its own impact. `latestBossAttack` mirrors the newest one for the
   * telegraph; the older events stay here so none of their hits are lost when
   * the next circle is broadcast at the previous circle's impact.
   */
  private readonly queuedAttacks: PendingBossAttack[] = [];

  constructor(private readonly self: GameInternals) {}

  private addAttack(pending: PendingBossAttack): void {
    this.queuedAttacks.push(pending);
    this.self.latestBossAttack = pending;
  }

  private clearAttacks(): void {
    this.queuedAttacks.length = 0;
    this.self.latestBossAttack = null;
  }

  /** Applies the boss portion of a snapshot: FX, cancellation, and synthesis. */
  noteSnapshot(message: SnapshotMessage): void {
    const self = this.self;
    const bossFx = bossFxEvents(self.latestBoss, message.boss);
    self.previousBoss = self.latestBoss;
    self.latestBoss = message.boss;
    if (bossFx.shatter && message.boss !== null) {
      this.showBurst('shatter', message.boss.x, message.boss.y);
      self.vfx?.emit('impact', message.boss.x, message.boss.y);
    }
    if (bossFx.death !== null) {
      this.showBurst('death', bossFx.death.x, bossFx.death.y);
      self.vfx?.emit('death', bossFx.death.x, bossFx.death.y);
      this.clearAttacks();
    }
    // A snapshot showing the boss gone, no attack, or a different active kind
    // cancels the local windup; a same-kind snapshot does not (F1).
    if (shouldCancelBossAttack(message.boss, self.latestBossAttack?.message ?? null)) {
      this.clearAttacks();
    }
    // A mid-join client never receives the start event; rebuild the tell from
    // the snapshot itself. Synthesis happens only after the cancel check, so a
    // none snapshot can never resurrect a canceled attack (F2).
    if (
      self.latestBossAttack === null &&
      message.boss !== null &&
      message.boss.attackKind !== BOSS_ATTACK_KIND.none
    ) {
      const synthesized = synthesizeBossAttack(
        message.boss,
        message.serverTimeMs,
        self.nextLocalBossAttackId,
        self.arenaContent,
      );
      if (synthesized !== null) {
        self.nextLocalBossAttackId -= 1;
        this.addAttack({ message: synthesized, localReceivedAtMs: performance.now() });
      }
    }
  }

  /** Server attack broadcast: scheduled on the local clock, resolved at impact. */
  pushAttack(message: BossAttackMessage, localReceivedAtMs: number): void {
    const self = this.self;
    if (!self.serverTimeOffsetKnown) {
      self.serverTimeOffsetMs = message.startedAtMs - localReceivedAtMs;
    }
    if (this.queuedAttacks.some((pending) => pending.message.attackId === message.attackId)) {
      return;
    }
    // Synthesized tells are provisional: a real server event supersedes the
    // synthesized entry for the SAME attack, carrying over its applied marker
    // so one attack can never damage twice. Match by kind and impact time:
    // an applied synthesized entry for the previous triple_grave circle (still
    // queued until prune) must never mark the distinct next circle applied.
    for (let index = this.queuedAttacks.length - 1; index >= 0; index -= 1) {
      const pending = this.queuedAttacks[index];
      if (pending === undefined || pending.message.attackId >= 0) {
        continue;
      }
      if (
        pending.message.attackKind !== message.attackKind ||
        pending.message.impactAtMs !== message.impactAtMs
      ) {
        continue;
      }
      if (self.appliedBossAttacks.has(pending.message.attackId)) {
        self.appliedBossAttacks.add(message.attackId);
      }
      this.queuedAttacks.splice(index, 1);
    }
    this.addAttack({ message, localReceivedAtMs });
  }

  applyImpact(nowMs: number): void {
    // Every queued circle resolves independently: the once-only guard lives in
    // `appliedBossAttacks`, so no circle needs the queue to be replaced first.
    for (const pending of this.queuedAttacks) {
      this.resolveImpact(pending, nowMs);
    }
    // Defensive fallback for state injected without going through pushAttack.
    if (this.queuedAttacks.length === 0 && this.self.latestBossAttack !== null) {
      this.resolveImpact(this.self.latestBossAttack, nowMs);
    }
  }

  private resolveImpact(pending: PendingBossAttack, nowMs: number): void {
    const self = this.self;
    const attack = pending.message;
    // resolveBossImpact marks the id applied before it checks geometry, so this
    // pre-check fires the impact cue once even when the player dodged the AoE.
    const resolvedImpact =
      bossAttackHasImpact(attack) &&
      bossImpactDue(attack, nowMs, self.serverTimeOffsetMs, self.appliedBossAttacks);
    const effect = resolveBossImpact(
      attack,
      nowMs,
      self.serverTimeOffsetMs,
      self.appliedBossAttacks,
      { x: self.localState.x, y: self.localState.y, radiusPx: PLAYER_RADIUS_PX },
    );
    if (resolvedImpact) {
      self.audio?.playCue('boss.impact');
    }
    if (effect === null) {
      return;
    }
    applyLocalContact(
      self,
      { x: attack.x, y: attack.y, radius: attack.radius, damage: effect.damage },
      effect.knockback,
    );
  }

  /** A shield shatter or boss death: one short expanding ring at its position. */
  showBurst(kind: BurstKind, x: number, y: number): void {
    const visual = new BossBurstVisual(kind);
    visual.container.position.set(x, y);
    visual.setProgress(0, this.self.reducedMotion);
    this.self.bossLayer.addChild(visual.container);
    this.self.bossBursts.push({ visual, untilMs: performance.now() + BOSS_BURST_MS });
  }

  updateBursts(nowMs: number): void {
    const self = this.self;
    for (let index = self.bossBursts.length - 1; index >= 0; index -= 1) {
      const burst = self.bossBursts[index];
      if (burst === undefined) {
        continue;
      }
      const ratio = (burst.untilMs - nowMs) / BOSS_BURST_MS;
      if (ratio <= 0) {
        burst.visual.container.removeFromParent();
        burst.visual.destroy();
        self.bossBursts.splice(index, 1);
        continue;
      }
      burst.visual.setProgress(1 - ratio, self.reducedMotion);
    }
  }

  /** The boss visual is created lazily and removed as soon as the boss leaves. */
  sync(nowMs: number): void {
    const self = this.self;
    const boss = self.latestBoss;
    if (boss === null) {
      this.clear();
      return;
    }
    let visual = self.bossVisual;
    if (visual !== null && visual.kind !== boss.kind) {
      this.clear();
      visual = null;
    }
    if (visual === null) {
      visual = new BossVisual(boss.kind, self.artLoader, self.reducedMotion);
      self.bossVisual = visual;
      self.bossLayer.addChild(visual.telegraph, visual.container);
    }
    visual.setState(nowMs, boss);
    visual.setAttack(nowMs, self.serverTimeOffsetMs, self.latestBossAttack?.message ?? null);
    // Keep later circles live while pruning ones whose impact is long past.
    const serverNowMs = nowMs + self.serverTimeOffsetMs;
    for (let index = this.queuedAttacks.length - 1; index >= 0; index -= 1) {
      const pending = this.queuedAttacks[index];
      if (pending !== undefined && serverNowMs >= pending.message.impactAtMs + 100) {
        this.queuedAttacks.splice(index, 1);
      }
    }
    self.latestBossAttack = this.queuedAttacks[this.queuedAttacks.length - 1] ?? null;
  }

  clear(): void {
    const visual = this.self.bossVisual;
    if (visual === null) {
      return;
    }
    visual.telegraph.removeFromParent();
    visual.container.removeFromParent();
    visual.destroy();
    this.self.bossVisual = null;
  }

  /** Back-to-start-of-night state: no boss, no pending attack, no clock offset. */
  reset(): void {
    const self = this.self;
    this.clear();
    for (const burst of self.bossBursts) {
      burst.visual.container.removeFromParent();
      burst.visual.destroy();
    }
    self.bossBursts.length = 0;
    self.latestBoss = null;
    self.previousBoss = null;
    this.clearAttacks();
    self.appliedBossAttacks.clear();
    self.serverTimeOffsetMs = 0;
    self.serverTimeOffsetKnown = false;
  }

  destroy(): void {
    this.clear();
    for (const burst of this.self.bossBursts) {
      burst.visual.destroy();
    }
    this.self.bossBursts.length = 0;
    this.self.latestBoss = null;
    this.clearAttacks();
  }
}
