/**
 * Read-only inspection and dev-console hooks for the `Game`. Kept apart from
 * the frame loop so E2E/debugging shapes have one home and cannot drift from
 * the fields they observe.
 */
import { PISTOL, REVIVE } from '@emberfall/content';

import { canPlayerAct, isSpectating } from './control';
import { PISTOL_MUZZLE_OFFSET_PX } from './constants';
import type { DebugEnemy, DebugPlayer, DebugState, LocalState } from './core-types';
import type { GameInternals } from './visuals-types';
import { countDowned, lastEmberDamageMultiplier } from './revive';

export function localStateOf(self: GameInternals): LocalState {
  return {
    x: self.localState.x,
    y: self.localState.y,
    aim: self.aimRad,
    vx: self.localState.vx,
    vy: self.localState.vy,
  };
}

/** Read-only telemetry for the browser E2E; never changes state. */
export function debugStateOf(self: GameInternals): DebugState {
  return {
    night: self.night,
    phase: self.phase,
    remainingMs: self.remainingMs,
    lightRadiusPx: self.effectiveLightRadiusPx(),
    ammoRounds: self.ammo.rounds,
    ammoMagazineSize: self.ammo.magazineSize,
    insideLight: self.isInsideLight(),
    particles: self.vfx?.activeParticles ?? 0,
    bleedoutMs: self.bleedoutMs,
    spectating: isSpectating({ downed: self.health.downed, bleedoutMs: self.bleedoutMs }),
    reviveTargetId: self.revive.targetId,
    reviveProgressMs: self.revive.progressMs,
    reviveDurationMs: self.revive.durationMs,
    downed: self.health.downed,
    flareCharge: self.flareCharge,
    stoking: self.stoke.charging,
    shield: self.health.shield ?? 0,
    aura: self.stats.auraRegenPerSecond > 0,
    camera: {
      mode: self.camera.mode,
      zoom: self.camera.zoom,
      x: self.camera.offset.x,
      y: self.camera.offset.y,
    },
  };
}

/** Remote players interpolated from snapshots, plus the local avatar. */
export function debugPlayersOf(self: GameInternals): DebugPlayer[] {
  const nowMs = performance.now();
  const players = self.timeline.sample(nowMs, self.localPlayerId).map((player) => {
    const snapshot = self.latestPlayers.find((entry) => entry.id === player.id);
    return {
      id: player.id,
      name: player.name,
      x: player.x,
      y: player.y,
      downed: snapshot?.downed ?? false,
      self: false,
      bleedoutMs: snapshot?.bleedoutMs ?? 0,
    };
  });
  const own = self.latestPlayers.find((player) => player.id === self.localPlayerId);
  players.push({
    id: self.localPlayerId,
    name: own?.name ?? '',
    x: self.localState.x,
    y: self.localState.y,
    downed: self.health.downed,
    self: true,
    bleedoutMs: self.bleedoutMs,
  });
  return players;
}

/** The Shades in the latest server snapshot. */
export function debugEnemiesOf(self: GameInternals): DebugEnemy[] {
  return self.latestEnemies.map((enemy) => ({
    id: enemy.id,
    x: enemy.x,
    y: enemy.y,
    hp: enemy.hp,
    slowed: enemy.slowed,
  }));
}

/**
 * Reports one shot and its hit from the local muzzle. The server still checks
 * sequence, damage, and range; callers space calls to stay inside the accepted
 * hit rate.
 */
export function debugAttackEnemy(self: GameInternals, enemyId: number): boolean {
  if (!canPlayerAct({ downed: self.health.downed, ended: self.ended })) {
    return false;
  }
  const enemy =
    self.latestEnemies.find((candidate) => candidate.id === enemyId) ??
    (self.latestBoss?.id === enemyId ? self.latestBoss : undefined);
  if (enemy === undefined) {
    return false;
  }

  const dx = enemy.x - self.localState.x;
  const dy = enemy.y - self.localState.y;
  const aim = dx === 0 && dy === 0 ? self.aimRad : Math.atan2(dy, dx);
  const origin = {
    x: self.localState.x + Math.cos(aim) * PISTOL_MUZZLE_OFFSET_PX,
    y: self.localState.y + Math.sin(aim) * PISTOL_MUZZLE_OFFSET_PX,
  };
  if (Math.hypot(enemy.x - origin.x, enemy.y - origin.y) > PISTOL.range) {
    return false;
  }

  const seq = self.nextSeq();
  self.callbacks.sendShot({
    seq,
    x: origin.x,
    y: origin.y,
    aim,
    weaponId: self.stats.weaponWireId,
  });
  const downedCount = countDowned(self.latestPlayers, self.localPlayerId, self.health.downed);
  const damage = self.conditions.damage * lastEmberDamageMultiplier(downedCount >= 2);
  self.callbacks.sendHit({ enemyId, seq, damage });
  return true;
}

export function debugDown(self: GameInternals): void {
  self.health = { hp: 0, downed: true };
  self.bleedoutMs = REVIVE.bleedoutMs;
}

export function debugSetInvulnerable(self: GameInternals, on: boolean): void {
  self.debugInvulnerable = on;
}
