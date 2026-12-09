/**
 * Server-side arena hazards (FR-3 chapel debris, FR-4 pond thin ice).
 *
 * The schedule is driven by the sim tick clock (`dtMs` countdowns advanced
 * only inside the night tick of `stepWorld`) and the world's seeded RNG, so
 * solo-pause and dawn freeze every countdown and replays are deterministic.
 * Player HP stays client-owned (GDD §16): hazards damage players only through
 * contact events, while enemy damage is applied here and lethal hits remove
 * the enemy via `killEnemy` with no player credit. Bosses are immune.
 */
import { CHAPEL, POND, type Arena } from '@emberfall/content';
import {
  SNAPSHOT_HAZARD_KIND,
  SNAPSHOT_HAZARD_PHASE,
  type SnapshotHazard,
  type Vec2,
} from '@emberfall/shared';
import { arenaOf, isTargetable, killEnemy } from './world-helpers.ts';
import { pushContact } from './enemies.ts';
import type {
  ArenaHazards,
  DebrisHazardState,
  EnemyContactEvent,
  ThinIceHazardState,
  ThinIcePatchState,
  WorldState,
} from './world-types.ts';

/** Chapel debris strike radius in px. */
export const DEBRIS_RADIUS_PX = 24;
/** Chapel debris telegraph duration in ms. */
export const DEBRIS_TELEGRAPH_MS = 1500;
/** Chapel debris damage per activation. */
export const DEBRIS_DAMAGE = 20;
/** Debris slow duration in ms, applied to players and enemies alike. */
export const DEBRIS_SLOW_MS = 2000;
/** Enemy slow strength under debris (a fraction, 0.5 = half speed). */
export const DEBRIS_ENEMY_SLOW_PCT = 0.5;
/** Chapel debris anchors struck per activation (distinct pillars). */
export const DEBRIS_ANCHOR_COUNT = 3;
/** Delay before the first debris telegraph, drawn from the cycle range. */
export const DEBRIS_MIN_GAP_MS = 18000;
/** Widest gap between a debris strike and the next telegraph, in ms. */
export const DEBRIS_MAX_GAP_MS = 22000;

/** Pond thin-ice patch radius in px. */
export const THIN_ICE_RADIUS_PX = 32;
/** Pond thin-ice crack warning duration in ms. */
export const THIN_ICE_CRACK_MS = 1500;
/** Pond thin-ice open duration in ms. */
export const THIN_ICE_OPEN_MS = 3000;
/** Thin-ice damage per second while open, to players and enemies. */
export const THIN_ICE_DAMAGE_PER_SECOND = 5;
/** Per-enemy damage cap per patch activation. */
export const THIN_ICE_ENEMY_CAP_PER_PATCH = 10;
/** Pond thin-ice patches alive at once. */
export const THIN_ICE_PATCH_COUNT = 3;
/** Closed thin-ice rest range in ms before the next crack. */
export const THIN_ICE_MIN_CLOSED_MS = 6000;
/** Widest closed thin-ice rest in ms. */
export const THIN_ICE_MAX_CLOSED_MS = 10000;
/** Minimum thin-ice anchor distance from the fire centre in px. */
export const THIN_ICE_MIN_FIRE_DISTANCE_PX = 160;

/** Contact events carry no enemy; 0 is the hazard sentinel enemy id. */
const HAZARD_CONTACT_ENEMY_ID = 0;

/** Seeded debris gap in [DEBRIS_MIN_GAP_MS, DEBRIS_MAX_GAP_MS). */
function debrisGapMs(world: WorldState): number {
  return DEBRIS_MIN_GAP_MS + world.random() * (DEBRIS_MAX_GAP_MS - DEBRIS_MIN_GAP_MS);
}

/** Seeded thin-ice closed rest in [THIN_ICE_MIN_CLOSED_MS, THIN_ICE_MAX_CLOSED_MS). */
function thinIceClosedMs(world: WorldState): number {
  return (
    THIN_ICE_MIN_CLOSED_MS + world.random() * (THIN_ICE_MAX_CLOSED_MS - THIN_ICE_MIN_CLOSED_MS)
  );
}

/**
 * Debris strike anchors for the six chapel pillars (the first six obstacle
 * rects), in content order. Each anchor sits on reachable floor beside its
 * pillar — offset from the pillar centre toward the fire by the pillar's
 * half-width plus 12 px — never inside the pillar rect itself, so a body
 * hugging the fire-facing pillar face is inside the strike circle.
 */
function pillarStrikeAnchors(arena: Arena): Vec2[] {
  return arena.obstacles.slice(0, 6).map((obstacle) => {
    const centre = {
      x: obstacle.x + obstacle.width / 2,
      y: obstacle.y + obstacle.height / 2,
    };
    const dx = arena.fire.x - centre.x;
    const dy = arena.fire.y - centre.y;
    const length = Math.hypot(dx, dy);
    const offsetPx = Math.max(obstacle.width, obstacle.height) / 2 + 12;
    return {
      x: centre.x + (dx / length) * offsetPx,
      y: centre.y + (dy / length) * offsetPx,
    };
  });
}

/** Draws `count` distinct pillar anchors without replacement, seeded. */
function pickPillarAnchors(world: WorldState, arena: Arena, count: number): Vec2[] {
  const anchors = pillarStrikeAnchors(arena);
  const indices = anchors.map((_, index) => index);
  for (let i = 0; i < count; i += 1) {
    const j = i + Math.floor(world.random() * (indices.length - i));
    const held = indices[i]!;
    indices[i] = indices[j]!;
    indices[j] = held;
  }
  return indices.slice(0, count).map((index) => anchors[index]!);
}

/** True when the point lies inside any obstacle rect (centre rule for anchors). */
function insideAnyObstacle(arena: Arena, x: number, y: number): boolean {
  return arena.obstacles.some(
    (obstacle) =>
      x >= obstacle.x &&
      x <= obstacle.x + obstacle.width &&
      y >= obstacle.y &&
      y <= obstacle.y + obstacle.height,
  );
}

/**
 * A seeded thin-ice anchor: inside the arena with a full radius of margin,
 * at least 160 px from the fire centre, and not inside any obstacle. Bounded
 * rejection sampling over the seeded RNG, then a deterministic grid fallback.
 */
function sampleThinIceAnchor(world: WorldState, arena: Arena): Vec2 {
  const radius = THIN_ICE_RADIUS_PX;
  const valid = (x: number, y: number): boolean =>
    Math.hypot(x - arena.fire.x, y - arena.fire.y) >= THIN_ICE_MIN_FIRE_DISTANCE_PX &&
    !insideAnyObstacle(arena, x, y);
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const x = radius + world.random() * (arena.width - radius * 2);
    const y = radius + world.random() * (arena.height - radius * 2);
    if (valid(x, y)) {
      return { x, y };
    }
  }
  for (let y = radius; y <= arena.height - radius; y += 8) {
    for (let x = radius; x <= arena.width - radius; x += 8) {
      if (valid(x, y)) {
        return { x, y };
      }
    }
  }
  // Invariant: shipped arena content always leaves a valid anchor — at
  // least 160 px from the fire and outside every obstacle — so reaching
  // here means the arena data broke the contract. Fail loudly instead of
  // silently placing a patch at the arena centre, on top of the fire.
  throw new Error(
    `thin-ice anchor: no valid point at least ${THIN_ICE_MIN_FIRE_DISTANCE_PX}px from the fire and outside obstacles in arena "${arena.id}"`,
  );
}

/** Builds the hazard state for the world's arena; Campsite has none. */
function createHazards(world: WorldState): ArenaHazards | null {
  const arena = arenaOf(world);
  if (arena === CHAPEL) {
    const state: DebrisHazardState = {
      kind: 'debris',
      mode: 'wait',
      remainingMs: debrisGapMs(world),
      anchors: [],
    };
    return state;
  }
  if (arena === POND) {
    const patches: ThinIcePatchState[] = [];
    for (let i = 0; i < THIN_ICE_PATCH_COUNT; i += 1) {
      const anchor = sampleThinIceAnchor(world, arena);
      patches.push({
        xPx: anchor.x,
        yPx: anchor.y,
        phase: 'closed',
        // Staggered seeded first cracks so patches do not open in lockstep.
        remainingMs: thinIceClosedMs(world) + i * 2500,
        damageDealt: new Map(),
      });
    }
    const state: ThinIceHazardState = { kind: 'thinIce', patches };
    return state;
  }
  return null;
}

/** (Re)initialises hazard schedules from the world's seeded RNG. */
export function initHazards(world: WorldState): void {
  world.hazards = createHazards(world);
}

/** Applies debris damage inside one anchor; damaged enemies are capped per strike. */
function strikeDebris(
  world: WorldState,
  anchors: readonly Vec2[],
  contacts: EnemyContactEvent[],
): void {
  const damaged = new Set<number>();
  for (const anchor of anchors) {
    for (const state of world.players.values()) {
      if (!isTargetable(state)) {
        continue;
      }
      const dx = state.lastPosition.x - anchor.x;
      const dy = state.lastPosition.y - anchor.y;
      if (Math.hypot(dx, dy) <= DEBRIS_RADIUS_PX) {
        state.slowedUntilMs = world.simTimeMs + DEBRIS_SLOW_MS;
        pushContact(contacts, {
          enemyId: HAZARD_CONTACT_ENEMY_ID,
          x: anchor.x,
          y: anchor.y,
          radius: DEBRIS_RADIUS_PX,
          damage: DEBRIS_DAMAGE,
          slowMs: DEBRIS_SLOW_MS,
        });
      }
    }
    for (const enemy of world.enemies.slice()) {
      if (damaged.has(enemy.id)) {
        continue;
      }
      const dx = enemy.x - anchor.x;
      const dy = enemy.y - anchor.y;
      if (Math.hypot(dx, dy) > DEBRIS_RADIUS_PX) {
        continue;
      }
      damaged.add(enemy.id);
      enemy.hp -= DEBRIS_DAMAGE;
      enemy.slowPct = DEBRIS_ENEMY_SLOW_PCT;
      enemy.slowRemainingMs = DEBRIS_SLOW_MS;
      if (enemy.hp <= 0) {
        killEnemy(world, enemy.id);
      }
    }
    // Bosses are immune: the boss entity is deliberately untouched.
  }
}

/** Advances the chapel debris cycle by one tick. */
function stepDebris(
  world: WorldState,
  hazards: DebrisHazardState,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  hazards.remainingMs -= dtMs;
  if (hazards.remainingMs > 0) {
    return;
  }
  if (hazards.mode === 'wait') {
    hazards.anchors = pickPillarAnchors(world, arenaOf(world), DEBRIS_ANCHOR_COUNT);
    hazards.mode = 'telegraph';
    hazards.remainingMs = DEBRIS_TELEGRAPH_MS;
    return;
  }
  strikeDebris(world, hazards.anchors, contacts);
  hazards.anchors = [];
  hazards.mode = 'wait';
  hazards.remainingMs = debrisGapMs(world);
}

/** Applies one tick of thin-ice damage while a patch is open. */
function tickThinIceOpen(
  world: WorldState,
  patch: ThinIcePatchState,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  const damage = (THIN_ICE_DAMAGE_PER_SECOND * dtMs) / 1000;
  for (const state of world.players.values()) {
    if (!isTargetable(state)) {
      continue;
    }
    const dx = state.lastPosition.x - patch.xPx;
    const dy = state.lastPosition.y - patch.yPx;
    if (Math.hypot(dx, dy) <= THIN_ICE_RADIUS_PX) {
      pushContact(contacts, {
        enemyId: HAZARD_CONTACT_ENEMY_ID,
        x: patch.xPx,
        y: patch.yPx,
        radius: THIN_ICE_RADIUS_PX,
        damage,
      });
    }
  }
  for (const enemy of world.enemies.slice()) {
    const dx = enemy.x - patch.xPx;
    const dy = enemy.y - patch.yPx;
    if (Math.hypot(dx, dy) > THIN_ICE_RADIUS_PX) {
      continue;
    }
    const already = patch.damageDealt.get(enemy.id) ?? 0;
    if (already >= THIN_ICE_ENEMY_CAP_PER_PATCH) {
      continue;
    }
    const applied = Math.min(damage, THIN_ICE_ENEMY_CAP_PER_PATCH - already);
    patch.damageDealt.set(enemy.id, already + applied);
    enemy.hp -= applied;
    if (enemy.hp <= 0) {
      killEnemy(world, enemy.id);
    }
  }
  // Bosses are immune, and enemies are never slipped by thin ice.
}

/** Advances every pond thin-ice patch by one tick. */
function stepThinIce(
  world: WorldState,
  hazards: ThinIceHazardState,
  dtMs: number,
  contacts: EnemyContactEvent[],
): void {
  for (const patch of hazards.patches) {
    const wasOpen = patch.phase === 'open';
    patch.remainingMs -= dtMs;
    if (patch.remainingMs <= 0) {
      if (patch.phase === 'closed') {
        patch.phase = 'crack';
        patch.remainingMs = THIN_ICE_CRACK_MS;
      } else if (patch.phase === 'crack') {
        patch.phase = 'open';
        patch.remainingMs = THIN_ICE_OPEN_MS;
        patch.damageDealt.clear();
      } else {
        patch.phase = 'closed';
        patch.remainingMs = thinIceClosedMs(world);
      }
    }
    // Damage starts the tick after the ice opens, never on the crack tick.
    if (patch.phase === 'open' && wasOpen) {
      tickThinIceOpen(world, patch, dtMs, contacts);
    }
  }
}

/**
 * Advances the arena hazards by one night tick and returns the player
 * contacts they produced (enemy damage is applied in place). Campsite
 * worlds have no hazards and return no contacts.
 */
export function stepHazards(world: WorldState, dtMs: number): EnemyContactEvent[] {
  const hazards = world.hazards;
  if (hazards === null) {
    return [];
  }
  const contacts: EnemyContactEvent[] = [];
  if (hazards.kind === 'debris') {
    stepDebris(world, hazards, dtMs, contacts);
  } else {
    stepThinIce(world, hazards, dtMs, contacts);
  }
  return contacts;
}

/**
 * The live hazard telegraphs for a snapshot: debris anchors while telegraphing,
 * thin-ice patches while cracking or open. Empty when nothing is telegraphing.
 */
export function snapshotHazards(world: WorldState): readonly SnapshotHazard[] {
  const hazards = world.hazards;
  if (hazards === null) {
    return [];
  }
  if (hazards.kind === 'debris') {
    if (hazards.mode !== 'telegraph') {
      return [];
    }
    return hazards.anchors.map((anchor) => ({
      kind: SNAPSHOT_HAZARD_KIND.debris,
      xPx: anchor.x,
      yPx: anchor.y,
      radiusPx: DEBRIS_RADIUS_PX,
      phase: SNAPSHOT_HAZARD_PHASE.telegraph,
      phaseRemainingMs: Math.max(0, Math.round(hazards.remainingMs)),
    }));
  }
  const entries: SnapshotHazard[] = [];
  for (const patch of hazards.patches) {
    if (patch.phase === 'closed') {
      continue;
    }
    entries.push({
      kind: SNAPSHOT_HAZARD_KIND.thinIce,
      xPx: patch.xPx,
      yPx: patch.yPx,
      radiusPx: THIN_ICE_RADIUS_PX,
      phase: patch.phase === 'crack' ? SNAPSHOT_HAZARD_PHASE.crack : SNAPSHOT_HAZARD_PHASE.open,
      phaseRemainingMs: Math.max(0, Math.round(patch.remainingMs)),
    });
  }
  return entries;
}
