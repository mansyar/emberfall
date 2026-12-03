import { describe, expect, it } from 'vitest';

import { parseDevFrame } from '../../client/src/dev/frames';

describe('parseDevFrame', () => {
  it('parses a successful result with every optional field', () => {
    const raw = JSON.stringify({
      type: 'devResult',
      ok: true,
      requestId: 'dev-1',
      output: 'night 2',
      data: { night: 2 },
    });

    expect(parseDevFrame(raw)).toEqual({
      type: 'devResult',
      ok: true,
      requestId: 'dev-1',
      output: 'night 2',
      data: { night: 2 },
    });
  });

  it('parses a failure result, including one without a request id', () => {
    expect(
      parseDevFrame(
        JSON.stringify({
          type: 'devResult',
          ok: false,
          error: 'invalid_args',
          message: 'unknown verb',
        }),
      ),
    ).toEqual({
      type: 'devResult',
      ok: false,
      error: 'invalid_args',
      message: 'unknown verb',
    });
  });

  it('parses an invulnerability event', () => {
    expect(
      parseDevFrame(
        JSON.stringify({
          type: 'devEvent',
          event: 'invulnerable',
          playerId: 'p1',
          on: true,
        }),
      ),
    ).toEqual({
      type: 'devEvent',
      event: 'invulnerable',
      playerId: 'p1',
      on: true,
    });
  });

  it('returns null for malformed or untrusted frames instead of throwing', () => {
    expect(parseDevFrame('{')).toBeNull();
    expect(parseDevFrame('null')).toBeNull();
    expect(parseDevFrame('[]')).toBeNull();
    expect(parseDevFrame('"devResult"')).toBeNull();
    expect(parseDevFrame(JSON.stringify({ type: 'unknown', ok: true }))).toBeNull();
    expect(parseDevFrame(JSON.stringify({ type: 'devResult' }))).toBeNull();
    expect(parseDevFrame(JSON.stringify({ type: 'devEvent' }))).toBeNull();
    expect(parseDevFrame(42)).toBeNull();
    expect(parseDevFrame(null)).toBeNull();
  });

  it('drops optional fields of the wrong type', () => {
    expect(
      parseDevFrame(JSON.stringify({ type: 'devResult', ok: true, requestId: 7, output: false })),
    ).toEqual({ type: 'devResult', ok: true });
  });
});
