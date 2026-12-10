import { describe, expect, it } from 'vitest';

import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  MAX_ENEMIES,
  MAX_FRAME_BYTES,
  MAX_PLAYERS,
  MAX_STRING_BYTES,
  decodeMessage,
  encodeMessage,
  type SnapshotMessage,
} from '@emberfall/shared';

/**
 * The largest room state NFR-1 allows: four players with maximum-length names
 * and a full ember carry, plus forty enemies with varied kinds and HP. Ember and
 * projectile lists are covered by the protocol round-trip tests; this case is the
 * one the 20 Hz tick sends every player, every 50 ms.
 */
function budgetSnapshot(): SnapshotMessage {
  const longName = 'n'.repeat(MAX_STRING_BYTES);

  return {
    type: 'snapshot',
    tick: 123_456,
    serverTimeMs: 200_000,
    roomCode: 'K7QP',
    preset: 'blaze',
    arenaId: 'campsite',
    night: 10,
    phase: 0,
    remainingMs: 70_000,
    lightRadius: 115,
    flareCharge: 100,
    fireHp: 100,
    fireMaxHp: 100,
    ended: false,
    players: Array.from({ length: MAX_PLAYERS }, (_, index) => ({
      id: `p${index + 1}`,
      name: longName,
      x: index * 100,
      y: index * 50,
      aim: index * 0.5,
      hp: 100,
      downed: false,
      kills: 250,
      embers: 3,
      tag: 4,
      bleedoutMs: 20000,
      revives: 255,
      weaponId: (index % 3) + 1,
      shield: 200,
    })),
    embers: [],
    enemies: Array.from({ length: MAX_ENEMIES }, (_, index) => ({
      id: index + 1,
      kind: (index % 5) + 1,
      x: (index * 17) % 1280,
      y: (index * 29) % 720,
      hp: 6 + index,
      maxHp: 60 + index,
      burning: false,
      slowed: false,
    })),
    projectiles: [],
    away: [],
    boss: {
      id: 1,
      kind: 6,
      x: 640,
      y: 360,
      hp: 1600,
      maxHp: 2400,
      phase: BOSS_PHASE.two,
      state: BOSS_STATE.active,
      shieldUp: false,
      burning: false,
      slowed: false,
      weakPointMs: 4000,
      enrageMs: 120000,
      warningMs: 0,
      attackKind: BOSS_ATTACK_KIND.slam,
      attackImpactMs: 150,
    },
  };
}

describe('snapshot budget (NFR-1)', () => {
  it('encodes the four-player, forty-enemy boss snapshot in 1277 bytes and under the 2 KB cap', () => {
    const snapshot = budgetSnapshot();
    const encoded = encodeMessage(snapshot);

    // 6-byte header + 1266-byte payload: 4 tick, 4 serverTimeMs, 6 room code,
    // 7 night clock, 13 fire/light/flare, 2 counts, 4x96 player (3 revive
    // bytes, 1 weapon byte, and 1 shield byte each), 1 ember count, 681 enemies
    // (17 bytes each with a status byte carrying burning and slowed), 1
    // projectile count, 41 boss (one status byte), 1 away count, 1 preset byte,
    // 1 paused byte (v14), 1 arena byte, 1 hazards count byte (v16),
    // 2 run identity bytes (v17, empty).
    expect(encoded.byteLength).toBe(1277);
    expect(MAX_FRAME_BYTES).toBe(8192);
    expect(encoded.byteLength).toBeLessThan(MAX_FRAME_BYTES);
    expect(decodeMessage(encoded)).toEqual({ ok: true, message: snapshot });
  });
});
