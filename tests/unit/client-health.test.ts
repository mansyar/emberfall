import { describe, expect, it } from 'vitest';

import {
  adoptServerHealth,
  applyContact,
  applyDamage,
  FULL_HEALTH,
  isContactHit,
} from '../../client/src/game/health.ts';

const contact = { x: 100, y: 100, radius: 10, damage: 10 };

describe('client health', () => {
  it('lands contact only when the bodies touch', () => {
    expect(isContactHit({ x: 116, y: 100 }, contact, 6)).toBe(true);
    expect(isContactHit({ x: 116.01, y: 100 }, contact, 6)).toBe(false);
  });

  it('subtracts damage and downs at zero', () => {
    const hurt = applyDamage(FULL_HEALTH, 30);
    expect(hurt).toEqual({ hp: 70, downed: false });

    const downed = applyDamage({ hp: 10, downed: false }, 25);
    expect(downed).toEqual({ hp: 0, downed: true });

    expect(applyDamage(downed, 10)).toBe(downed);
  });

  it('reaches zero after ten 10-damage contacts and stays downed', () => {
    let state = FULL_HEALTH;
    for (let step = 0; step < 10; step += 1) {
      state = applyContact(state, { x: 112, y: 100 }, contact, 6);
    }

    expect(state).toEqual({ hp: 0, downed: true });
    expect(applyContact(state, { x: 100, y: 100 }, contact, 6)).toBe(state);
  });

  it('ignores a contact that is out of reach', () => {
    expect(applyContact(FULL_HEALTH, { x: 130, y: 100 }, contact, 6)).toBe(FULL_HEALTH);
    expect(applyContact(FULL_HEALTH, { x: 112, y: 100 }, contact, 6).hp).toBe(90);
  });

  it('lets snapshots confirm damage but never heal', () => {
    const hurt = { hp: 40, downed: false };
    expect(adoptServerHealth(hurt, 100, false)).toBe(hurt);
    expect(adoptServerHealth(hurt, 35, false)).toEqual({ hp: 35, downed: false });
  });

  it('adopts a downed snapshot and never resurrects', () => {
    const downed = adoptServerHealth(FULL_HEALTH, 100, true);
    expect(downed).toEqual({ hp: 100, downed: true });
    expect(adoptServerHealth(downed, 100, false)).toBe(downed);
  });
});
