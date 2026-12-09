/**
 * Client-owned firing, projectiles, and hit/contact feedback (GDD §16).
 * The server still validates sequence and damage; this controller only drives
 * local visuals and reports.
 */
import { enemyByKind, REVIVE, SHADE, WARDEN, weaponByWireId } from '@emberfall/content';
import {
  BOSS_STATE,
  type ChainArcMessage,
  type HitResultMessage,
  type ShotEventMessage,
} from '@emberfall/shared';
import { CRIT_CUE } from '../audio/events';
import { showCritAccent } from './presentation';
import {
  ChainArcVisual,
  ConeBurstVisual,
  CRIT_HIT_STOP_MS,
  ProjectileVisual,
  ShotTrailVisual,
} from '../render/fx';

import { canFire, consumeRound, fireCooldownMs, isCooldownWeapon, reloadDurationMs } from './ammo';
import { moveWithCollision } from './collision';
import { KILL_HIT_STOP_MS, PISTOL_MUZZLE_OFFSET_PX, PLAYER_RADIUS_PX } from './constants';
import type { ResolvedConditions } from './conditions';
import { critFeedback } from './feedback';
import type { ContactPoint } from './health';
import { applyContact, clearShield } from './health';
import type { LocalShot } from './core-types';
import type { ChainArc, ConeBurst, GameInternals, Trail } from './visuals-types';
import {
  advanceProjectile,
  pelletAngles,
  projectileEnvironment,
  type Projectile,
  type ProjectileTarget,
  type ProjectileWeaponParams,
} from './projectiles';
import { bleedoutOnDown } from './revive';

/** The single local-damage path shared by enemy contacts and boss impacts. */
export function applyLocalContact(
  self: GameInternals,
  contact: ContactPoint,
  knockbackPx: { x: number; y: number } = { x: 0, y: 0 },
): void {
  if (self.ended || self.debugInvulnerable) {
    return;
  }
  const wasDowned = self.health.downed;
  let next = applyContact(
    self.health,
    { x: self.localState.x, y: self.localState.y },
    contact,
    PLAYER_RADIUS_PX,
  );
  if (next.downed && (next.shield ?? 0) > 0) {
    // Downing always drops the temporary overshield.
    next = clearShield(next);
  }
  // Arm the optimistic bleedout on the alive-to-down edge; until the next
  // snapshot a zeroed timer would read as spectating and freeze the wisp.
  const armedMs = bleedoutOnDown(wasDowned, next.downed, REVIVE.bleedoutMs);
  if (armedMs !== null) {
    self.bleedoutMs = armedMs;
  }
  if (next !== self.health) {
    self.lastDamageAtMs = performance.now();
    self.vfx?.emit('hit', self.localState.x, self.localState.y);
    if (next.hp < self.health.hp) {
      self.audio?.playCue('player.hurt');
      self.damagedThisFrame = true;
      if (knockbackPx.x !== 0 || knockbackPx.y !== 0) {
        const pushed = moveWithCollision(
          { x: self.localState.x, y: self.localState.y },
          { x: self.localState.x + knockbackPx.x, y: self.localState.y + knockbackPx.y },
          PLAYER_RADIUS_PX,
          self.arenaContent,
        );
        self.localState = { ...self.localState, x: pushed.x, y: pushed.y };
      }
    }
  }
  self.health = next;
}

export class CombatController {
  /** Injectable so a unit test can force a crit without touching Math.random. */
  constructor(
    private readonly self: GameInternals,
    private readonly rng: () => number = Math.random,
  ) {}

  /** Another player fired: draw the firing weapon's trail unless it is our own. */
  handleShotEvent(message: ShotEventMessage): void {
    if (message.playerId === this.self.localPlayerId) {
      return;
    }
    const weapon = weaponByWireId(message.weaponId);
    this.self.audio?.playWeaponFire(weapon?.id ?? 'ember_pistol', { remote: true });
    if (weapon?.kind === 'cone') {
      // Remote flame cones get the same muzzle burst and embers as local ones.
      const visual = new ConeBurstVisual(
        message.x,
        message.y,
        message.aim,
        performance.now(),
        weapon.range,
        weapon.coneAngleDeg ?? 50,
      );
      this.self.effectLayer.addChild(visual.container);
      this.self.coneBursts.push({ visual });
      this.self.vfx?.emit('cone', message.x, message.y, message.aim);
      return;
    }
    const projectile =
      weapon?.kind === 'projectile' || weapon?.kind === 'chain' ? weapon : undefined;
    const visual = new ShotTrailVisual(
      message.x,
      message.y,
      message.aim,
      performance.now(),
      weapon?.id ?? 'ember_pistol',
      projectile?.pellets ?? 1,
      projectile?.spreadDeg ?? 0,
    );
    this.self.effectLayer.addChild(visual.container);
    this.self.trails.push({ visual });
  }

  /** Server-confirmed chain lightning: one jagged arc per consecutive pair. */
  handleChainArc(message: ChainArcMessage): void {
    if (message.points.length < 2) {
      return;
    }
    const visual = new ChainArcVisual(message.points, performance.now());
    this.self.effectLayer.addChild(visual.container);
    this.self.chainArcs.push({ visual });
  }

  /** Accepted hits flash the enemy; a kill adds a short hit-stop and trauma. */
  handleHitResult(result: HitResultMessage): void {
    if (!result.accepted) {
      return;
    }
    // A hitResult is sent only to the reporting client, so every hit is local.
    this.self.audio?.playCue(result.killed ? 'combat.enemy_death' : 'combat.hit');
    const nowMs = performance.now();
    const crit = this.self.lastHitCrit && nowMs - this.self.lastHitCritAtMs < 1000;
    if (crit) {
      this.self.audio?.playCue(CRIT_CUE);
      this.self.hitStopUntilMs = Math.max(this.self.hitStopUntilMs, nowMs + CRIT_HIT_STOP_MS);
    }
    if (this.self.latestBoss?.id === result.enemyId) {
      // Boss hits have no enemyVisuals entry; spark at the boss instead of
      // falling through to the local avatar's position.
      const boss = this.self.latestBoss;
      this.self.bossVisual?.flash(nowMs);
      const x = this.self.bossVisual?.container.x ?? boss.x;
      const y = this.self.bossVisual?.container.y ?? boss.y;
      this.self.vfx?.emit('hit', x, y);
      if (crit) {
        this.self.vfx?.emit('crit', x, y);
        showCritAccent(this.self, x, y, nowMs);
      }
      if (result.killed) {
        this.self.hitStopUntilMs = nowMs + KILL_HIT_STOP_MS;
        this.self.shake.addTrauma(0.6);
      }
      return;
    }
    const visual = this.self.enemyVisuals.get(result.enemyId);
    const snapshot = this.self.latestEnemies.find((enemy) => enemy.id === result.enemyId);
    const x = visual?.container.x ?? snapshot?.x ?? this.self.localState.x;
    const y = visual?.container.y ?? snapshot?.y ?? this.self.localState.y;
    visual?.flash(nowMs);
    this.self.vfx?.emit('impact', x, y);
    this.self.vfx?.emit('hit', x, y);
    if (crit) {
      this.self.vfx?.emit('crit', x, y);
      showCritAccent(this.self, x, y, nowMs);
    }
    if (result.killed) {
      this.self.hitStopUntilMs = nowMs + KILL_HIT_STOP_MS;
      this.self.shake.addTrauma(0.6);
      this.self.vfx?.emit('death', x, y);
    }
  }

  /** Consumes one round and launches a locally simulated projectile. */
  tryFire(nowMs: number, conditions: ResolvedConditions, damageMultiplier: number = 1): void {
    const self = this.self;
    // A weapon change cancels the previous weapon's stream: drop its pending
    // cone visuals and let the new weapon fire immediately. Reloads are already
    // cancelled by the magazine swap in `equipWeapon`.
    if (self.combatWeaponId !== self.stats.weaponId) {
      self.combatWeaponId = self.stats.weaponId;
      self.nextFireAtMs = 0;
      this.clearConeBursts();
    }
    if (nowMs < self.nextFireAtMs || !canFire(self.ammo, nowMs)) {
      return;
    }
    // Dawn Bell has an empty magazine: it fires on its own cooldown and never
    // reloads. The server resolves its pulse and broadcasts the bellPulse.
    const cooldownWeapon = isCooldownWeapon(self.ammo);
    self.nextFireAtMs =
      nowMs +
      (cooldownWeapon
        ? fireCooldownMs(conditions.fireRatePerSecond)
        : 1000 / conditions.fireRatePerSecond);
    if (!cooldownWeapon) {
      const reloadMs = reloadDurationMs(self.isInsideLight(), self.stats.reloadMs);
      self.ammo = consumeRound(self.ammo, nowMs, reloadMs);
    }

    const muzzleX = self.localState.x + Math.cos(self.aimRad) * PISTOL_MUZZLE_OFFSET_PX;
    const muzzleY = self.localState.y + Math.sin(self.aimRad) * PISTOL_MUZZLE_OFFSET_PX;
    self.vfx?.emit('muzzle', muzzleX, muzzleY, self.aimRad);
    const seq = self.nextSeq();

    self.callbacks.sendShot({
      seq,
      x: muzzleX,
      y: muzzleY,
      aim: self.aimRad,
      weaponId: self.stats.weaponWireId,
    });
    // The confirmed bellPulse plays the chime; firing locally must not double it.
    if (!cooldownWeapon) {
      self.audio?.playWeaponFire(self.stats.weaponId);
    }

    if (cooldownWeapon) {
      // No local projectile: the server's `bellPulse` is the source of the heal
      // and the Phase 5 renderer draws the ring from that confirmed event.
      return;
    }

    if (self.stats.weaponKind === 'cone') {
      // The server resolves the cone; the client only draws it. No projectile
      // is spawned locally, so the snapshot stays the single source of hits.
      const visual = new ConeBurstVisual(
        muzzleX,
        muzzleY,
        self.aimRad,
        nowMs,
        self.stats.range,
        self.stats.coneAngleDeg,
      );
      self.effectLayer.addChild(visual.container);
      self.coneBursts.push({ visual });
      self.vfx?.emit('cone', muzzleX, muzzleY, self.aimRad);
      return;
    }

    // One shot on the wire, one projectile per pellet. Each pellet captures the
    // active weapon's parameters now, so a mid-flight swap cannot change it.
    const weapon: ProjectileWeaponParams = {
      weaponId: self.stats.weaponId,
      speedPxPerSec: self.stats.projectileSpeed,
      rangePx: self.stats.range,
      radiusPx: self.stats.projectileRadius,
      damage: conditions.damage * damageMultiplier,
      // Chain Spark's `basePierce` is converted to server-side chain hops; the
      // primary bolt must stop at its first hit or hops would double-trigger.
      pierce: self.stats.weaponKind === 'chain' ? 0 : self.stats.pierce,
      critChance: self.stats.critChance,
      critMultiplier: self.stats.critMultiplier,
    };
    for (const aim of pelletAngles(self.aimRad, self.stats.pellets, self.stats.spreadDeg)) {
      const projectile: Projectile = {
        uid: self.nextProjectileUid,
        seq,
        x: muzzleX,
        y: muzzleY,
        aim,
        travelledPx: 0,
        hits: [],
        weapon,
      };
      self.nextProjectileUid += 1;
      self.projectiles.push({ projectile });

      const visual = new ProjectileVisual(projectile.aim, self.artLoader, weapon.weaponId);
      visual.setPosition(projectile.x, projectile.y);
      self.projectileVisuals.set(projectile.uid, visual);
      self.projectileLayer.addChild(visual.container);
    }
  }

  /** Advances local projectiles against the latest snapshot targets. */
  advance(deltaMS: number): void {
    const self = this.self;
    const targets: ProjectileTarget[] = self.latestEnemies.map((enemy) => ({
      id: enemy.id,
      x: enemy.x,
      y: enemy.y,
      radiusPx: (enemyByKind(enemy.kind) ?? SHADE).radius,
    }));
    // The Warden shares the enemy id space but is not in `latestEnemies`; include
    // it so ordinary player fire can damage it. The warning pose is untargetable.
    if (self.latestBoss !== null && self.latestBoss.state !== BOSS_STATE.warning) {
      targets.push({
        id: self.latestBoss.id,
        x: self.latestBoss.x,
        y: self.latestBoss.y,
        radiusPx: WARDEN.radius,
      });
    }

    const survivors: LocalShot[] = [];
    for (const shot of self.projectiles) {
      const environment = projectileEnvironment(
        shot.projectile.weapon,
        self.arenaContent.obstacles,
        targets,
      );
      const step = advanceProjectile(shot.projectile, deltaMS, environment);
      for (const enemyId of step.hitEnemyIds) {
        // Roll once per direct hit. Burn damage is not a projectile hit and
        // never passes through here, so it cannot inherit the multiplier.
        const feedback = critFeedback(
          this.rng(),
          shot.projectile.weapon.critChance ?? 0,
          shot.projectile.weapon.damage,
          shot.projectile.weapon.critMultiplier ?? 1,
        );
        self.lastHitCrit = feedback.crit;
        self.lastHitCritAtMs = performance.now();
        self.callbacks.sendHit({
          enemyId,
          seq: shot.projectile.seq,
          damage: feedback.damage,
        });
      }
      if (step.projectile !== null) {
        survivors.push({ ...shot, projectile: step.projectile });
        continue;
      }
      const visual = self.projectileVisuals.get(shot.projectile.uid);
      if (visual !== undefined) {
        visual.container.removeFromParent();
        visual.destroy();
        self.projectileVisuals.delete(shot.projectile.uid);
      }
    }
    self.projectiles = survivors;
  }

  /** Per-frame visual updates for projectiles and remote shot trails. */
  updateVisuals(nowMs: number): void {
    const self = this.self;
    for (const shot of self.projectiles) {
      self.projectileVisuals
        .get(shot.projectile.uid)
        ?.setPosition(shot.projectile.x, shot.projectile.y);
    }
    const liveTrails: Trail[] = [];
    for (const trail of self.trails) {
      trail.visual.update(nowMs);
      if (trail.visual.expired) {
        trail.visual.container.removeFromParent();
        trail.visual.destroy();
        continue;
      }
      liveTrails.push(trail);
    }
    self.trails = liveTrails;

    const liveCones: ConeBurst[] = [];
    for (const cone of self.coneBursts) {
      cone.visual.update(nowMs);
      if (cone.visual.expired) {
        cone.visual.container.removeFromParent();
        cone.visual.destroy();
        continue;
      }
      liveCones.push(cone);
    }
    self.coneBursts = liveCones;

    const liveArcs: ChainArc[] = [];
    for (const arc of self.chainArcs) {
      arc.visual.update(nowMs);
      if (arc.visual.expired) {
        arc.visual.container.removeFromParent();
        arc.visual.destroy();
        continue;
      }
      liveArcs.push(arc);
    }
    self.chainArcs = liveArcs;
  }

  private clearConeBursts(): void {
    for (const cone of this.self.coneBursts) {
      cone.visual.container.removeFromParent();
      cone.visual.destroy();
    }
    this.self.coneBursts = [];
  }

  private clearChainArcs(): void {
    for (const arc of this.self.chainArcs) {
      arc.visual.container.removeFromParent();
      arc.visual.destroy();
    }
    this.self.chainArcs = [];
  }

  /** Drops locally simulated shots and their visuals without touching the app. */
  reset(): void {
    const self = this.self;
    self.projectiles = [];
    for (const visual of self.projectileVisuals.values()) {
      visual.container.removeFromParent();
      visual.destroy();
    }
    self.projectileVisuals.clear();
    for (const trail of self.trails) {
      trail.visual.container.removeFromParent();
      trail.visual.destroy();
    }
    self.trails = [];
    this.clearConeBursts();
    this.clearChainArcs();
  }

  destroy(): void {
    const self = this.self;
    for (const visual of self.projectileVisuals.values()) {
      visual.destroy();
    }
    self.projectileVisuals.clear();
    for (const trail of self.trails) {
      trail.visual.destroy();
    }
    self.trails = [];
    this.clearConeBursts();
    this.clearChainArcs();
  }
}
