/**
 * Tolerant parsing for the dev channel's JSON text frames.
 *
 * The server sends these only when `DEV_TOOLS=1`; a normal binary client never
 * sees them. Nothing here trusts the frame: malformed, unknown, and partially
 * shaped payloads all return `null` so a bad text frame cannot throw out of the
 * socket handler.
 */

/** Longest command line the client will send, in characters (server parity). */
export { DEV_COMMAND_MAX } from '@emberfall/shared';

/** One command outcome echoed by the server. */
export interface DevResultFrame {
  readonly type: 'devResult';
  readonly ok: boolean;
  readonly requestId?: string;
  readonly output?: string;
  readonly data?: unknown;
  readonly error?: string;
  readonly message?: string;
}

/** One broadcast dev event, such as an invulnerability toggle. */
export interface DevEventFrame {
  readonly type: 'devEvent';
  readonly event: string;
  readonly [key: string]: unknown;
}

export type DevFrame = DevResultFrame | DevEventFrame;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Parses one text frame. Returns `null` for invalid JSON, non-objects, and any
 * `type` this client does not know. Optional fields of the wrong type are
 * dropped rather than rejecting the whole frame.
 */
export function parseDevFrame(raw: unknown): DevFrame | null {
  if (typeof raw !== 'string') {
    return null;
  }

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }

  const frame = asRecord(value);
  if (frame === null) {
    return null;
  }

  if (frame.type === 'devResult') {
    if (typeof frame.ok !== 'boolean') {
      return null;
    }
    const requestId = optionalString(frame.requestId);
    const output = optionalString(frame.output);
    const error = optionalString(frame.error);
    const message = optionalString(frame.message);
    return {
      type: 'devResult',
      ok: frame.ok,
      ...(requestId === undefined ? {} : { requestId }),
      ...(output === undefined ? {} : { output }),
      ...(error === undefined ? {} : { error }),
      ...(message === undefined ? {} : { message }),
      ...('data' in frame ? { data: frame.data } : {}),
    };
  }

  if (frame.type === 'devEvent') {
    if (typeof frame.event !== 'string') {
      return null;
    }
    return { ...frame, type: 'devEvent', event: frame.event };
  }

  return null;
}
