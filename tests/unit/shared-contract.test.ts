import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  DEV_COMMAND_MAX,
  MAX_DISPLAY_NAME_LENGTH,
  PLAYER_RADIUS_PX,
  ROOM_CODE_LENGTH,
  clamp,
  lerp,
} from '@emberfall/shared';

import {
  MAX_DISPLAY_NAME_LENGTH as CLIENT_MAX_DISPLAY_NAME_LENGTH,
  PLAYER_RADIUS_PX as CLIENT_PLAYER_RADIUS_PX,
  ROOM_CODE_LENGTH as CLIENT_ROOM_CODE_LENGTH,
} from '../../client/src/game/constants.ts';
import { DEV_COMMAND_MAX as FRAMES_DEV_COMMAND_MAX } from '../../client/src/dev/frames.ts';
import { DEV_COMMAND_MAX as SERVER_DEV_COMMAND_MAX } from '../../server/src/dev.ts';
import {
  MAX_DISPLAY_NAME_LENGTH as SERVER_MAX_DISPLAY_NAME_LENGTH,
  ROOM_CODE_LENGTH as SERVER_ROOM_CODE_LENGTH,
} from '../../server/src/rooms.ts';
import {
  PLAYER_RADIUS_PX as SERVER_PLAYER_RADIUS_PX,
  clamp as SERVER_CLAMP,
} from '../../server/src/sim/world-helpers.ts';

describe('shared contract constants', () => {
  it('declares ROOM_CODE_LENGTH once for the client and the server', () => {
    expect(ROOM_CODE_LENGTH).toBe(4);
    expect(CLIENT_ROOM_CODE_LENGTH).toBe(ROOM_CODE_LENGTH);
    expect(SERVER_ROOM_CODE_LENGTH).toBe(ROOM_CODE_LENGTH);
  });

  it('declares MAX_DISPLAY_NAME_LENGTH once for the client and the server', () => {
    expect(MAX_DISPLAY_NAME_LENGTH).toBe(16);
    expect(CLIENT_MAX_DISPLAY_NAME_LENGTH).toBe(MAX_DISPLAY_NAME_LENGTH);
    expect(SERVER_MAX_DISPLAY_NAME_LENGTH).toBe(MAX_DISPLAY_NAME_LENGTH);
  });

  it('declares PLAYER_RADIUS_PX once for the client and the server', () => {
    expect(PLAYER_RADIUS_PX).toBe(6);
    expect(CLIENT_PLAYER_RADIUS_PX).toBe(PLAYER_RADIUS_PX);
    expect(SERVER_PLAYER_RADIUS_PX).toBe(PLAYER_RADIUS_PX);
  });

  it('declares DEV_COMMAND_MAX once for the client frames and the server', () => {
    expect(DEV_COMMAND_MAX).toBe(512);
    expect(FRAMES_DEV_COMMAND_MAX).toBe(DEV_COMMAND_MAX);
    expect(SERVER_DEV_COMMAND_MAX).toBe(DEV_COMMAND_MAX);
  });

  it('re-exports the shared clamp instead of declaring another copy', () => {
    expect(SERVER_CLAMP).toBe(clamp);
  });

  it('has no numeric literal declaration outside the shared constants module', () => {
    const sites: readonly [string, readonly string[]][] = [
      [
        '../../client/src/game/constants.ts',
        ['PLAYER_RADIUS_PX', 'ROOM_CODE_LENGTH', 'MAX_DISPLAY_NAME_LENGTH'],
      ],
      ['../../client/src/dev/frames.ts', ['DEV_COMMAND_MAX']],
      ['../../server/src/rooms.ts', ['ROOM_CODE_LENGTH', 'MAX_DISPLAY_NAME_LENGTH']],
      ['../../server/src/sim/world-helpers.ts', ['PLAYER_RADIUS_PX']],
      ['../../server/src/dev.ts', ['DEV_COMMAND_MAX']],
    ];

    for (const [file, names] of sites) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      for (const name of names) {
        const literal = new RegExp(`(?:const|let|var)\\s+${name}\\s*(?::[^=]+)?=\\s*\\d`);
        expect(source, `${file} must re-export ${name}`).not.toMatch(literal);
      }
    }
  });
});

describe('shared clamp', () => {
  it('returns values inside the range unchanged', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(0, 0, 10)).toBe(0);
    expect(clamp(10, 0, 10)).toBe(10);
  });

  it('returns the lower bound below the minimum', () => {
    expect(clamp(-3, 0, 10)).toBe(0);
  });

  it('returns the upper bound above the maximum', () => {
    expect(clamp(42, 0, 10)).toBe(10);
  });

  it('returns min for an inverted range, as documented', () => {
    expect(clamp(5, 10, 0)).toBe(10);
    expect(clamp(50, 10, 0)).toBe(10);
  });

  it('preserves NaN, as the former Math.min/Math.max copies did', () => {
    expect(clamp(Number.NaN, 0, 10)).toBeNaN();
  });
});

describe('shared lerp', () => {
  it('interpolates inside the range', () => {
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(lerp(10, 20, 0)).toBe(10);
    expect(lerp(10, 20, 1)).toBe(20);
  });

  it('extrapolates below the minimum alpha', () => {
    expect(lerp(10, 20, -1)).toBe(0);
  });

  it('extrapolates above the maximum alpha', () => {
    expect(lerp(10, 20, 2)).toBe(30);
  });

  it('interpolates an inverted range by the same formula', () => {
    expect(lerp(20, 10, 0.25)).toBe(17.5);
  });
});
