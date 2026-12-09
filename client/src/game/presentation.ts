/**
 * Per-frame presentation: ground-effect bursts, actor sync orchestration,
 * camera, and canvas input mapping. Kept separate from the simulation so a
 * night's draw order and pointer math can be reasoned about on their own.
 */
import { STOKE } from '@emberfall/content';
import {
  BELL_PULSE_FADE_MS,
  BellPulseVisual,
  CRIT_SPARK_FADE_MS,
  CritSparkVisual,
} from '../render/fx';
import { createAuraRingMarker, type AuraRingMarker } from '../render/markers';
import { HazardVisual } from '../render/hazards';
import { FlareBurstVisual, FLARE_BURST_MS } from '../render/playfield';

import { PLAYFIELD_HEIGHT_PX, PLAYFIELD_WIDTH_PX } from './constants';
import type { GameInternals } from './visuals-types';
import { attachFlareBurst } from './world-layers';

interface TimedVisual<T> {
  readonly visual: T;
  readonly untilMs: number;
}

interface PresentationFx {
  readonly pulses: TimedVisual<BellPulseVisual>[];
  readonly crits: TimedVisual<CritSparkVisual>[];
  readonly auraRings: Map<string, AuraRingMarker>;
  /** Pooled hazard telegraphs on the ground layer (snapshot carries max 3). */
  readonly hazards: HazardVisual[];
}

/** Transient presentation state lives beside the game, not inside its save data. */
const fxByGame = new WeakMap<GameInternals, PresentationFx>();

function fxOf(self: GameInternals): PresentationFx {
  const existing = fxByGame.get(self);
  if (existing !== undefined) {
    return existing;
  }
  const created: PresentationFx = { pulses: [], crits: [], auraRings: new Map(), hazards: [] };
  fxByGame.set(self, created);
  return created;
}

/** A dawn flare fired: show one fire-anchored ring on the ground layer. */
export function showFlareBurst(self: GameInternals, charge: number, tier: number): void {
  if (!Number.isFinite(charge) || charge <= 0) {
    return;
  }
  const visual = new FlareBurstVisual();
  visual.container.position.set(self.arenaContent.fire.x, self.arenaContent.fire.y);
  visual.setProgress(1, tier, self.reducedMotion);
  attachFlareBurst(self.groundEffectLayer, visual);
  self.flareBursts.push({
    visual,
    untilMs: performance.now() + FLARE_BURST_MS,
    tier,
  });
}

export function updateFlareBursts(self: GameInternals, nowMs: number): void {
  for (let index = self.flareBursts.length - 1; index >= 0; index -= 1) {
    const burst = self.flareBursts[index];
    if (burst === undefined) {
      continue;
    }
    const ratio = (burst.untilMs - nowMs) / FLARE_BURST_MS;
    if (ratio <= 0) {
      burst.visual.container.removeFromParent();
      burst.visual.destroy();
      self.flareBursts.splice(index, 1);
      continue;
    }
    burst.visual.setProgress(ratio, burst.tier, self.reducedMotion);
  }
}

export function clearFlareBursts(self: GameInternals): void {
  for (const burst of self.flareBursts) {
    burst.visual.destroy();
  }
  self.flareBursts.length = 0;
}

/** Turns confirmed bell pulses into expanding geometry rings (FR-10). */
export function updateBellPulseVisuals(self: GameInternals, nowMs: number): void {
  const fx = fxOf(self);
  for (const pulse of self.bellPulses.splice(0)) {
    const visual = new BellPulseVisual(pulse.x, pulse.y, pulse.localReceivedAtMs, pulse.radius);
    visual.container.label = 'bellPulse';
    self.groundEffectLayer.addChild(visual.container);
    fx.pulses.push({ visual, untilMs: visual.expiresAtMs });
  }
  for (let index = fx.pulses.length - 1; index >= 0; index -= 1) {
    const pulse = fx.pulses[index];
    if (pulse === undefined) {
      continue;
    }
    const progress = 1 - (pulse.untilMs - nowMs) / BELL_PULSE_FADE_MS;
    if (progress >= 1) {
      pulse.visual.container.removeFromParent();
      pulse.visual.destroy();
      fx.pulses.splice(index, 1);
      continue;
    }
    pulse.visual.setProgress(progress, self.reducedMotion);
  }
}

/** One short warm spark on an accepted crit; called from the hit path. */
export function showCritAccent(self: GameInternals, x: number, y: number, nowMs: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return;
  }
  const visual = new CritSparkVisual(x, y, nowMs);
  visual.container.label = 'critSpark';
  self.effectLayer.addChild(visual.container);
  fxOf(self).crits.push({ visual, untilMs: visual.expiresAtMs });
}

export function updateCritAccents(self: GameInternals, nowMs: number): void {
  const fx = fxOf(self);
  for (let index = fx.crits.length - 1; index >= 0; index -= 1) {
    const spark = fx.crits[index];
    if (spark === undefined) {
      continue;
    }
    const progress = 1 - (spark.untilMs - nowMs) / CRIT_SPARK_FADE_MS;
    if (progress >= 1) {
      spark.visual.container.removeFromParent();
      spark.visual.destroy();
      fx.crits.splice(index, 1);
      continue;
    }
    spark.visual.setProgress(progress, self.reducedMotion);
  }
}

/** Frost marker on every slowed enemy and on the boss (NFR-4). */
export function updateSlowedActors(self: GameInternals): void {
  const slowedIds = new Set(
    self.latestEnemies.filter((enemy) => enemy.slowed).map((enemy) => enemy.id),
  );
  for (const [id, visual] of self.enemyVisuals) {
    visual.setSlowed(slowedIds.has(id));
  }
  self.bossVisual?.setSlowed(self.latestBoss?.slowed === true);
}

/** 80 px dashed rings on the local and remote holders of Shared Warmth. */
export function updateAuraRings(self: GameInternals, nowMs: number): void {
  const fx = fxOf(self);
  const holders = new Map<string, { x: number; y: number }>();
  if (self.stats.auraRegenPerSecond > 0 && !self.health.downed) {
    holders.set(self.localPlayerId, { x: self.localState.x, y: self.localState.y });
  }
  const sampled = new Map(
    self.timeline.sample(nowMs, self.localPlayerId).map((player) => [player.id, player]),
  );
  for (const player of self.latestPlayers) {
    if (player.id === self.localPlayerId || player.aura !== true || player.downed) {
      continue;
    }
    const position = sampled.get(player.id);
    holders.set(player.id, {
      x: position?.x ?? player.x,
      y: position?.y ?? player.y,
    });
  }

  for (const [id, marker] of fx.auraRings) {
    if (holders.has(id)) {
      continue;
    }
    marker.container.removeFromParent();
    marker.destroy();
    fx.auraRings.delete(id);
  }
  for (const [id, position] of holders) {
    let marker = fx.auraRings.get(id);
    if (marker === undefined) {
      marker = createAuraRingMarker();
      marker.container.label = 'auraRing';
      self.groundEffectLayer.addChild(marker.container);
      fx.auraRings.set(id, marker);
    }
    marker.container.position.set(position.x, position.y);
  }
}

/**
 * Presents the pooled hazard telegraphs from the latest snapshot each frame.
 * `HazardVisual.setHazard` caches the last drawn hazard and skips the redraw
 * while it is unchanged, so `phaseRemainingMs` motion (shrinking debris ring,
 * growing cracks) steps at snapshot cadence rather than being interpolated
 * between snapshots. The snapshot carries at most 3 hazards; the pool grows
 * to that count and surplus visuals are hidden, never leaked.
 */
function updateHazardVisuals(self: GameInternals): void {
  const fx = fxOf(self);
  const hazards = self.latestHazards;
  while (fx.hazards.length < hazards.length) {
    const visual = new HazardVisual();
    visual.container.label = 'hazardTelegraph';
    self.groundEffectLayer.addChild(visual.container);
    fx.hazards.push(visual);
  }
  for (let index = 0; index < fx.hazards.length; index += 1) {
    fx.hazards[index]?.setHazard(hazards[index] ?? null);
  }
}

/** Draws one frame: effects, actors, fire, camera, and shake in that order. */
export function renderWorld(self: GameInternals, nowMs: number, deltaMS: number): void {
  for (const [id, untilMs] of self.reviveBursts) {
    if (untilMs <= nowMs) {
      self.reviveBursts.delete(id);
    }
  }

  updateFlareBursts(self, nowMs);
  updateBellPulseVisuals(self, nowMs);
  updateCritAccents(self, nowMs);
  updateAuraRings(self, nowMs);
  updateHazardVisuals(self);

  const stoke = self.getStokeState(nowMs);
  self.stokeArc.setProgress(stoke.charge / STOKE.maxCharge, stoke.charging || self.stokeEligible);

  self.entities.syncPlayers(nowMs);
  self.entities.updateHelpPing(nowMs);
  self.combat.updateVisuals(nowMs);

  self.boss.applyImpact(nowMs);
  self.entities.syncEnemies(nowMs);
  self.boss.sync(nowMs);
  updateSlowedActors(self);
  self.boss.updateBursts(nowMs);
  self.entities.syncEmbers(nowMs);
  self.entities.syncGlobs();
  self.arena?.fire.update(nowMs);

  self.camera.update(
    { x: self.localState.x, y: self.localState.y },
    self.arenaContent,
    deltaMS,
    self.reducedMotion,
  );
  const shake = self.shake.sample(nowMs);
  self.camera.applyTo(self.world, shake);
}

export function updatePointer(self: GameInternals, event: PointerEvent): void {
  const canvas = self.app?.canvas;
  if (canvas === undefined) {
    return;
  }

  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return;
  }

  self.pointer = {
    x: ((event.clientX - rect.left) / rect.width) * PLAYFIELD_WIDTH_PX,
    y: ((event.clientY - rect.top) / rect.height) * PLAYFIELD_HEIGHT_PX,
  };
}

/** Integer scale keeps the pixel grid crisp; CSS owns the actual size. */
export function resizePlayfield(): void {
  const fit = Math.min(
    window.innerWidth / PLAYFIELD_WIDTH_PX,
    window.innerHeight / PLAYFIELD_HEIGHT_PX,
  );
  const scale = Math.max(1, Math.floor(fit));
  document.documentElement.style.setProperty('--playfield-scale', String(scale));
}
