import { describe, expect, it } from 'vitest';

import {
  canFire,
  consumeRound,
  createAmmo,
  reloadDurationMs,
  reloadProgress,
  resetAmmo,
  stepAmmo,
} from '../../client/src/game/ammo.ts';

const MAGAZINE = 12;
const RELOAD_MS = 1200;

describe('ammo', () => {
  it('starts with a full magazine ready to fire', () => {
    const ammo = createAmmo(MAGAZINE);
    expect(ammo.rounds).toBe(12);
    expect(ammo.reloading).toBe(false);
    expect(canFire(ammo, 0)).toBe(true);
  });

  it('spends twelve rounds and starts a reload on the last one', () => {
    let ammo = createAmmo(MAGAZINE);
    let nowMs = 0;
    for (let shot = 0; shot < 11; shot += 1) {
      ammo = consumeRound(ammo, nowMs, RELOAD_MS);
      nowMs += 100;
      expect(ammo.reloading).toBe(false);
    }
    expect(ammo.rounds).toBe(1);

    ammo = consumeRound(ammo, nowMs, RELOAD_MS);
    expect(ammo.rounds).toBe(0);
    expect(ammo.reloading).toBe(true);
    expect(ammo.reloadEndsAtMs).toBe(nowMs + RELOAD_MS);
  });

  it('blocks fire until the reload completes, then refills', () => {
    let ammo = consumeRound(createAmmo(1), 0, RELOAD_MS);
    expect(ammo.rounds).toBe(0);
    expect(canFire(ammo, 0)).toBe(false);
    expect(canFire(ammo, RELOAD_MS - 1)).toBe(false);

    const early = stepAmmo(ammo, RELOAD_MS - 1);
    expect(early).toBe(ammo);

    ammo = stepAmmo(ammo, RELOAD_MS);
    expect(ammo.rounds).toBe(1);
    expect(ammo.reloading).toBe(false);
    expect(canFire(ammo, RELOAD_MS)).toBe(true);
  });

  it('reloads in 1.2 s normally and 960 ms inside the light', () => {
    expect(reloadDurationMs(false)).toBe(1200);
    expect(reloadDurationMs(true)).toBe(960);
  });

  it('reports reload progress from 0 to 1 and 0 when ready', () => {
    const loaded = createAmmo(1);
    expect(reloadProgress(loaded, 0)).toBe(0);

    const reloading = consumeRound(loaded, 500, RELOAD_MS);
    expect(reloadProgress(reloading, 500)).toBe(0);
    expect(reloadProgress(reloading, 1100)).toBeCloseTo(0.5);
    expect(reloadProgress(reloading, 1700)).toBe(1);

    const ready = stepAmmo(reloading, 1700);
    expect(reloadProgress(ready, 1700)).toBe(0);
  });

  it('resets to a full magazine for the current capacity', () => {
    const reloading = consumeRound(createAmmo(12), 0, RELOAD_MS);
    const empty = consumeRound(reloading, 0, RELOAD_MS);
    const reset = resetAmmo(empty);
    expect(reset.rounds).toBe(12);
    expect(reset.reloading).toBe(false);
    expect(canFire(reset, 0)).toBe(true);
  });
});
