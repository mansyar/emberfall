import { describe, expect, it } from 'vitest';

import { PRESETS, SHADE, WARDEN } from '@emberfall/content';
import {
  DEFAULT_DIFFICULTY_PRESET,
  DIFFICULTY_PRESETS,
  PROTOCOL_VERSION,
  decodeMessage,
  encodeMessage,
  isDifficultyPreset,
  type ProtocolMessage,
  type ServerMessage,
} from '@emberfall/shared';

import { channelDurationMs } from '../../client/src/game/revive';
import { formatPresetName, formatSummary } from '../../client/src/ui/hud';
import { createHandlers } from '../../server/src/handlers';
import { createSessionContext, type SessionContext, type Socket } from '../../server/src/session';
import { spawnBoss } from '../../server/src/sim/boss';
import { spawnEnemyAt } from '../../server/src/sim/enemies';
import { spendPulse } from '../../server/src/sim/nights';
import { reviveSpeedMultiplier } from '../../server/src/sim/revive';
import { createWorld, endNight, ensurePlayer, startCombat } from '../../server/src/sim/world';
import { createRng } from '@emberfall/shared';
import { RawWriter, rawSnapshotFrame } from './protocol-fixtures.ts';

const OPEN = 1;

function fakeSocket(): Socket {
  const binary: Uint8Array[] = [];
  void binary;
  return {
    data: { playerId: null, roomCode: null },
    readyState: OPEN,
    send(data) {
      if (data instanceof Uint8Array) {
        binary.push(data);
      }
      return 1;
    },
    close() {},
  };
}

function harness(): {
  readonly ctx: SessionContext;
  readonly handlers: ReturnType<typeof createHandlers>;
  readonly sent: ServerMessage[];
  readonly socket: Socket;
  readonly binary: Uint8Array[];
} {
  const binary: Uint8Array[] = [];
  const sent: ServerMessage[] = [];
  const socket: Socket = {
    data: { playerId: null, roomCode: null },
    readyState: OPEN,
    send(data) {
      if (data instanceof Uint8Array) {
        binary.push(data);
      }
      return 1;
    },
    close() {},
  };
  const ctx = createSessionContext();
  Object.assign(ctx, {
    send(_socket: Socket, message: ServerMessage): void {
      sent.push(message);
    },
  });
  return { ctx, handlers: createHandlers(ctx), sent, socket, binary };
}

function decodedBinary(binary: readonly Uint8Array[]): ProtocolMessage[] {
  const messages: ProtocolMessage[] = [];
  for (const frame of binary) {
    const decoded = decodeMessage(frame);
    if (decoded.ok) {
      messages.push(decoded.message);
    }
  }
  return messages;
}

describe('difficulty preset definitions (FR-1, FR-2)', () => {
  it('defaults to Blaze and validates the enum boundary', () => {
    expect(DEFAULT_DIFFICULTY_PRESET).toBe('blaze');
    expect(DIFFICULTY_PRESETS).toEqual(['ember', 'blaze', 'inferno']);
    expect(isDifficultyPreset('ember')).toBe(true);
    expect(isDifficultyPreset('blaze')).toBe(true);
    expect(isDifficultyPreset('inferno')).toBe(true);
    expect(isDifficultyPreset('hard')).toBe(false);
    expect(isDifficultyPreset('')).toBe(false);
    expect(isDifficultyPreset(2)).toBe(false);
    expect(isDifficultyPreset(undefined)).toBe(false);
  });

  it('carries the exact GDD 14.3 table', () => {
    expect(PRESETS).toEqual({
      ember: {
        fireHp: 150,
        lightShrinkPerNightPx: 3,
        reviveRateMultiplier: 1.2,
        scalingMultiplier: 0.85,
      },
      blaze: {
        fireHp: 100,
        lightShrinkPerNightPx: 5,
        reviveRateMultiplier: 1,
        scalingMultiplier: 1,
      },
      inferno: {
        fireHp: 75,
        lightShrinkPerNightPx: 8,
        reviveRateMultiplier: 1,
        scalingMultiplier: 1.2,
      },
    });
  });

  it('bumps the protocol version for presets', () => {
    expect(PROTOCOL_VERSION).toBe(14);
  });
});

describe('preset codec (AC-13)', () => {
  it('round-trips a create preset on join and locked presets on welcome and snapshot', () => {
    const join = decodeMessage(
      encodeMessage({ type: 'join', roomCode: '', displayName: 'Ada', preset: 'ember' }),
    );
    expect(join).toEqual({
      ok: true,
      message: { type: 'join', roomCode: '', displayName: 'Ada', preset: 'ember' },
    });

    const welcome = decodeMessage(
      encodeMessage({
        type: 'welcome',
        playerId: 'p1',
        roomCode: 'ABCD',
        roster: [],
        preset: 'inferno',
      }),
    );
    expect(welcome.ok && welcome.message.type === 'welcome' ? welcome.message.preset : null).toBe(
      'inferno',
    );

    const snapshotFrame = rawSnapshotFrame({ preset: 'ember' });
    const snapshot = decodeMessage(snapshotFrame);
    expect(
      snapshot.ok && snapshot.message.type === 'snapshot' ? snapshot.message.preset : null,
    ).toBe('ember');
  });

  it('rejects an unknown preset before encoding and on the wire', () => {
    expect(() =>
      encodeMessage({
        type: 'join',
        roomCode: '',
        displayName: 'Ada',
        preset: 'hard' as never,
      }),
    ).toThrow(/preset/);

    const writer = new RawWriter();
    writer.u8(PROTOCOL_VERSION);
    writer.u8(1); // join
    writer.string('');
    writer.string('Ada');
    writer.string('');
    writer.u8(9);
    const result = decodeMessage(writer.frame());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_payload');
    }

    expect(decodeMessage(rawSnapshotFrame({ presetByte: 9 })).ok).toBe(false);
  });

  it('decodes a missing join preset as absent so the server defaults it', () => {
    const result = decodeMessage(encodeMessage({ type: 'join', roomCode: '', displayName: 'Ada' }));
    expect(result).toEqual({
      ok: true,
      message: { type: 'join', roomCode: '', displayName: 'Ada' },
    });
  });
});

describe('preset worlds (AC-1, AC-2)', () => {
  it('creates each preset with its fire HP and per-night shrink', () => {
    const cases = [
      ['ember', 150, 3, 157],
      ['blaze', 100, 5, 155],
      ['inferno', 75, 8, 152],
    ] as const;
    for (const [preset, fireHp, shrink, afterNight1] of cases) {
      const world = createWorld(createRng(1), { preset });
      expect(world.preset).toBe(preset);
      expect(world.fireHp).toBe(fireHp);
      expect(world.fireMaxHp).toBe(fireHp);
      expect(world.light.shrinkPerNightPx).toBe(shrink);
      endNight(world);
      expect(world.lightRadius).toBe(afterNight1);
      // The dawn heal is not preset-scaled (cap is the preset fire max).
      expect(world.fireHp).toBe(Math.min(fireHp, fireHp + 15));
    }
  });

  it('reproduces pre-track Blaze tuning exactly when no preset is given', () => {
    const world = createWorld(createRng(1));
    expect(world.preset).toBe('blaze');
    expect(world.fireHp).toBe(100);
    expect(world.light.shrinkPerNightPx).toBe(5);
    const enemy = spawnEnemyAt(world, SHADE.kind, { x: 100, y: 100 }, [
      { id: 'p1', x: 640, y: 380 },
    ]);
    // Night 1, one player: no scaling at all before the track.
    expect(enemy?.hp).toBe(SHADE.hp);
    expect(reviveSpeedMultiplier(world, 'nobody')).toBe(1);
    ensurePlayer(world, 'p1');
    expect(reviveSpeedMultiplier(world, 'p1')).toBe(1);
    expect(channelDurationMs(2, 0, false)).toBe(1500);
  });

  it('scales non-boss enemy HP and leaves boss HP untouched', () => {
    const roster = [
      { id: 'p1', x: 640, y: 380 },
      { id: 'p2', x: 650, y: 380 },
    ];
    const expected = (preset: 'ember' | 'blaze' | 'inferno') => {
      const world = createWorld(createRng(1), { preset });
      world.night = 3;
      const enemy = spawnEnemyAt(world, SHADE.kind, { x: 100, y: 100 }, roster);
      const boss = spawnBoss(world, WARDEN, 0);
      return { enemyHp: enemy?.hp, bossHp: boss?.maxHp };
    };
    // Pre-track formula: 24 * (1 + 0.185*2) * (1 + 0.5*1) = 49.68
    expect(expected('blaze')).toEqual({ enemyHp: 24 * 1.37 * 1.5, bossHp: expect.any(Number) });
    expect(expected('ember').enemyHp).toBeCloseTo(24 * 1.37 * 1.5 * 0.85, 10);
    expect(expected('inferno').enemyHp).toBeCloseTo(24 * 1.37 * 1.5 * 1.2, 10);
    expect(expected('ember').bossHp).toBe(expected('blaze').bossHp);
    expect(expected('inferno').bossHp).toBe(expected('blaze').bossHp);
  });

  it('scales spawn-count pulses per preset, Blaze unchanged', () => {
    const queueLengths = (preset: 'ember' | 'blaze' | 'inferno') => {
      const world = createWorld(() => 0, {
        preset,
        nights: [
          {
            night: 1,
            durationMs: 60000,
            pulsePoints: 100,
          },
        ] as never,
      });
      spendPulse(world, [{ id: 'p1', x: 640, y: 380 }]);
      return world.spawnQueue.length;
    };
    const ember = queueLengths('ember');
    const blaze = queueLengths('blaze');
    const inferno = queueLengths('inferno');
    expect(ember).toBeLessThan(blaze);
    expect(inferno).toBeGreaterThan(blaze);
  });

  it('restarts into the same preset fire and shrink', () => {
    const world = createWorld(createRng(1), { preset: 'ember' });
    ensurePlayer(world, 'p1');
    startCombat(world, [{ id: 'p1', x: 640, y: 380 }]);
    expect(world.fireHp).toBe(150);
    expect(world.lightRadius).toBe(160);
  });
});

describe('preset revive speed (AC-5)', () => {
  it('makes only Ember revive 20% faster', () => {
    for (const [preset, rate] of [
      ['ember', 1.2],
      ['blaze', 1],
      ['inferno', 1],
    ] as const) {
      const world = createWorld(createRng(1), { preset });
      ensurePlayer(world, 'reviver');
      expect(reviveSpeedMultiplier(world, 'reviver')).toBeCloseTo(rate, 10);
      expect(channelDurationMs(2, 0, false, rate)).toBeCloseTo(1500 / rate, 10);
    }
  });
});

describe('preset room wiring (AC-3, AC-4)', () => {
  it('locks a created preset on the room, welcome, snapshot, and world', () => {
    const h = harness();
    h.handlers.handleFrame(
      h.socket,
      encodeMessage({ type: 'join', roomCode: '', displayName: 'Ada', preset: 'ember' }),
    );
    const roomCode = h.socket.data.roomCode;
    expect(roomCode).not.toBeNull();
    const room = h.ctx.registry.getRoom(roomCode ?? '');
    expect(room?.preset).toBe('ember');
    expect(h.ctx.worlds.get(roomCode ?? '')?.fireHp).toBe(150);
    expect(h.sent).toContainEqual(expect.objectContaining({ type: 'welcome', preset: 'ember' }));
    const snapshot = decodedBinary(h.binary).find((message) => message.type === 'snapshot');
    expect(snapshot?.type === 'snapshot' ? snapshot.preset : null).toBe('ember');
  });

  it('defaults a create with no preset to Blaze', () => {
    const h = harness();
    h.handlers.handleFrame(
      h.socket,
      encodeMessage({ type: 'join', roomCode: '', displayName: 'Ada' }),
    );
    expect(h.sent).toContainEqual(expect.objectContaining({ type: 'welcome', preset: 'blaze' }));
  });

  it('rejects an invalid create preset and creates no room', () => {
    const h = harness();
    h.handlers.handleClientMessage(h.socket, {
      type: 'join',
      roomCode: '',
      displayName: 'Ada',
      preset: 'hard' as never,
    });
    expect(h.sent).toEqual([expect.objectContaining({ type: 'error', code: 'invalid_preset' })]);
    expect(h.ctx.registry.roomCount).toBe(0);
    expect(h.socket.data.roomCode).toBeNull();
  });

  it('ignores a preset sent when joining by code', () => {
    const h = harness();
    h.handlers.handleFrame(
      h.socket,
      encodeMessage({ type: 'join', roomCode: '', displayName: 'Ada', preset: 'ember' }),
    );
    const roomCode = h.socket.data.roomCode ?? '';
    h.sent.length = 0;

    const guest = fakeSocket();
    h.handlers.handleFrame(
      guest,
      encodeMessage({
        type: 'join',
        roomCode,
        displayName: 'Bo',
        preset: 'inferno',
      }),
    );
    expect(h.sent).toContainEqual(expect.objectContaining({ type: 'welcome', preset: 'ember' }));
    expect(h.ctx.registry.getRoom(roomCode)?.preset).toBe('ember');
  });

  it('keeps the preset through Run It Back restart', () => {
    const h = harness();
    h.handlers.handleFrame(
      h.socket,
      encodeMessage({ type: 'join', roomCode: '', displayName: 'Ada', preset: 'inferno' }),
    );
    const roomCode = h.socket.data.roomCode ?? '';
    const world = h.ctx.worlds.get(roomCode);
    expect(world?.fireHp).toBe(75);
    if (world === undefined) {
      throw new Error('world missing');
    }
    world.ended = true;
    h.binary.length = 0;
    h.handlers.handleClientMessage(h.socket, { type: 'restart' });
    expect(world.fireHp).toBe(75);
    expect(world.preset).toBe('inferno');
    const snapshot = decodedBinary(h.binary).find((message) => message.type === 'snapshot');
    expect(snapshot?.type === 'snapshot' ? snapshot.preset : null).toBe('inferno');
  });
});

describe('preset display helpers (FR-4)', () => {
  it('names presets and includes the locked preset in summaries', () => {
    expect(formatPresetName('ember')).toBe('Ember');
    expect(formatPresetName('blaze')).toBe('Blaze');
    expect(formatPresetName('inferno')).toBe('Inferno');
    expect(formatSummary({ night: 3, kills: 12, revives: 2, preset: 'ember' })).toBe(
      'Nights 3 · Kills 12 · Revives 2 · Ember',
    );
    expect(formatSummary({ night: 3, kills: 12, revives: 2 })).toBe(
      'Nights 3 · Kills 12 · Revives 2',
    );
  });
});
