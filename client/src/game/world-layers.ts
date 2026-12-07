/**
 * The world container's draw order, shared by the renderer and its unit test.
 * Dawn-flare rings sit on `groundEffects`: after the arena, before every actor
 * (ember, enemy, boss, player) and above nothing that should occlude them.
 */
import { Container } from 'pixi.js';

import type { FlareBurstVisual } from '../render/playfield';

export const WORLD_LAYER_ORDER = [
  'background',
  'arena',
  'groundEffects',
  'ember',
  'enemy',
  'boss',
  'player',
  'glob',
  'projectile',
  'effect',
] as const;

export type WorldLayerName = (typeof WORLD_LAYER_ORDER)[number];

export interface WorldLayers {
  readonly world: Container;
  readonly backgroundLayer: Container;
  readonly groundEffectLayer: Container;
  readonly emberLayer: Container;
  readonly enemyLayer: Container;
  readonly bossLayer: Container;
  readonly playerLayer: Container;
  readonly globLayer: Container;
  readonly projectileLayer: Container;
  readonly effectLayer: Container;
}

function labeled(name: WorldLayerName): Container {
  const container = new Container();
  container.label = name;
  return container;
}

/**
 * Builds the world and its layers in `WORLD_LAYER_ORDER`. When `arena` is
 * omitted the caller must insert it at index 1 with `insertArenaLayer` once the
 * arena visual exists.
 */
export function createWorldLayers(arena?: Container): WorldLayers {
  const backgroundLayer = labeled('background');
  const groundEffectLayer = labeled('groundEffects');
  const emberLayer = labeled('ember');
  const enemyLayer = labeled('enemy');
  const bossLayer = labeled('boss');
  const playerLayer = labeled('player');
  const globLayer = labeled('glob');
  const projectileLayer = labeled('projectile');
  const effectLayer = labeled('effect');

  const children: Container[] = [backgroundLayer];
  if (arena !== undefined) {
    arena.label = 'arena';
    children.push(arena);
  }
  children.push(
    groundEffectLayer,
    emberLayer,
    enemyLayer,
    bossLayer,
    playerLayer,
    globLayer,
    projectileLayer,
    effectLayer,
  );

  const world = new Container();
  world.label = 'world';
  world.addChild(...children);
  return {
    world,
    backgroundLayer,
    groundEffectLayer,
    emberLayer,
    enemyLayer,
    bossLayer,
    playerLayer,
    globLayer,
    projectileLayer,
    effectLayer,
  };
}

/** Inserts the lazily built arena between the background and ground effects. */
export function insertArenaLayer(world: Container, arena: Container): void {
  arena.label = 'arena';
  world.addChildAt(arena, 1);
}

/** The label order of a world container, used by tests and debugging. */
export function worldLayerOrder(world: Container): string[] {
  return world.children.map((child) => child.label);
}

/** Mounts one dawn-flare ring on the ground-effects layer, below all actors. */
export function attachFlareBurst(groundEffectLayer: Container, visual: FlareBurstVisual): void {
  visual.container.label = 'flareBurst';
  groundEffectLayer.addChild(visual.container);
}
