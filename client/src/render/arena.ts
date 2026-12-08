/**
 * Arena construction: the static light, obstacle walls or props, and the fire
 * (GDD §18). Nothing here reads game state beyond the arena passed in; the
 * game loop pushes values into the fire and light visuals once per frame.
 */
import { Container, Graphics } from 'pixi.js';
import type { Arena } from '@emberfall/content';

import { COLOR_COOL_MID, COLOR_MUTED_STONE } from '../game/constants';
import type { AssetLoader } from './assets';
import { createFireVisual, type FireVisual } from './fire';
import { createLightVisual, ShapeLightVisual, type LightVisual } from './light';
import { createPropsLayer } from './world';

/** The static arena: props or shape walls, the light, and the fire. */
export interface ArenaVisual {
  readonly container: Container;
  readonly fire: FireVisual;
  readonly light: LightVisual;
}

export function createArena(
  arena: Arena,
  loader: AssetLoader | null = null,
  reducedMotion = false,
): ArenaVisual {
  const container = new Container();

  const light =
    loader === null
      ? new ShapeLightVisual(arena.fire.x, arena.fire.y)
      : createLightVisual(arena.fire.x, arena.fire.y, arena.width, arena.height);
  container.addChild(light.container);
  container.addChild(createObstacleShapes(arena));

  if (loader !== null) {
    const props = createPropsLayer(arena, loader);
    container.addChild(props);
  }

  const fire = createFireVisual(
    arena.fire.x,
    arena.fire.y,
    arena.fire.hp,
    arena.fire.hp,
    loader,
    reducedMotion,
  );
  container.addChild(fire.container);

  return { container, fire, light };
}

/** The shape obstacle walls, used by `?art=off` and when no prop texture loads. */
function createObstacleShapes(arena: Arena): Graphics {
  const obstacles = new Graphics();
  for (const obstacle of arena.obstacles) {
    obstacles
      .rect(obstacle.x, obstacle.y, obstacle.width, obstacle.height)
      .fill(COLOR_COOL_MID)
      .stroke({ width: 2, color: COLOR_MUTED_STONE });
  }
  return obstacles;
}
