/**
 * Per-frame presentation: ground-effect bursts, actor sync orchestration,
 * camera, and canvas input mapping. Kept separate from the simulation so a
 * night's draw order and pointer math can be reasoned about on their own.
 */
import { CAMPSITE, STOKE } from '@emberfall/content';
import { FlareBurstVisual, FLARE_BURST_MS } from '../render/playfield';

import { PLAYFIELD_HEIGHT_PX, PLAYFIELD_WIDTH_PX } from './constants';
import type { GameInternals } from './game-types';
import { attachFlareBurst } from './world-layers';

/** A dawn flare fired: show one fire-anchored ring on the ground layer. */
export function showFlareBurst(self: GameInternals, charge: number, tier: number): void {
  if (!Number.isFinite(charge) || charge <= 0) {
    return;
  }
  const visual = new FlareBurstVisual();
  visual.container.position.set(CAMPSITE.fire.x, CAMPSITE.fire.y);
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

/** Draws one frame: effects, actors, fire, camera, and shake in that order. */
export function renderWorld(self: GameInternals, nowMs: number, deltaMS: number): void {
  for (const [id, untilMs] of self.reviveBursts) {
    if (untilMs <= nowMs) {
      self.reviveBursts.delete(id);
    }
  }

  updateFlareBursts(self, nowMs);

  const stoke = self.getStokeState(nowMs);
  self.stokeArc.setProgress(stoke.charge / STOKE.maxCharge, stoke.charging || self.stokeEligible);

  self.entities.syncPlayers(nowMs);
  self.entities.updateHelpPing(nowMs);
  self.combat.updateVisuals(nowMs);

  self.boss.applyImpact(nowMs);
  self.entities.syncEnemies(nowMs);
  self.boss.sync(nowMs);
  self.boss.updateBursts(nowMs);
  self.entities.syncEmbers(nowMs);
  self.entities.syncGlobs();
  self.arena?.fire.update(nowMs);

  self.camera.update(
    { x: self.localState.x, y: self.localState.y },
    CAMPSITE,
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
