import { describe, expect, it } from 'vitest';

import type { CollisionArena } from '../../client/src/game/collision.ts';
import {
  beginDash,
  dashCooldownRemainingMs,
  IDLE_DASH,
  stepDash,
  type DashState,
} from '../../client/src/game/dash.ts';

const RADIUS = 6;

function openArena(): CollisionArena {
  return { width: 1280, height: 720, obstacles: [] };
}

function runDash(
  state: DashState,
  start: { x: number; y: number },
  arena: CollisionArena,
  steps = 16,
  dtMs = 10,
): { state: DashState; position: { x: number; y: number } } {
  let current = state;
  let position = start;
  for (let index = 0; index < steps; index += 1) {
    const stepped = stepDash(current, position, dtMs, RADIUS, arena);
    current = stepped.state;
    position = stepped.position;
  }
  return { state: current, position };
}

describe('client dash', () => {
  it('covers 51.2 px over 160 ms in the open', () => {
    const started = beginDash(IDLE_DASH, 1000, { x: 1, y: 0 }, 0);
    const ended = runDash(started, { x: 100, y: 100 }, openArena());

    expect(ended.position.x).toBeCloseTo(151.2);
    expect(ended.position.y).toBeCloseTo(100);
    expect(ended.state.active).toBe(false);
    expect(dashCooldownRemainingMs(ended.state, 1160)).toBeCloseTo(1240);
  });

  it('ignores a second dash inside the 1400 ms cooldown', () => {
    const started = beginDash(IDLE_DASH, 1000, { x: 1, y: 0 }, 0);
    const ended = runDash(started, { x: 100, y: 100 }, openArena());

    const retried = beginDash(ended.state, 2000, { x: 1, y: 0 }, 0);

    expect(retried).toBe(ended.state);
    expect(retried.active).toBe(false);
    expect(retried.lastStartedAtMs).toBe(1000);
    expect(dashCooldownRemainingMs(retried, 2000)).toBeCloseTo(400);
  });

  it('dashes toward the aim when no movement key is held', () => {
    const started = beginDash(IDLE_DASH, 1000, { x: 0, y: 0 }, Math.PI / 2);
    const ended = runDash(started, { x: 100, y: 100 }, openArena());

    expect(ended.position.y).toBeCloseTo(151.2);
    expect(ended.position.x).toBeCloseTo(100);
  });

  it('stops early at a wall instead of sliding into it', () => {
    const arena: CollisionArena = {
      width: 400,
      height: 400,
      obstacles: [{ x: 100, y: 0, width: 100, height: 100 }],
    };
    const started = beginDash(IDLE_DASH, 1000, { x: 1, y: 0 }, 0);
    const ended = runDash(started, { x: 80, y: 50 }, arena);

    expect(ended.position.x).toBeCloseTo(100 - RADIUS);
    expect(ended.state.active).toBe(false);
    expect(ended.position.x - 80).toBeLessThan(51.2);
  });

  it('allows the next dash once the cooldown has elapsed', () => {
    const started = beginDash(IDLE_DASH, 1000, { x: 1, y: 0 }, 0);
    const ended = runDash(started, { x: 100, y: 100 }, openArena());

    const retried = beginDash(ended.state, 2400, { x: 0, y: 1 }, 0);

    expect(retried.active).toBe(true);
    expect(retried.direction).toEqual({ x: 0, y: 1 });
  });

  it('honours a shorter loadout cooldown for starting and reporting', () => {
    const started = beginDash(IDLE_DASH, 1000, { x: 1, y: 0 }, 0, 980);
    const ended = runDash(started, { x: 100, y: 100 }, openArena());

    expect(beginDash(ended.state, 1500, { x: 1, y: 0 }, 0, 980).active).toBe(false);
    expect(dashCooldownRemainingMs(ended.state, 1500, 980)).toBeCloseTo(480);

    const retried = beginDash(ended.state, 1980, { x: 1, y: 0 }, 0, 980);
    expect(retried.active).toBe(true);
  });
});
