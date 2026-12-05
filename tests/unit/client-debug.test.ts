import type { AudioTelemetryState } from '../../client/src/audio';
import {
  FALLBACK_AUDIO_STATE,
  installDebugHook,
  isDebugEnabled,
  removeDebugHook,
} from '../../client/src/debug';
import type { DevResultFrame } from '../../client/src/dev/frames';
import type { Game } from '../../client/src/game/game';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Test double: the bridge only reads these members when its methods are called. */
function stubGame(): Game {
  return {
    debugPlayers: () => [],
    debugEnemies: () => [],
    getDebugState: () => ({}),
    debugAttackEnemy: () => true,
    debugDown: () => undefined,
    debugInvulnerableOn: () => undefined,
  } as unknown as Game;
}

afterEach(() => {
  if (typeof window !== 'undefined') {
    removeDebugHook();
  }
  vi.unstubAllGlobals();
});

describe('isDebugEnabled', () => {
  it('enables the hook only for the explicit flag', () => {
    expect(isDebugEnabled('?debug=1')).toBe(true);
  });

  it('leaves the hook off for a missing, off, or unrelated flag', () => {
    expect(isDebugEnabled('')).toBe(false);
    expect(isDebugEnabled('?debug=0')).toBe(false);
    expect(isDebugEnabled('?debug')).toBe(false);
    expect(isDebugEnabled('?other=1')).toBe(false);
  });
});

describe('installDebugHook audio telemetry', () => {
  it('exposes a safe default when no audio provider is supplied', () => {
    vi.stubGlobal('window', {});
    installDebugHook(stubGame());
    expect(window.__emberfallDebug?.getAudioState()).toEqual(FALLBACK_AUDIO_STATE);
    expect(window.__emberfallDebug?.getAudioState().musicState).toBe('lobby');
    expect('dev' in (window.__emberfallDebug ?? {})).toBe(false);
  });

  it('uses the supplied read-only provider unchanged', () => {
    vi.stubGlobal('window', {});
    const state: AudioTelemetryState = {
      ...FALLBACK_AUDIO_STATE,
      unlocked: true,
      muted: true,
      musicState: 'night10',
      mix: { ...FALLBACK_AUDIO_STATE.mix, fireHpRatio: 0.25, enemyCount: 12 },
      recentCues: [{ cueId: 'campfire.hit', atMs: 42, remote: false }],
    };
    installDebugHook(stubGame(), undefined, undefined, () => state);
    expect(window.__emberfallDebug?.getAudioState()).toBe(state);
  });

  it('keeps the dev verb only when a runner is supplied', () => {
    vi.stubGlobal('window', {});
    const runner: (command: string) => Promise<DevResultFrame> = async () => ({
      type: 'devResult',
      ok: true,
    });
    installDebugHook(stubGame(), runner);
    expect(typeof window.__emberfallDebug?.dev).toBe('function');
  });

  it('removes the hook cleanly', () => {
    vi.stubGlobal('window', {});
    installDebugHook(stubGame());
    expect(window.__emberfallDebug).toBeDefined();
    removeDebugHook();
    expect(window.__emberfallDebug).toBeUndefined();
  });
});
