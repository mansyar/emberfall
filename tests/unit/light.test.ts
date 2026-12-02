import { describe, expect, it } from 'vitest';

import { MIN_LIGHT_RADIUS_PX, isInsideLight, lightRadiusForNight } from '@emberfall/shared';

const fire = { x: 640, y: 380 };

describe('lightRadiusForNight', () => {
  it('is the base radius on night one', () => {
    expect(lightRadiusForNight(160, 5, 1)).toBe(160);
  });

  it('shrinks five pixels per night', () => {
    expect(lightRadiusForNight(160, 5, 2)).toBe(155);
    expect(lightRadiusForNight(160, 5, 10)).toBe(115);
  });

  it('never shrinks below the floor', () => {
    expect(lightRadiusForNight(160, 30, 10)).toBe(MIN_LIGHT_RADIUS_PX);
    expect(lightRadiusForNight(50, 5, 10)).toBe(MIN_LIGHT_RADIUS_PX);
  });
});

describe('isInsideLight', () => {
  it('includes the centre and the boundary', () => {
    expect(isInsideLight(fire, fire, 160)).toBe(true);
    expect(isInsideLight({ x: fire.x + 160, y: fire.y }, fire, 160)).toBe(true);
  });

  it('excludes a point just outside the radius', () => {
    expect(isInsideLight({ x: fire.x + 160.5, y: fire.y }, fire, 160)).toBe(false);
  });

  it('measures diagonally', () => {
    const diagonal = { x: fire.x + 90, y: fire.y + 120 };

    expect(isInsideLight(diagonal, fire, 150)).toBe(true);
    expect(isInsideLight(diagonal, fire, 149)).toBe(false);
  });
});
