/**
 * Zod schemas for declarative game content. Everything under `content/src` is
 * plain data; these schemas are the only runtime contract and are validated
 * once at module load, before a server accepts players.
 */
import { z } from 'zod';

/** Spawn points must sit at least this far from the fire, in pixels. */
export const MIN_ARENA_SPAWN_DISTANCE_PX = 220;

/** Arenas carry five to seven obstacles and exactly eight edge spawn points. */
export const MIN_ARENA_OBSTACLES = 5;
export const MAX_ARENA_OBSTACLES = 7;
export const ARENA_SPAWN_POINTS = 8;

const finiteNumber = z.number().refine((value) => Number.isFinite(value), {
  message: 'must be a finite number',
});

const positiveNumber = finiteNumber.refine((value) => value > 0, {
  message: 'must be positive',
});

const idSchema = z.string().refine((value) => /^[a-z][a-z0-9_]*$/.test(value), {
  message: 'must be a snake_case content id',
});

export const weaponSchema = z.strictObject({
  id: idSchema,
  damage: positiveNumber,
  fireRatePerSecond: positiveNumber,
  projectileSpeed: positiveNumber,
  range: positiveNumber,
  projectileRadius: positiveNumber,
});

export const enemySchema = z.strictObject({
  id: idSchema,
  kind: z.number().int().min(0).max(255),
  hp: positiveNumber,
  speed: positiveNumber,
  radius: positiveNumber,
  contactDamage: finiteNumber.refine((value) => value >= 0, {
    message: 'must not be negative',
  }),
  contactCooldownMs: positiveNumber,
  respawnMs: positiveNumber,
});

const pointSchema = z.strictObject({
  x: finiteNumber,
  y: finiteNumber,
});

const obstacleSchema = z.strictObject({
  x: finiteNumber,
  y: finiteNumber,
  width: positiveNumber,
  height: positiveNumber,
});

const fireSchema = z.strictObject({
  x: finiteNumber,
  y: finiteNumber,
  hp: positiveNumber,
});

function pointInsideRect(
  point: { readonly x: number; readonly y: number },
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): boolean {
  return (
    point.x > rect.x &&
    point.x < rect.x + rect.width &&
    point.y > rect.y &&
    point.y < rect.y + rect.height
  );
}

export const arenaSchema = z
  .strictObject({
    id: idSchema,
    width: positiveNumber,
    height: positiveNumber,
    fire: fireSchema,
    obstacles: z.array(obstacleSchema).min(MIN_ARENA_OBSTACLES).max(MAX_ARENA_OBSTACLES),
    spawnPoints: z.array(pointSchema).length(ARENA_SPAWN_POINTS),
  })
  .refine(
    (arena) =>
      arena.fire.x >= 0 &&
      arena.fire.x <= arena.width &&
      arena.fire.y >= 0 &&
      arena.fire.y <= arena.height,
    { message: 'the fire must be inside the arena' },
  )
  .refine(
    (arena) =>
      arena.obstacles.every(
        (obstacle) =>
          obstacle.x >= 0 &&
          obstacle.y >= 0 &&
          obstacle.x + obstacle.width <= arena.width &&
          obstacle.y + obstacle.height <= arena.height,
      ),
    { message: 'obstacles must be inside the arena' },
  )
  .refine(
    (arena) =>
      arena.spawnPoints.every(
        (spawn) =>
          spawn.x >= 0 && spawn.x <= arena.width && spawn.y >= 0 && spawn.y <= arena.height,
      ),
    { message: 'spawn points must be inside the arena' },
  )
  .refine(
    (arena) =>
      arena.spawnPoints.every(
        (spawn) => !arena.obstacles.some((obstacle) => pointInsideRect(spawn, obstacle)),
      ),
    { message: 'spawn points must not start inside an obstacle' },
  )
  .refine(
    (arena) =>
      arena.spawnPoints.every(
        (spawn) =>
          Math.hypot(spawn.x - arena.fire.x, spawn.y - arena.fire.y) >= MIN_ARENA_SPAWN_DISTANCE_PX,
      ),
    { message: `spawn points must be at least ${MIN_ARENA_SPAWN_DISTANCE_PX} px from the fire` },
  );

export const contentSchema = z
  .strictObject({
    weapons: z.array(weaponSchema).min(1),
    enemies: z.array(enemySchema).min(1),
    arena: arenaSchema,
  })
  .refine(
    (content) =>
      new Set(content.weapons.map((weapon) => weapon.id)).size === content.weapons.length,
    {
      message: 'weapon ids must be unique',
      path: ['weapons'],
    },
  )
  .refine(
    (content) => new Set(content.enemies.map((enemy) => enemy.id)).size === content.enemies.length,
    {
      message: 'enemy ids must be unique',
      path: ['enemies'],
    },
  );

export type Weapon = z.infer<typeof weaponSchema>;
export type Enemy = z.infer<typeof enemySchema>;
export type Arena = z.infer<typeof arenaSchema>;
export type Content = z.infer<typeof contentSchema>;
