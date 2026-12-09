/**
 * Snapshot adoption and run lifecycle. All of it reads and writes only the
 * public `GameInternals` state, so `game.ts` stays a wiring shell.
 */
import { CAMPSITE, CARDS, PISTOL, REVIVE, STOKE, weaponByWireId } from '@emberfall/content';
import {
  BASE_MAX_HP,
  computeStats,
  NIGHT_PHASE,
  type LoadoutCard,
  type PlayerStats,
  type SnapshotMessage,
  type StatBase,
  type WeaponProfile,
} from '@emberfall/shared';
import { cancelReload, createAmmo, equipWeapon, resetAmmo } from './ammo';
import { normalizeArenaId, resolveArena } from './arena-selection';
import { MOVE_SPEED_PX_PER_SEC } from './constants';
import { resolveConditions } from './conditions';
import { IDLE_DASH } from './dash';
import type { GameInternals } from './visuals-types';
import { adoptServerHealth, clampShield, FULL_HEALTH, reviveAt } from './health';
import type { MovementState } from './movement';
import { IDLE_REVIVE } from './revive';
import { IDLE_STOKE } from './stoke';

export const BASE_PLAYER_STATS: StatBase = {
  maxHp: BASE_MAX_HP,
  moveSpeed: MOVE_SPEED_PX_PER_SEC,
  weapon: PISTOL,
};

/** Fresh base stats for a new client; never shared between instances. */
export function initialStats(): PlayerStats {
  return computeStats(BASE_PLAYER_STATS, {}, CARDS);
}

/** Unknown wire ids are treated as the starter weapon rather than a crash. */
function resolveWeapon(wireId: number | undefined): WeaponProfile {
  return weaponByWireId(wireId ?? PISTOL.wireId) ?? PISTOL;
}

/**
 * A weapon change refills its magazine instantly and drops any reload in
 * progress; re-applying the same weapon leaves a half-spent magazine alone.
 */
function equip(self: GameInternals, weapon: WeaponProfile): void {
  if (self.activeWeapon.id === weapon.id) {
    return;
  }
  self.activeWeapon = weapon;
  self.stats = computeStats({ ...BASE_PLAYER_STATS, weapon }, self.loadout, CARDS);
  self.ammo = equipWeapon(self.ammo, {
    id: self.stats.weaponId,
    magazineSize: self.stats.magazineSize,
  });
  self.applyConditions();
}

export function centeredState(arena = CAMPSITE): MovementState {
  return {
    x: arena.fire.x,
    y: arena.fire.y + 80,
    vx: 0,
    vy: 0,
  };
}

export function pushSnapshot(self: GameInternals, message: SnapshotMessage): void {
  self.timeline.push({
    tick: message.tick,
    receivedAtMs: performance.now(),
    players: message.players,
    enemies: message.enemies,
  });
  self.latestEnemies = message.enemies;
  self.latestPlayers = message.players;
  self.latestEmbers = message.embers;
  self.latestGlobs = message.projectiles;
  if (Number.isFinite(message.serverTimeMs) && message.serverTimeMs > 0) {
    const offsetMs = message.serverTimeMs - performance.now();
    if (offsetMs !== 0) {
      self.serverTimeOffsetMs = offsetMs;
      self.serverTimeOffsetKnown = true;
    }
  }
  self.boss.noteSnapshot(message);
  self.night = message.night;
  // Absent on pre-v13 snapshots only; the server always sends the locked preset.
  self.preset = message.preset ?? self.preset;
  // The snapshot's arena is the source of truth. A locked arena never changes
  // mid-run, but if a later snapshot ever disagreed, the snapshot would win
  // for physics/fire resolution (already-built Pixi props are not rebuilt).
  if (message.arenaId !== undefined) {
    self.arenaId = normalizeArenaId(message.arenaId);
    self.arenaContent = resolveArena(self.arenaId);
  }
  self.latestHazards = message.hazards ?? [];
  self.remainingMs = message.remainingMs;
  const wasNight = self.phase === NIGHT_PHASE.night;
  self.phase = message.phase;
  if (wasNight && self.phase === NIGHT_PHASE.dawn) {
    // Dawn ends the night's magazine: the next night always starts loaded, so a
    // reload cancelled at the phase change can never leave a player at 0 rounds.
    self.ammo = resetAmmo(self.ammo);
  } else if (wasNight && self.phase !== NIGHT_PHASE.night) {
    // Victory or defeat: drop any reload in progress.
    self.ammo = cancelReload(self.ammo);
  }
  self.ended = message.ended;
  self.lightRadiusPx = message.lightRadius;
  self.applyConditions();
  const local = message.players.find((player) => player.id === self.localPlayerId);
  self.localSlowed = local?.slowed === true;
  if (local !== undefined) {
    equip(self, resolveWeapon(local.weaponId));
    if (local.embers !== self.lastCarriedEmbers) {
      // Pickups, deposits, and downed drops all change the carried count; flash
      // locally so the change is visible without adding client authority.
      self.vfx?.emit('ember', self.localState.x, self.localState.y);
    }
    self.lastCarriedEmbers = local.embers;
    const wasDowned = self.health.downed;
    self.health = adoptServerHealth(
      self.health,
      local.hp,
      local.downed,
      self.stats.maxHp,
      self.phase === NIGHT_PHASE.dawn,
    );
    adoptBleedout(self, local.downed, local.bleedoutMs);
    if (self.health.downed) {
      self.ammo = cancelReload(self.ammo);
    } else if (wasDowned) {
      // A dawn revive hands back a loaded pistol, not a half-spent magazine.
      self.ammo = resetAmmo(self.ammo);
    }
  }
  if (message.ended) {
    self.ammo = cancelReload(self.ammo);
  }
  self.arena?.fire.setHp(message.fireHp, message.fireMaxHp);
  self.fireAlive = message.fireHp > 0;
  self.flareCharge = Number.isFinite(message.flareCharge)
    ? Math.max(0, Math.min(STOKE.maxCharge, Math.floor(message.flareCharge)))
    : 0;
}

/**
 * The server owns the bleedout clock. A downed local keeps its optimistic
 * timer until the snapshot confirms the down, so a fresh wisp never reads 0
 * and spectates early; a standing local clears it.
 */
function adoptBleedout(self: GameInternals, serverDowned: boolean, bleedoutMs: number): void {
  if (!self.health.downed) {
    self.bleedoutMs = 0;
    return;
  }
  if (serverDowned && Number.isFinite(bleedoutMs)) {
    self.bleedoutMs = Math.max(0, bleedoutMs);
    return;
  }
  self.bleedoutMs = self.bleedoutMs > 0 ? self.bleedoutMs : REVIVE.bleedoutMs;
}

/**
 * Replaces the private loadout. Thicker Cloak raises max HP immediately while
 * current HP is kept (and only clamped down to the new cap), and any light
 * radius bonus applies at once.
 */
export function applyLoadout(
  self: GameInternals,
  cards: readonly LoadoutCard[],
  wireId?: number,
): void {
  const loadout: Record<string, number> = {};
  for (const card of cards) {
    loadout[card.cardId] = card.stacks;
  }
  self.loadout = loadout;
  if (wireId !== undefined) {
    equip(self, resolveWeapon(wireId));
  }
  self.stats = computeStats(
    { ...BASE_PLAYER_STATS, weapon: self.activeWeapon },
    self.loadout,
    CARDS,
  );
  // Deep Pockets changes the magazine size without swapping weapons, so the
  // live ammo state has to follow the recomputed stats.
  self.ammo = equipWeapon(self.ammo, {
    id: self.stats.weaponId,
    magazineSize: self.stats.magazineSize,
  });
  // Ember Pact lowers max HP mid-run: clamp HP immediately and keep any
  // overshield within the new 25% cap rather than silently dropping it.
  self.health = clampShield(
    {
      ...self.health,
      hp: Math.min(self.health.hp, self.stats.maxHp),
    },
    self.stats.maxHp,
  );
  self.applyConditions();
}

/** Phase 4's `revived` handler: the server grants the force-up, we apply it. */
export function applyRevive(self: GameInternals, hp: number): void {
  self.health = reviveAt(self.health, hp, self.stats.maxHp);
  self.bleedoutMs = 0;
  self.revive = IDLE_REVIVE;
  self.ammo = resetAmmo(self.ammo);
}

/** In-place reset after the server restarts the run. */
export function resetRun(self: GameInternals): void {
  self.loadout = {};
  self.activeWeapon = PISTOL;
  self.stats = computeStats(BASE_PLAYER_STATS, self.loadout, CARDS);
  self.conditions = resolveConditions(self.stats, false, 0);
  self.health = FULL_HEALTH;
  self.bleedoutMs = 0;
  self.revive = IDLE_REVIVE;
  self.stoke = IDLE_STOKE;
  self.stokeEligible = false;
  self.flareCharge = 0;
  self.fireAlive = true;
  self.stokeArc.reset();
  self.ammo = createAmmo(PISTOL.magazineSize, PISTOL.id);
  self.wasReloading = false;
  self.dash = IDLE_DASH;
  self.latestHazards = [];
  self.localSlowed = false;
  self.localState = centeredState(self.arenaContent);
  self.aimRad = 0;
  self.ended = false;
  self.firing = false;
  self.pointer = null;
  self.nextFireAtMs = 0;
  self.lastDamageAtMs = Number.NEGATIVE_INFINITY;
  self.damagedThisFrame = false;
  self.hitStopUntilMs = 0;
  self.night = 1;
  self.phase = NIGHT_PHASE.night;
  self.remainingMs = 0;

  for (const burst of self.flareBursts) {
    burst.visual.container.removeFromParent();
    burst.visual.destroy();
  }
  self.flareBursts.length = 0;

  self.combat.reset();
  self.boss.reset();
  self.entities.reset();
  // Server ids restart at 1, so pre-restart frames and cached snapshot arrays
  // would feed recycled ids into a fresh night.
  self.timeline.reset(performance.now());
  self.lastCarriedEmbers = 0;
}
