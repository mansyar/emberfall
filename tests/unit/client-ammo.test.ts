import { describe, expect, it } from 'vitest';

import {
  canFire,
  consumeRound,
  createAmmo,
  equipWeapon,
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

  it('scales any weapon reload: 1.2 s normally and 960 ms inside the light', () => {
    expect(reloadDurationMs(false, 1200)).toBe(1200);
    expect(reloadDurationMs(true, 1200)).toBe(960);
    expect(reloadDurationMs(false, 1800)).toBe(1800);
    expect(reloadDurationMs(true, 1800)).toBe(1440);
    expect(reloadDurationMs(false, 0)).toBe(0);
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

  it('resets to a full magazine and cancels a reload on weapon swap', () => {
    const reloading = consumeRound(createAmmo(1, 'ember_pistol'), 0, RELOAD_MS);
    expect(reloading.reloading).toBe(true);

    const swapped = equipWeapon(reloading, { id: 'scatter', magazineSize: 6 });
    expect(swapped.weaponId).toBe('scatter');
    expect(swapped.magazineSize).toBe(6);
    expect(swapped.rounds).toBe(6);
    expect(swapped.reloading).toBe(false);
    expect(swapped.reloadEndsAtMs).toBe(0);
    expect(canFire(swapped, 0)).toBe(true);

    const back = equipWeapon(swapped, { id: 'ember_pistol', magazineSize: 12 });
    expect(back.weaponId).toBe('ember_pistol');
    expect(back.rounds).toBe(12);
  });

  it('keeps a half-spent magazine when the same weapon is re-applied', () => {
    const ammo = consumeRound(createAmmo(12, 'needle'), 0, RELOAD_MS);
    expect(equipWeapon(ammo, { id: 'needle', magazineSize: 12 })).toBe(ammo);
  });
});
