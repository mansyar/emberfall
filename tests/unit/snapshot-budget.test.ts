import { describe, expect, it } from 'vitest';

import {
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
    roomCode: 'K7QP',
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
    })),
    embers: [],
    enemies: Array.from({ length: MAX_ENEMIES }, (_, index) => ({
      id: index + 1,
      kind: (index % 5) + 1,
      x: (index * 17) % 1280,
      y: (index * 29) % 720,
      hp: 6 + index,
      maxHp: 60 + index,
    })),
    projectiles: [],
  };
}

describe('snapshot budget (NFR-1)', () => {
  it('encodes the four-player, forty-enemy snapshot in 1177 bytes and under the 8192 cap', () => {
    const snapshot = budgetSnapshot();
    const encoded = encodeMessage(snapshot);

    // 6-byte header + 1171-byte payload: 4 tick, 6 room code, 7 night clock,
    // 13 fire/light/flare (one new byte for flareCharge), 2 counts,
    // 4x94 player (3 revive bytes each), 1 ember count, 641 enemies.
    expect(encoded.byteLength).toBe(1177);
    expect(MAX_FRAME_BYTES).toBe(8192);
    expect(encoded.byteLength).toBeLessThan(MAX_FRAME_BYTES);
    expect(decodeMessage(encoded)).toEqual({ ok: true, message: snapshot });
  });
});
