/**
 * Pixi drawing for the fixed playfield and player avatars (GDD §18).
 *
 * Nothing here reads game state; the game loop owns positions and calls these
 * setters once per frame.
 */
import { CAMPSITE } from '@emberfall/content';
import { Container, Graphics, Text } from 'pixi.js';

import {
  AIM_LINE_LENGTH_PX,
  COLOR_COOL_MID,
  COLOR_DEEP_SHADOW,
  COLOR_FIRE_CORE,
  COLOR_NIGHT,
  COLOR_PLAYER_OUTLINE,
  COLOR_TEXT,
  GRID_SPACING_PX,
  PLAYER_RADIUS_PX,
  PLAYFIELD_HEIGHT_PX,
  PLAYFIELD_WIDTH_PX,
} from '../game/constants';
import type { AssetLoader } from './assets';
import type { MotionPose } from './motion';
import { createWorldLayer } from './world';

/**
 * Background for the arena. With art loaded, the campsite world layer replaces
 * the shape grid; otherwise the original 80 px grid and border stay in place.
 */
export function createPlayfieldBackground(loader: AssetLoader | null = null): Container {
  const world = createWorldLayer(CAMPSITE, loader);
  return world ?? createShapeBackground();
}

/** The `?art=off` background: night fill, 80 px grid, and a 2 px border. */
function createShapeBackground(): Container {
  const layer = new Container();

  const background = new Graphics();
  background.rect(0, 0, PLAYFIELD_WIDTH_PX, PLAYFIELD_HEIGHT_PX).fill(COLOR_NIGHT);
  layer.addChild(background);

  const grid = new Graphics();
  for (let x = GRID_SPACING_PX; x < PLAYFIELD_WIDTH_PX; x += GRID_SPACING_PX) {
    grid.moveTo(x, 0).lineTo(x, PLAYFIELD_HEIGHT_PX);
  }
  for (let y = GRID_SPACING_PX; y < PLAYFIELD_HEIGHT_PX; y += GRID_SPACING_PX) {
    grid.moveTo(0, y).lineTo(PLAYFIELD_WIDTH_PX, y);
  }
  grid.stroke({ width: 1, color: COLOR_DEEP_SHADOW });
  layer.addChild(grid);

  const border = new Graphics();
  border
    .rect(1, 1, PLAYFIELD_WIDTH_PX - 2, PLAYFIELD_HEIGHT_PX - 2)
    .stroke({ width: 2, color: COLOR_COOL_MID });
  layer.addChild(border);

  return layer;
}

/** One avatar: body, aim line, and a 12 px name tag. */
export class PlayerVisual {
  readonly container = new Container();

  private readonly body = new Graphics();
  private readonly shadow = new Graphics();
  private readonly label: Text;
  private readonly aimLine = new Graphics();
  private name: string;

  constructor(name: string, color: string) {
    this.name = name;

    this.aimLine
      .moveTo(PLAYER_RADIUS_PX + 2, 0)
      .lineTo(PLAYER_RADIUS_PX + 2 + AIM_LINE_LENGTH_PX, 0)
      .stroke({ width: 2, color: COLOR_FIRE_CORE });

    this.shadow
      .ellipse(0, PLAYER_RADIUS_PX - 1, PLAYER_RADIUS_PX + 2, 2.5)
      .fill({ color: COLOR_NIGHT, alpha: 0.45 });

    this.body
      .circle(0, 0, PLAYER_RADIUS_PX)
      .fill(color)
      .stroke({ width: 1, color: COLOR_PLAYER_OUTLINE });

    this.label = new Text({
      text: name,
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 12,
        fill: COLOR_TEXT,
        align: 'center',
      },
    });
    this.label.anchor.set(0.5, 1);
    this.label.position.set(0, -PLAYER_RADIUS_PX - 4);

    // Aim line and name tag stay outside the body so they never bob or lean.
    this.container.addChild(this.shadow, this.aimLine, this.body, this.label);
  }

  setName(name: string): void {
    if (name === this.name) {
      return;
    }
    this.name = name;
    this.label.text = name;
  }

  setPosition(x: number, y: number): void {
    this.container.position.set(x, y);
  }

  setAim(aim: number): void {
    this.aimLine.rotation = aim;
  }

  /**
   * Applies the pure motion pose: bob and lean move only the body, while the aim
   * line and name tag stay fixed. Frame 1 shifts half a pixel for the step.
   */
  setMotion(pose: MotionPose): void {
    this.body.y = pose.bobPx;
    this.body.rotation = pose.leanRad;
    this.body.scale.x = 1;
    this.body.x = pose.stepFrame === 1 ? 0.5 : 0;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
