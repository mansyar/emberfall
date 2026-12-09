/**
 * Local player simulation for one frame: revive/stoke channels, movement,
 * dash, firing, regeneration, and projectile advancement. The client owns this
 * state (GDD §16) and reports shots/hits back to the server.
 */
import { STOKE, presetSettings } from '@emberfall/content';
import { DASH_SPEED, isInsideLight, NIGHT_PHASE } from '@emberfall/shared';
import type { FollowCamera } from '../render/camera';

import { canPlayerAct, canPlayerMove, isSpectating, moveSpeedFor } from './control';
import { moveWithCollision } from './collision';
import { cancelReload, stepAmmo } from './ammo';
import { PLAYER_RADIUS_PX } from './constants';
import { regenRatePerSecond, resolveConditions } from './conditions';
import { beginDash, stepDash } from './dash';
import type { GameInternals } from './visuals-types';
import { auraRegenPerSecond, stepRegen, stepShield } from './health';
import { stepHazardMovement } from './hazards';
import { directionFromInput } from './movement';
import { countDowned, findReviveTarget, lastEmberDamageMultiplier, stepRevive } from './revive';
import { isStokeAvailable, stepStoke } from './stoke';
import type { CombatController } from './combat-controller';

/**
 * World-space aim from a design-space pointer: inverts the camera transform
 * (with this frame's shake) so the shot lands under the crosshair. `null` means
 * the pointer sits exactly on the local player, where the previous aim is kept.
 */
export function aimRadFromPointer(
  pointer: { readonly x: number; readonly y: number },
  camera: Pick<FollowCamera, 'screenToWorld'>,
  local: { readonly x: number; readonly y: number },
  shake: { readonly x: number; readonly y: number },
): number | null {
  const aimPoint = camera.screenToWorld(pointer, shake);
  const dx = aimPoint.x - local.x;
  const dy = aimPoint.y - local.y;
  if (dx === 0 && dy === 0) {
    return null;
  }
  return Math.atan2(dy, dx);
}

export class SimulationController {
  constructor(private readonly self: GameInternals) {}

  step(combat: CombatController, nowMs: number, deltaMS: number): void {
    const self = this.self;
    const downed = self.health.downed;
    const spectating = isSpectating({ downed, bleedoutMs: self.bleedoutMs });
    const frozen = !canPlayerMove({ downed, bleedoutMs: self.bleedoutMs, ended: self.ended });
    const held = self.input.readInteract();
    // Advance the channel before the action gate so the E-press frame is armed
    // with this frame's target; reading the previous frame's id here would leak
    // one shot. Holding E on a target blocks fire, reload, and dash, never
    // movement.
    const downedCount = countDowned(self.latestPlayers, self.localPlayerId, downed);
    const lastEmber = downedCount >= 2;
    const target = downed
      ? null
      : findReviveTarget(self.localState, self.latestPlayers, self.localPlayerId);
    const step = stepRevive(
      self.revive,
      {
        held: held && !downed,
        damaged: self.damagedThisFrame,
        target,
        partySize: self.latestPlayers.length,
        lastEmber,
        reviveSpeedPct: self.stats.reviveSpeedPct,
        presetReviveRateMultiplier: presetSettings(self.preset).reviveRateMultiplier,
      },
      deltaMS,
    );
    self.revive = step.state;
    if (step.targetId !== null) {
      self.callbacks.sendRevive?.(step.targetId);
    }
    // Revive stepped first, so a downed ally always owns E. The stoke gates
    // block fire/reload/dash only (`blocked`); movement still uses `frozen`.
    const atFire =
      Math.hypot(
        self.localState.x - self.arenaContent.fire.x,
        self.localState.y - self.arenaContent.fire.y,
      ) <= STOKE.rangePx;
    const stokeConditions = {
      held,
      reviveTargetId: target?.id ?? null,
      downed,
      ended: self.ended,
      phase: self.phase,
      atFire,
      fireAlive: self.fireAlive,
      damaged: self.damagedThisFrame,
    };
    const stokeStep = stepStoke(self.stoke, stokeConditions, nowMs);
    self.stoke = stokeStep.state;
    self.stokeEligible = stokeStep.charging || isStokeAvailable(stokeConditions);
    if (stokeStep.charging) {
      self.audio?.playCue('campfire.stoke_tick');
    }
    if (stokeStep.send?.phase === 'stop' && stokeStep.send.charge > 0) {
      self.audio?.playCue('campfire.stoke_complete');
    }
    if (stokeStep.send !== null) {
      self.callbacks.sendStoke?.(stokeStep.send.phase, stokeStep.send.charge);
    }
    const channeling = held && self.revive.targetId !== null;
    if (channeling) {
      self.audio?.playCue('player.revive_tick');
    }
    const blocked =
      !canPlayerAct({ downed, ended: self.ended }) || channeling || stokeStep.charging;
    const movement = frozen
      ? { up: false, down: false, left: false, right: false }
      : self.input.read();
    if (self.input.consumePing() && downed && !spectating) {
      self.callbacks.sendHelpPing?.();
    }
    const lightRadiusPx = self.effectiveLightRadiusPx();
    const insideLight = isInsideLight(
      { x: self.localState.x, y: self.localState.y },
      self.arenaContent.fire,
      lightRadiusPx,
    );
    const conditions = resolveConditions(self.stats, insideLight, lightRadiusPx);
    self.conditions = conditions;

    if (blocked) {
      if (self.dash.active) {
        self.dash = { ...self.dash, active: false, elapsedMs: 0 };
      }
      self.ammo = cancelReload(self.ammo);
    } else if (self.input.consumeDash()) {
      const dashDirection = directionFromInput(movement);
      self.dash = beginDash(
        self.dash,
        nowMs,
        dashDirection,
        self.aimRad,
        conditions.dashCooldownMs,
      );
      if (self.dash.active) {
        self.audio?.playCue('combat.dash');
        const dashAngle = Math.atan2(self.dash.direction.y, self.dash.direction.x);
        self.vfx?.emit('dash', self.localState.x, self.localState.y, dashAngle);
        self.afterimages?.spawn(
          self.localState.x,
          self.localState.y,
          PLAYER_RADIUS_PX,
          self.visuals.get(self.localPlayerId)?.colorHex ??
            self.playerColors.colorFor(
              self.localPlayerId,
              self.rosterSlots.get(self.localPlayerId),
            ),
        );
        self.dashAfterimagesLeft = self.reducedMotion ? 0 : 2;
        self.nextAfterimageAtMs = nowMs + 40;
      }
    }

    const previous = { x: self.localState.x, y: self.localState.y };
    if (frozen) {
      self.localState = { x: previous.x, y: previous.y, vx: 0, vy: 0 };
    } else if (self.dash.active) {
      const stepped = stepDash(self.dash, previous, deltaMS, PLAYER_RADIUS_PX, self.arenaContent);
      self.dash = stepped.state;
      self.localState = {
        x: stepped.position.x,
        y: stepped.position.y,
        vx: self.dash.direction.x * DASH_SPEED,
        vy: self.dash.direction.y * DASH_SPEED,
      };
    } else {
      // Hazard-aware movement: on open thin ice the normal snow step gives
      // way to momentum (slippery feel, D82); the snapshot `slowed` flag
      // (debris) scales the target speed. Outside those states this is the
      // exact normal stepMovement + collision path.
      const stepped = stepHazardMovement(
        self.localState,
        movement,
        deltaMS,
        moveSpeedFor(conditions.moveSpeed, downed),
        self.latestHazards,
        self.localSlowed,
      );
      const resolved = moveWithCollision(
        previous,
        { x: stepped.x, y: stepped.y },
        PLAYER_RADIUS_PX,
        self.arenaContent,
      );
      self.localState = { x: resolved.x, y: resolved.y, vx: stepped.vx, vy: stepped.vy };
    }

    if (self.dash.active && self.dashAfterimagesLeft > 0 && nowMs >= self.nextAfterimageAtMs) {
      self.afterimages?.spawn(
        previous.x,
        previous.y,
        PLAYER_RADIUS_PX,
        self.visuals.get(self.localPlayerId)?.colorHex ??
          self.playerColors.colorFor(self.localPlayerId, self.rosterSlots.get(self.localPlayerId)),
      );
      self.dashAfterimagesLeft -= 1;
      self.nextAfterimageAtMs += 40;
    }

    if (!self.health.downed && self.pointer !== null) {
      const aim = aimRadFromPointer(
        self.pointer,
        self.camera,
        self.localState,
        self.shake.sample(nowMs),
      );
      if (aim !== null) {
        self.aimRad = aim;
      }
    }

    self.ammo = stepAmmo(self.ammo, nowMs);
    if (self.firing && !blocked) {
      combat.tryFire(nowMs, conditions, lastEmberDamageMultiplier(lastEmber));
    }

    // The Kind Hands shield ticks down in real time, day or night, even while
    // downed (though damage would already have cleared it on the down edge).
    self.health = stepShield(self.health, deltaMS);
    if (!self.ended && !downed) {
      // Light regen is night-only; Shared Warmth's own + aura regen works
      // anywhere, including daytime, and ignores the combat delay.
      const lightRate =
        self.phase === NIGHT_PHASE.night
          ? regenRatePerSecond(self.stats, insideLight, nowMs, self.lastDamageAtMs)
          : 0;
      const auraRate = auraRegenPerSecond(
        self.stats,
        self.latestPlayers,
        self.localPlayerId,
        self.localState,
      );
      self.health = stepRegen(self.health, lightRate + auraRate, deltaMS, self.stats.maxHp);
    }

    if (!self.ended) {
      combat.advance(deltaMS);
    }

    if (self.ammo.reloading && !self.wasReloading) {
      self.audio?.playCue('combat.reload');
    }
    self.wasReloading = self.ammo.reloading;
    self.damagedThisFrame = false;
  }
}
