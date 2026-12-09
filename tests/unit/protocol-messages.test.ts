import { describe, expect, it } from 'vitest';
import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  ENEMY_STATUS_FLAG,
  MAX_BOSS_HP,
  MAX_CHAIN_ARC_POINTS,
  MAX_HP,
  MESSAGE_TAG,
  PROTOCOL_VERSION,
  decodeMessage,
  encodeMessage,
  type BossAttackMessage,
  type ChainArcMessage,
  type LoadoutMessage,
  type ProtocolMessage,
  type SnapshotBoss,
  type SnapshotMessage,
  type StokeMessage,
} from '@emberfall/shared';
import {
  state,
  snapshot,
  enemyContact,
  pick,
  ready,
  revive,
  helpPing,
  revived,
  reviveBurst,
  helpPingEvent,
  offer,
  loadout,
  stokeStart,
  stokeStop,
  flareFired,
  chainArc,
  bellPulse,
  rawFrame,
  RawWriter,
  rawSnapshotFrame,
  rawStateFrame,
  rawEnemyContactFrame,
} from './protocol-fixtures.ts';

describe('night loop message tags', () => {
  it('uses tags 13 through 16 for pick, ready, offer, and loadout', () => {
    expect(encodeMessage(pick).at(5)).toBe(13);
    expect(encodeMessage(ready).at(5)).toBe(14);
    expect(encodeMessage(offer).at(5)).toBe(15);
    expect(encodeMessage(loadout).at(5)).toBe(16);
  });

  it('round-trips an offer with catch-up picks and expiry', () => {
    const result = decodeMessage(encodeMessage(offer));

    expect(result).toEqual({ ok: true, message: offer });
  });

  it('round-trips a private loadout', () => {
    const result = decodeMessage(encodeMessage(loadout));

    expect(result).toEqual({ ok: true, message: loadout });
  });

  it('round-trips a ten-card loadout with its weapon id', () => {
    const tenCards: LoadoutMessage = {
      type: 'loadout',
      playerId: 'p1',
      weaponId: 2,
      cards: Array.from({ length: 10 }, (_, index) => ({ cardId: `card_${index}`, stacks: 1 })),
    };

    expect(decodeMessage(encodeMessage(tenCards))).toEqual({ ok: true, message: tenCards });
  });

  it('rejects a loadout with more than 32 cards', () => {
    const tooMany: LoadoutMessage = {
      type: 'loadout',
      playerId: 'p1',
      weaponId: 1,
      cards: Array.from({ length: 33 }, (_, index) => ({ cardId: `card_${index}`, stacks: 1 })),
    };

    expect(() => encodeMessage(tooMany)).toThrow(/at most 32 cards/);
  });

  it('round-trips a ready toggle', () => {
    expect(decodeMessage(encodeMessage({ ...ready, ready: false }))).toEqual({
      ok: true,
      message: { ...ready, ready: false },
    });
  });

  it('rejects an empty card id on the wire', () => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.pick);
    writer.string('p1');
    writer.string('');

    const result = decodeMessage(writer.frame());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects an offer tag outside 0..4 on the wire', () => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.offer);
    writer.u8(1);
    writer.string('sharpened_embers');
    writer.u8(5);
    writer.u8(0);
    writer.u8(0);
    writer.u32(20000);

    const result = decodeMessage(writer.frame());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });
});

describe('enemy contact frames', () => {
  it('uses tag 12 and a 22-byte payload', () => {
    const encoded = encodeMessage(enemyContact);
    const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);

    expect(encoded.at(5)).toBe(12);
    expect(view.getUint32(0, true)).toBe(2 + 22);
  });

  it('round-trips an enemy id, position, radius, and damage', () => {
    const result = decodeMessage(encodeMessage(enemyContact));

    expect(result).toEqual({ ok: true, message: enemyContact });
  });

  it('rejects a contact frame that stops early', () => {
    const encoded = encodeMessage(enemyContact);
    const result = decodeMessage(encoded.slice(0, encoded.byteLength - 1));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('truncated');
    }
  });

  it('rejects a non-finite contact float', () => {
    const frame = rawEnemyContactFrame({ x: Number.NaN, radius: 16, damage: 10 });
    const result = decodeMessage(frame);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects a negative radius or damage on the wire', () => {
    const radiusFrame = rawEnemyContactFrame({ x: 0, radius: -1, damage: 10 });
    const damageFrame = rawEnemyContactFrame({ x: 0, radius: 16, damage: -1 });

    expect(decodeMessage(radiusFrame).ok).toBe(false);
    expect(decodeMessage(damageFrame).ok).toBe(false);
  });

  it('rejects an invalid contact before encoding', () => {
    expect(() => encodeMessage({ ...enemyContact, enemyId: 0x10000 })).toThrow();
    expect(() => encodeMessage({ ...enemyContact, radius: -1 })).toThrow();
    expect(() => encodeMessage({ ...enemyContact, damage: -1 })).toThrow();
    expect(() => encodeMessage({ ...enemyContact, x: Number.NaN })).toThrow();
  });
});

describe('v4 revive and help ping messages', () => {
  it('keeps the v4 tags under protocol version 18', () => {
    expect(PROTOCOL_VERSION).toBe(18);
  });

  it('uses tags 17 through 21 for the revive intents and events', () => {
    expect(encodeMessage(revive).at(5)).toBe(17);
    expect(encodeMessage(helpPing).at(5)).toBe(18);
    expect(encodeMessage(revived).at(5)).toBe(19);
    expect(encodeMessage(reviveBurst).at(5)).toBe(20);
    expect(encodeMessage(helpPingEvent).at(5)).toBe(21);
  });

  it('writes the documented payload sizes', () => {
    const declared = (encoded: Uint8Array): number =>
      new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

    // The declared length includes the version and tag bytes, then the payload.
    expect(declared(encodeMessage(revive))).toBe(2 + (2 + 2));
    expect(declared(encodeMessage(helpPing))).toBe(2);
    expect(declared(encodeMessage(revived))).toBe(2 + (2 + 2 + 3 + 2 + 4 + 1));
    expect(declared(encodeMessage(reviveBurst))).toBe(2 + (2 + 2 + 2 + 2 + 1));
    expect(declared(encodeMessage(helpPingEvent))).toBe(2 + (2 + 2 + 4 * 2));
  });

  it('round-trips both new snapshot fields at their wire limits', () => {
    const player = {
      id: 'p1',
      name: 'Ada',
      x: 0,
      y: 0,
      aim: 0,
      hp: 0,
      downed: true,
      kills: 0,
      embers: 0,
      tag: 0,
      bleedoutMs: 20000,
      revives: 255,
      weaponId: 255,
      shield: MAX_HP,
    };
    const message: SnapshotMessage = { ...snapshot, players: [player] };

    expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });

  it('rejects a bleedout outside uint16 or revives outside uint8 before encoding', () => {
    const [player] = snapshot.players;
    if (player === undefined) {
      throw new Error('The snapshot fixture must carry a player.');
    }

    expect(() =>
      encodeMessage({ ...snapshot, players: [{ ...player, bleedoutMs: 0x10000 }] }),
    ).toThrow();
    expect(() =>
      encodeMessage({ ...snapshot, players: [{ ...player, bleedoutMs: -1 }] }),
    ).toThrow();
    expect(() => encodeMessage({ ...snapshot, players: [{ ...player, revives: 256 }] })).toThrow();
  });

  it('rejects a revived message whose HP is outside the wire range', () => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.revived);
    writer.string('p1');
    writer.string('Ada');
    writer.f32(-1);
    writer.u8(0);

    const result = decodeMessage(writer.frame());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects a revived message whose names run past the frame', () => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.revived);
    writer.string('p1');
    writer.u16(5);
    writer.u8(0x41);

    const result = decodeMessage(writer.frame());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('truncated');
    }
  });

  it('round-trips a pause intent with set semantics', () => {
    expect(decodeMessage(encodeMessage({ type: 'pause', paused: true }))).toEqual({
      ok: true,
      message: { type: 'pause', paused: true },
    });
    expect(decodeMessage(encodeMessage({ type: 'pause', paused: false }))).toEqual({
      ok: true,
      message: { type: 'pause', paused: false },
    });
  });

  it('decodes a paused snapshot byte and omits the field when false', () => {
    const paused = decodeMessage(rawSnapshotFrame({ paused: true }));
    expect(paused.ok).toBe(true);
    if (paused.ok && paused.message.type === 'snapshot') {
      expect(paused.message.paused).toBe(true);
    }
    const live = decodeMessage(rawSnapshotFrame({ paused: false }));
    expect(live.ok).toBe(true);
    if (live.ok && live.message.type === 'snapshot') {
      expect(live.message.paused).toBeUndefined();
    }
  });

  it('rejects an unknown tag after the v10 range', () => {
    const result = decodeMessage(rawFrame([PROTOCOL_VERSION, 35]));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('unknown_type');
    }
  });
});

describe('v5 end-of-run messages', () => {
  it('uses tags 22 through 24 for restart, leave, and runRestarted', () => {
    expect(encodeMessage({ type: 'restart' }).at(5)).toBe(22);
    expect(encodeMessage({ type: 'leave' }).at(5)).toBe(23);
    expect(encodeMessage({ type: 'runRestarted' }).at(5)).toBe(24);
  });

  it('writes the documented small frames', () => {
    const declared = (encoded: Uint8Array): number =>
      new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

    for (const message of [{ type: 'restart' } as const, { type: 'leave' } as const]) {
      const encoded = encodeMessage(message);
      expect(declared(encoded)).toBe(2);
      expect(encoded.byteLength).toBe(6);
    }

    // runRestarted carries the recipient's fresh token and the new run id
    // (both empty when absent): two-byte length prefixes plus string bytes.
    const restarted = encodeMessage({ type: 'runRestarted' });
    expect(declared(restarted)).toBe(6);
    expect(restarted.byteLength).toBe(10);
  });

  it('round-trips restart and leave', () => {
    expect(decodeMessage(encodeMessage({ type: 'restart' }))).toEqual({
      ok: true,
      message: { type: 'restart' },
    });
    expect(decodeMessage(encodeMessage({ type: 'leave' }))).toEqual({
      ok: true,
      message: { type: 'leave' },
    });
  });

  it('round-trips the runRestarted broadcast', () => {
    expect(decodeMessage(encodeMessage({ type: 'runRestarted' }))).toEqual({
      ok: true,
      message: { type: 'runRestarted' },
    });
  });

  it('round-trips records messages under protocol version 18', () => {
    expect(PROTOCOL_VERSION).toBe(18);
    expect(encodeMessage({ type: 'recordsRequest', identityToken: 'token-1' }).at(5)).toBe(31);
    expect(encodeMessage({ type: 'clearStats', identityToken: 'token-1' }).at(5)).toBe(33);
    expect(encodeMessage({ type: 'recordsCleared' }).at(5)).toBe(34);

    expect(
      decodeMessage(encodeMessage({ type: 'recordsRequest', identityToken: 'token-1' })),
    ).toEqual({ ok: true, message: { type: 'recordsRequest', identityToken: 'token-1' } });
    expect(decodeMessage(encodeMessage({ type: 'clearStats', identityToken: 'token-1' }))).toEqual({
      ok: true,
      message: { type: 'clearStats', identityToken: 'token-1' },
    });
    expect(decodeMessage(encodeMessage({ type: 'recordsCleared' }))).toEqual({
      ok: true,
      message: { type: 'recordsCleared' },
    });

    const response: ProtocolMessage = {
      type: 'recordsResponse',
      runs: [
        {
          runId: 'run-2',
          endedAt: '2026-12-10T02:00:00.000Z',
          outcome: 'defeat',
          difficulty: 'ember',
          arena: 'pond',
          nightsReached: 4,
          durationS: 800,
          seed: 'seed-2',
          kills: 7,
          revives: 1,
          damage: 300,
          downs: 0,
        },
        {
          runId: 'run-1',
          endedAt: '2026-12-10T01:00:00.000Z',
          outcome: 'victory',
          difficulty: 'blaze',
          arena: 'chapel',
          nightsReached: 10,
          durationS: 605,
          seed: 'seed-1',
          kills: 12,
          revives: 1,
          damage: 3456,
          downs: 2,
        },
      ],
      bests: { bestNight: 10, mostRevives: 1, fastestVictoryS: 605, totalRuns: 2 },
    };
    expect(encodeMessage(response).at(5)).toBe(32);
    expect(decodeMessage(encodeMessage(response))).toEqual({ ok: true, message: response });

    const empty: ProtocolMessage = {
      type: 'recordsResponse',
      runs: [],
      bests: { bestNight: 0, mostRevives: 0, fastestVictoryS: null, totalRuns: 0 },
    };
    expect(decodeMessage(encodeMessage(empty))).toEqual({ ok: true, message: empty });
  });

  it('rejects a v4-tagged restart with version_mismatch', () => {
    const result = decodeMessage(rawFrame([4, MESSAGE_TAG.restart]));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(4);
    }
  });
});

describe('v6 stoke and dawn flare messages', () => {
  const declared = (encoded: Uint8Array): number =>
    new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

  const stokeFrame = (phase: number, charge: number): Uint8Array => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.stoke);
    writer.u8(phase);
    writer.u8(charge);
    return writer.frame();
  };

  const flareFrame = (
    charge: number,
    tier: number,
    cleared: number,
    emberHeal: number,
  ): Uint8Array => {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.flareFired);
    writer.u8(charge);
    writer.u8(tier);
    writer.u16(cleared);
    writer.u8(emberHeal);
    return writer.frame();
  };

  it('uses tags 25 and 26', () => {
    expect(MESSAGE_TAG.stoke).toBe(25);
    expect(MESSAGE_TAG.flareFired).toBe(26);
    expect(encodeMessage(stokeStart).at(5)).toBe(25);
    expect(encodeMessage(flareFired).at(5)).toBe(26);
  });

  it('writes the documented payload sizes', () => {
    expect(declared(encodeMessage(stokeStart))).toBe(2 + 2);
    expect(declared(encodeMessage(stokeStop))).toBe(2 + 2);
    expect(declared(encodeMessage(flareFired))).toBe(2 + 5);
  });

  it('round-trips stoke start, stoke stop, and flareFired', () => {
    for (const message of [stokeStart, stokeStop, flareFired]) {
      expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
    }
  });

  it('rejects out-of-range stoke phase and charge before encoding', () => {
    expect(() =>
      encodeMessage({ ...stokeStart, phase: 2 as unknown as StokeMessage['phase'] }),
    ).toThrow();
    expect(() => encodeMessage({ ...stokeStop, charge: 101 })).toThrow();
    expect(() => encodeMessage({ ...stokeStop, charge: -1 })).toThrow();
  });

  it('rejects out-of-range flare fields before encoding', () => {
    expect(() => encodeMessage({ ...flareFired, charge: 101 })).toThrow();
    expect(() => encodeMessage({ ...flareFired, tier: 3 })).toThrow();
    expect(() => encodeMessage({ ...flareFired, cleared: -1 })).toThrow();
    expect(() => encodeMessage({ ...flareFired, emberHeal: 256 })).toThrow();
    expect(() => encodeMessage({ ...snapshot, flareCharge: 101 })).toThrow();
  });

  it('rejects out-of-range stoke, flare, and snapshot fields on the wire', () => {
    for (const frame of [
      stokeFrame(2, 0),
      stokeFrame(0, 101),
      flareFrame(101, 2, 9, 45),
      flareFrame(67, 3, 9, 45),
      rawSnapshotFrame({ flareCharge: 101 }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });
});

describe('v7 boss snapshot and attack messages', () => {
  const boss: SnapshotBoss = {
    id: 1,
    kind: 6,
    x: 640,
    y: 360,
    hp: 1600,
    maxHp: 2400,
    phase: BOSS_PHASE.two,
    state: BOSS_STATE.active,
    shieldUp: false,
    weakPointMs: 4000,
    enrageMs: 120000,
    warningMs: 1000,
    attackKind: BOSS_ATTACK_KIND.slam,
    attackImpactMs: 150,
    burning: false,
    slowed: false,
  };
  const bossSnapshot: SnapshotMessage = {
    ...snapshot,
    tick: 99,
    serverTimeMs: 12_345,
    night: 5,
    boss,
  };
  const bossAttack: BossAttackMessage = {
    type: 'bossAttack',
    attackId: 1,
    attackKind: BOSS_ATTACK_KIND.bash,
    x: 640,
    y: 360,
    angle: 0.75,
    startedAtMs: 10_000,
    impactAtMs: 10_700,
    radius: 70,
    arcDeg: 90,
    damage: 18,
    fireDamage: 10,
    knockback: 80,
  };
  const declared = (encoded: Uint8Array): number =>
    new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

  /** Builds a boss attack frame whose enum and floats bypass the encoder. */
  function rawBossAttackFrame(
    overrides: {
      readonly attackKind?: number;
      readonly x?: number;
      readonly y?: number;
      readonly angle?: number;
      readonly radius?: number;
      readonly arcDeg?: number;
      readonly damage?: number;
      readonly fireDamage?: number;
      readonly knockback?: number;
    } = {},
  ): Uint8Array {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.bossAttack);
    writer.u16(1);
    writer.u8(overrides.attackKind ?? BOSS_ATTACK_KIND.bash);
    writer.f32(overrides.x ?? 640);
    writer.f32(overrides.y ?? 360);
    writer.f32(overrides.angle ?? 0.75);
    writer.u32(10_000);
    writer.u32(10_700);
    writer.f32(overrides.radius ?? 70);
    writer.f32(overrides.arcDeg ?? 90);
    writer.f32(overrides.damage ?? 18);
    writer.f32(overrides.fireDamage ?? 10);
    writer.f32(overrides.knockback ?? 80);
    return writer.frame();
  }

  it('uses tag 27 under protocol version 18', () => {
    expect(PROTOCOL_VERSION).toBe(18);
    expect(MESSAGE_TAG.bossAttack).toBe(27);
    expect(encodeMessage(bossAttack).at(4)).toBe(PROTOCOL_VERSION);
    expect(encodeMessage(bossAttack).at(5)).toBe(27);
  });

  it('writes the documented payload sizes', () => {
    expect(declared(encodeMessage(bossAttack))).toBe(45);
    expect(declared(encodeMessage(bossSnapshot))).toBe(
      declared(encodeMessage({ ...bossSnapshot, boss: null })) + 40,
    );
  });

  it('round-trips a populated boss snapshot', () => {
    expect(decodeMessage(encodeMessage(bossSnapshot))).toEqual({ ok: true, message: bossSnapshot });
  });

  it('round-trips a nonzero boss id', () => {
    const message = { ...bossSnapshot, boss: { ...boss, id: 7 } };

    expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });

  it('round-trips a boss attack event', () => {
    expect(decodeMessage(encodeMessage(bossAttack))).toEqual({ ok: true, message: bossAttack });
  });

  it('rejects a boss id beyond u16 before encoding', () => {
    expect(() => encodeMessage({ ...bossSnapshot, boss: { ...boss, id: 0x10000 } })).toThrow(
      /boss id must be a uint16/,
    );
  });

  it('rejects a boss id that does not fit the u16 wire field', () => {
    const result = decodeMessage(rawSnapshotFrame({ withBoss: true, bossId: 0x10000 }));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects a v6 header with version_mismatch', () => {
    const encoded = encodeMessage(bossSnapshot);
    encoded[4] = 6;
    const result = decodeMessage(encoded);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('version_mismatch');
      expect(result.error.receivedVersion).toBe(6);
    }
  });

  it('rejects invalid boss fields before encoding', () => {
    expect(() =>
      encodeMessage({ ...bossSnapshot, boss: { ...boss, hp: MAX_BOSS_HP + 1 } }),
    ).toThrow();
    expect(() =>
      encodeMessage({
        ...bossSnapshot,
        boss: { ...boss, phase: 3 as unknown as SnapshotBoss['phase'] },
      }),
    ).toThrow();
    expect(() =>
      encodeMessage({
        ...bossSnapshot,
        boss: { ...boss, state: 3 as unknown as SnapshotBoss['state'] },
      }),
    ).toThrow();
    expect(() =>
      encodeMessage({
        ...bossSnapshot,
        boss: { ...boss, attackKind: 5 as unknown as SnapshotBoss['attackKind'] },
      }),
    ).toThrow();
    expect(() => encodeMessage({ ...bossSnapshot, serverTimeMs: -1 })).toThrow();
  });

  it('rejects invalid boss attack fields before encoding', () => {
    expect(() =>
      encodeMessage({ ...bossAttack, attackKind: 5 as unknown as BossAttackMessage['attackKind'] }),
    ).toThrow();
    expect(() => encodeMessage({ ...bossAttack, attackId: 0x10000 })).toThrow();
    expect(() => encodeMessage({ ...bossAttack, damage: -1 })).toThrow();
    expect(() => encodeMessage({ ...bossAttack, impactAtMs: -1 })).toThrow();
    expect(() => encodeMessage({ ...bossAttack, x: Number.NaN })).toThrow();
  });

  it('rejects invalid boss fields on the wire', () => {
    for (const frame of [
      rawSnapshotFrame({ withBoss: true, bossHp: MAX_BOSS_HP + 1 }),
      rawSnapshotFrame({ withBoss: true, bossPhase: 3 }),
      rawSnapshotFrame({ withBoss: true, bossState: 3 }),
      rawSnapshotFrame({ withBoss: true, bossAttackKind: 5 }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });

  it('rejects non-finite boss fields on the wire', () => {
    for (const frame of [
      rawSnapshotFrame({ withBoss: true, bossX: Number.NaN }),
      rawSnapshotFrame({ withBoss: true, bossY: Number.NaN }),
      rawSnapshotFrame({ withBoss: true, bossHp: Number.NaN }),
      rawSnapshotFrame({ withBoss: true, bossMaxHp: Number.NaN }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });

  it('still accepts attackKind 0 in a boss snapshot', () => {
    const result = decodeMessage(rawSnapshotFrame({ withBoss: true, bossAttackKind: 0 }));

    expect(result.ok).toBe(true);
  });

  it('rejects attackKind 0 in a boss attack event', () => {
    const result = decodeMessage(rawBossAttackFrame({ attackKind: BOSS_ATTACK_KIND.none }));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }
  });

  it('rejects non-finite boss attack fields on the wire', () => {
    for (const frame of [
      rawBossAttackFrame({ x: Number.NaN }),
      rawBossAttackFrame({ y: Number.NaN }),
      rawBossAttackFrame({ angle: Number.NaN }),
      rawBossAttackFrame({ radius: Number.NaN }),
      rawBossAttackFrame({ arcDeg: Number.NaN }),
      rawBossAttackFrame({ damage: Number.NaN }),
      rawBossAttackFrame({ fireDamage: Number.NaN }),
      rawBossAttackFrame({ knockback: Number.NaN }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });
});

describe('v9 burning and chain arcs', () => {
  it('uses tag 28 for chainArc under protocol version 18', () => {
    expect(PROTOCOL_VERSION).toBe(18);
    expect(MESSAGE_TAG.chainArc).toBe(28);
    expect(ENEMY_STATUS_FLAG.burning).toBe(1);
    expect(ENEMY_STATUS_FLAG.slowed).toBe(2);
    expect(MAX_CHAIN_ARC_POINTS).toBe(8);
    expect(encodeMessage(chainArc).at(4)).toBe(PROTOCOL_VERSION);
    expect(encodeMessage(chainArc).at(5)).toBe(28);
  });

  it('round-trips burning status on enemies and the boss', () => {
    const burningBoss: SnapshotBoss = {
      id: 1,
      kind: 6,
      x: 640,
      y: 360,
      hp: 1600,
      maxHp: 2400,
      phase: BOSS_PHASE.two,
      state: BOSS_STATE.active,
      shieldUp: false,
      burning: true,
      slowed: false,
      weakPointMs: 4000,
      enrageMs: 120000,
      warningMs: 1000,
      attackKind: BOSS_ATTACK_KIND.slam,
      attackImpactMs: 150,
    };
    const message: SnapshotMessage = {
      ...snapshot,
      enemies: [
        { ...snapshot.enemies[0]!, burning: true },
        { id: 8, kind: 2, x: 10, y: 20, hp: 12, maxHp: 12, burning: false, slowed: false },
      ],
      boss: burningBoss,
    };

    expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });

  it('masks reserved status flag bits on decode', () => {
    const enemyFrame = decodeMessage(rawSnapshotFrame({ enemyCount: 1, enemyStatusFlags: 0xff }));
    expect(enemyFrame.ok).toBe(true);
    if (enemyFrame.ok && enemyFrame.message.type === 'snapshot') {
      expect(enemyFrame.message.enemies[0]?.burning).toBe(true);
      expect(enemyFrame.message.enemies[0]?.slowed).toBe(true);
    }

    const bossFrame = decodeMessage(rawSnapshotFrame({ withBoss: true, bossStatusFlags: 0xfe }));
    expect(bossFrame.ok).toBe(true);
    if (bossFrame.ok && bossFrame.message.type === 'snapshot') {
      expect(bossFrame.message.boss?.burning).toBe(false);
      expect(bossFrame.message.boss?.slowed).toBe(true);
    }
  });

  /** Builds a chainArc frame whose fields bypass the encoder's validation. */
  function rawChainArcFrame(
    overrides: { readonly seq?: number; readonly pointCount?: number; readonly x?: number } = {},
  ): Uint8Array {
    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(MESSAGE_TAG.chainArc);
    writer.string('p1');
    writer.u32(overrides.seq ?? 1);
    const count = overrides.pointCount ?? 2;
    writer.u8(count);
    for (let index = 0; index < count; index += 1) {
      writer.f32(overrides.x ?? index * 10);
      writer.f32(0);
    }
    return writer.frame();
  }

  it('round-trips chain arcs from two to eight points', () => {
    for (const pointCount of [2, 4, MAX_CHAIN_ARC_POINTS]) {
      const message: ChainArcMessage = {
        type: 'chainArc',
        playerId: 'p1',
        seq: 7,
        points: Array.from({ length: pointCount }, (_, index) => ({ x: index * 10, y: index * 5 })),
      };

      expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
      expect(decodeMessage(rawChainArcFrame({ pointCount })).ok).toBe(true);
    }
  });

  it('rejects chain arcs with too few or too many points', () => {
    const tooFew: ChainArcMessage = { ...chainArc, points: [{ x: 0, y: 0 }] };
    const tooMany: ChainArcMessage = {
      ...chainArc,
      points: Array.from({ length: MAX_CHAIN_ARC_POINTS + 1 }, () => ({ x: 0, y: 0 })),
    };

    expect(() => encodeMessage(tooFew)).toThrow();
    expect(() => encodeMessage(tooMany)).toThrow();
    for (const frame of [
      rawChainArcFrame({ pointCount: 1 }),
      rawChainArcFrame({ pointCount: MAX_CHAIN_ARC_POINTS + 1 }),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });

  it('rejects a chain arc with a non-positive seq or non-finite point', () => {
    expect(() => encodeMessage({ ...chainArc, seq: 0 })).toThrow();
    expect(() => encodeMessage({ ...chainArc, seq: -1 })).toThrow();
    expect(() =>
      encodeMessage({
        ...chainArc,
        points: [
          { x: Number.NaN, y: 0 },
          { x: 1, y: 2 },
        ],
      }),
    ).toThrow();

    for (const frame of [rawChainArcFrame({ seq: 0 }), rawChainArcFrame({ x: Number.NaN })]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });
});

describe('v10 dawn bell wire additions', () => {
  const declared = (encoded: Uint8Array): number =>
    new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0, true);

  it('uses tag 29 for bellPulse and bit 1 for slowed under protocol version 18', () => {
    expect(PROTOCOL_VERSION).toBe(18);
    expect(MESSAGE_TAG.bellPulse).toBe(29);
    expect(ENEMY_STATUS_FLAG.slowed).toBe(1 << 1);
    expect(encodeMessage(bellPulse).at(4)).toBe(PROTOCOL_VERSION);
    expect(encodeMessage(bellPulse).at(5)).toBe(29);
  });

  it('writes the documented bell pulse payload size', () => {
    expect(declared(encodeMessage(bellPulse))).toBe(2 + (2 + 2 + 4 + 4 * 4));
  });

  it('round-trips a bell pulse and a four-card offer', () => {
    expect(offer.cards).toHaveLength(4);
    for (const message of [bellPulse, offer]) {
      expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
    }
  });

  it('rejects invalid bell pulse fields before encoding', () => {
    expect(() => encodeMessage({ ...bellPulse, seq: 0 })).toThrow();
    expect(() => encodeMessage({ ...bellPulse, radius: -1 })).toThrow();
    expect(() => encodeMessage({ ...bellPulse, healAmount: -1 })).toThrow();
    expect(() => encodeMessage({ ...bellPulse, x: Number.NaN })).toThrow();
  });

  it('rejects invalid bell pulse fields on the wire', () => {
    const rawPulse = (radius: number, healAmount: number, seq = 1): Uint8Array => {
      const writer = new RawWriter();
      writer.u8(PROTOCOL_VERSION);
      writer.u8(MESSAGE_TAG.bellPulse);
      writer.string('p1');
      writer.u32(seq);
      writer.f32(640);
      writer.f32(360);
      writer.f32(radius);
      writer.f32(healAmount);
      return writer.frame();
    };

    for (const frame of [
      rawPulse(-1, 45),
      rawPulse(180, -1),
      rawPulse(Number.NaN, 45),
      rawPulse(180, 45, 0),
    ]) {
      const result = decodeMessage(frame);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_payload');
      }
    }
  });

  it('round-trips shield on state, snapshot players, and revive messages', () => {
    const shieldedSnapshot: SnapshotMessage = {
      ...snapshot,
      players: [{ ...snapshot.players[0]!, shield: MAX_HP }],
    };
    for (const message of [state, shieldedSnapshot, revived, reviveBurst]) {
      expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
    }
  });

  it('round-trips the aura bit in the existing player downed byte', () => {
    const auraSnapshot: SnapshotMessage = {
      ...snapshot,
      players: [{ ...snapshot.players[0]!, aura: true }],
    };
    const encoded = encodeMessage(auraSnapshot);
    expect(encoded.byteLength).toBe(encodeMessage(snapshot).byteLength);
    expect(decodeMessage(encoded)).toEqual({ ok: true, message: auraSnapshot });

    // False is the absence of the bit: senders that omit it round-trip unchanged.
    expect(
      decodeMessage(
        encodeMessage({
          ...snapshot,
          players: [{ ...snapshot.players[0]!, aura: false }],
        }),
      ),
    ).toEqual({ ok: true, message: snapshot });
  });

  it('bounds shields to 0..MAX_HP before encoding and on the wire', () => {
    expect(() => encodeMessage({ ...state, shield: MAX_HP + 1 })).toThrow();
    expect(() => encodeMessage({ ...state, shield: -1 })).toThrow();
    expect(() =>
      encodeMessage({ ...snapshot, players: [{ ...snapshot.players[0]!, shield: 201 }] }),
    ).toThrow();
    expect(decodeMessage(rawStateFrame('p1', { x: 0, hp: 100, downed: 0, shield: 201 })).ok).toBe(
      false,
    );
    expect(decodeMessage(rawSnapshotFrame({ shield: 201 })).ok).toBe(false);
  });

  it('round-trips slowed on enemies and the boss in the existing status byte', () => {
    const slowedBoss: SnapshotBoss = {
      id: 1,
      kind: 6,
      x: 640,
      y: 360,
      hp: 1600,
      maxHp: 2400,
      phase: BOSS_PHASE.two,
      state: BOSS_STATE.active,
      shieldUp: false,
      burning: true,
      slowed: true,
      weakPointMs: 4000,
      enrageMs: 120000,
      warningMs: 1000,
      attackKind: BOSS_ATTACK_KIND.slam,
      attackImpactMs: 150,
    };
    const message: SnapshotMessage = {
      ...snapshot,
      enemies: [{ ...snapshot.enemies[0]!, burning: false, slowed: true }],
      boss: slowedBoss,
    };

    // The slowed bit reuses the burning status byte: 20 bytes per enemy and
    // 40 bytes for the boss, with no extra field for the flag.
    expect(declared(encodeMessage(message))).toBe(
      declared(encodeMessage({ ...message, boss: null, enemies: [] })) + (20 + 40),
    );
    expect(decodeMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });
});
