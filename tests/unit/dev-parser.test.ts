import { describe, expect, it } from 'vitest';

import {
  DEV_COMMAND_MAX,
  DEV_FRAME_MAX_BYTES,
  DEV_LOG_CAP,
  DevLog,
  devVerb,
  parseDevFrame,
  type DevLogEntry,
} from '../../server/src/dev.ts';

function entry(overrides: Partial<DevLogEntry> = {}): DevLogEntry {
  return { at: '2026-12-03T00:00:00.000Z', playerId: 'p1', verb: 'state', ok: true, ...overrides };
}

describe('parseDevFrame: weapon verb', () => {
  it('parses weapon commands and exposes the verb', () => {
    const parsed = parseDevFrame('{"type":"dev","command":"weapon scatter","requestId":"w1"}');

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(devVerb(parsed.request.command)).toBe('weapon');
  });
});

describe('parseDevFrame', () => {
  it('accepts a typed dev request and echoes the requestId', () => {
    const parsed = parseDevFrame('{"type":"dev","command":"state","requestId":"abc"}');

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.request.command).toBe('state');
    expect(parsed.request.requestId).toBe('abc');
  });

  it('accepts a bare command object without a type or requestId', () => {
    const parsed = parseDevFrame('{"command":"players"}');

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.request.command).toBe('players');
    expect(parsed.request.requestId).toBeUndefined();
  });

  it('trims surrounding whitespace from the command', () => {
    const parsed = parseDevFrame('{"type":"dev","command":"  help  "}');

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.request.command).toBe('help');
  });

  it('rejects invalid JSON', () => {
    const parsed = parseDevFrame('{');

    expect(parsed).toEqual({
      ok: false,
      error: 'invalid_json',
      message: 'Dev frames must be valid JSON.',
    });
  });

  it.each(['[]', 'null', '42', '"state"'])('rejects a non-object frame: %s', (raw) => {
    const parsed = parseDevFrame(raw);

    expect(parsed.ok).toBe(false);
    if (parsed.ok) {
      return;
    }
    expect(parsed.error).toBe('invalid_request');
  });

  it('rejects a missing, empty, or non-string command', () => {
    for (const raw of ['{}', '{"command":""}', '{"command":"   "}', '{"command":42}']) {
      const parsed = parseDevFrame(raw);

      expect(parsed.ok, raw).toBe(false);
      if (parsed.ok) {
        continue;
      }
      expect(parsed.error, raw).toBe('invalid_request');
    }
  });

  it('rejects a command longer than the cap but accepts one at the cap', () => {
    const tooLong = parseDevFrame(JSON.stringify({ command: 'a'.repeat(DEV_COMMAND_MAX + 1) }));
    const atCap = parseDevFrame(JSON.stringify({ command: 'a'.repeat(DEV_COMMAND_MAX) }));

    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.error).toBe('command_too_long');
    }
    expect(atCap.ok).toBe(true);
  });

  it('rejects a requestId that is not a string or is too long', () => {
    for (const requestId of [42, 'r'.repeat(65)]) {
      const parsed = parseDevFrame(JSON.stringify({ command: 'state', requestId }));

      expect(parsed.ok, String(requestId)).toBe(false);
      if (parsed.ok) {
        continue;
      }
      expect(parsed.error, String(requestId)).toBe('invalid_request');
    }
  });

  it('rejects a frame over the byte cap rather than the character cap', () => {
    const ascii = parseDevFrame(JSON.stringify({ command: 'a'.repeat(DEV_FRAME_MAX_BYTES) }));
    // 2100 two-byte characters fit the command cap but exceed 4096 UTF-8 bytes.
    const multibyte = parseDevFrame(JSON.stringify({ command: 'é'.repeat(2100) }));

    expect(ascii.ok).toBe(false);
    if (!ascii.ok) {
      expect(ascii.error).toBe('too_large');
    }
    expect(multibyte.ok).toBe(false);
    if (!multibyte.ok) {
      expect(multibyte.error).toBe('too_large');
    }
  });
});

describe('DevLog', () => {
  it('keeps only the newest 50 entries, dropping the oldest', () => {
    const log = new DevLog();
    for (let index = 0; index < DEV_LOG_CAP + 5; index += 1) {
      log.record(entry({ at: String(index) }));
    }

    const entries = log.entries();
    expect(entries).toHaveLength(DEV_LOG_CAP);
    expect(entries[0]?.at).toBe('5');
    expect(entries.at(-1)?.at).toBe(String(DEV_LOG_CAP + 4));
  });

  it('preserves order and returns a copy on every read', () => {
    const log = new DevLog();
    log.record(entry({ at: '1', verb: 'help' }));
    log.record(entry({ at: '2', verb: 'bogus', ok: false, error: 'unknown_command' }));

    const first = [...log.entries()];
    const second = log.entries();

    expect(first.map((item) => item.at)).toEqual(['1', '2']);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    first.pop();
    expect(log.entries()).toHaveLength(2);
  });

  it('copies the recorded entry so later mutation cannot rewrite history', () => {
    const log = new DevLog();
    const recorded = entry({ verb: 'help' });

    log.record(recorded);
    recorded.verb = 'state';

    expect(log.entries()[0]?.verb).toBe('help');
  });
});
