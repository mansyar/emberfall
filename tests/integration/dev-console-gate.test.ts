import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NIGHT_PHASE } from '@emberfall/shared';
import { asError, asWelcome, startServer } from './helpers.ts';
import {
  startDevConsoleHarness,
  stopDevConsoleHarness,
  connect,
  snapshotMatching,
  playerIn,
  reportState,
} from './dev-console-fixtures.ts';

beforeEach(async () => {
  await startDevConsoleHarness();
});

afterEach(async () => {
  await stopDevConsoleHarness();
});

describe('dev console production gate (AC-1)', () => {
  it('rejects a text frame when DEV_TOOLS is unset', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.sendText('{"type":"dev","command":"state"}');

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');

      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');
    } finally {
      await production.close();
    }
  });

  it('rejects a valid dev command without DEV_TOOLS and keeps the binary room working', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.send({ type: 'join', roomCode: '', displayName: 'Ada' });
      const welcome = asWelcome(await client.waitForType('welcome'));

      // A well-formed dev frame, not a malformed one: the gate, not the parser,
      // must be what rejects it.
      client.sendText(JSON.stringify({ type: 'dev', command: 'night 4', requestId: 'gate-off' }));

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');
      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');

      // The rejected frame left no dev effect behind, and ordinary binary
      // reporting still reaches the room at night one.
      reportState(client, welcome.playerId, 480, 300, 100, false);
      const snapshot = await snapshotMatching(client, (candidate) => {
        const player = playerIn(candidate, welcome.playerId);
        return candidate.night === 1 && player !== undefined && Math.abs(player.x - 480) < 0.5;
      });
      expect(snapshot.night).toBe(1);
      expect(snapshot.phase).toBe(NIGHT_PHASE.night);
      expect(playerIn(snapshot, welcome.playerId)?.downed).toBe(false);
    } finally {
      await production.close();
    }
  });

  it('rejects a weapon command when DEV_TOOLS is unset', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.send({ type: 'join', roomCode: '', displayName: 'Ada' });
      await client.waitForType('welcome');

      client.sendText(JSON.stringify({ type: 'dev', command: 'weapon scatter', requestId: 'off' }));

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');
      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');
    } finally {
      await production.close();
    }
  });

  it('refuses POST /__dev/sweep when DEV_TOOLS is unset', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const response = await fetch(`${production.origin}/__dev/sweep`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nowMs: Date.now() + 10 * 60 * 1000, roomCode: 'ABCD' }),
      });
      expect(response.status).toBe(405);
    } finally {
      await production.close();
    }
  });
});
