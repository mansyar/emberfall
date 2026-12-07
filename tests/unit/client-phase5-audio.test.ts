/**
 * Phase 5 audio cues: distinct local fire hooks plus remote attenuation through
 * the shared mixer. No sample files are added; recipes are procedural only.
 */
import { describe, expect, it } from 'vitest';

import { CUE_CATALOG, CUE_IDS, getCue, resolveWeaponFireCue } from '../../client/src/audio/cues';
import { AudioMixer, REMOTE_PLAYER_GAIN, type MixerOptions } from '../../client/src/audio/mixer';
import { type AudioStorage } from '../../client/src/audio/settings';
import type {
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  VoiceRenderRequest,
} from '../../client/src/audio/types';

class FakeParam implements AudioParamLike {
  value = 1;

  setTargetAtTime(target: number): void {
    this.value = target;
  }
}

class FakeGain implements GainNodeLike {
  readonly gain = new FakeParam();

  connect(_destination: AudioNodeLike): void {}

  disconnect(): void {}
}

class FakeContext implements AudioContextLike {
  state: 'suspended' | 'running' | 'closed' | 'interrupted' = 'suspended';
  readonly currentTime = 0;
  readonly destination: AudioNodeLike = new FakeGain();

  createGain(): FakeGain {
    return new FakeGain();
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }
}

function memoryStorage(): AudioStorage {
  let value: string | null = null;
  return {
    getItem: () => value,
    setItem(_key: string, next: string): void {
      value = next;
    },
  };
}

describe('Phase 5 weapon fire cues', () => {
  it('registers distinct flame and spark cues with canonical resolution', () => {
    expect(CUE_IDS).toContain('weapon.fire.flamewand');
    expect(CUE_IDS).toContain('weapon.fire.spark');
    expect(resolveWeaponFireCue('flamewand')).toBe('weapon.fire.flamewand');
    expect(resolveWeaponFireCue('spark')).toBe('weapon.fire.spark');
    for (const id of ['weapon.fire.flamewand', 'weapon.fire.spark'] as const) {
      expect(CUE_CATALOG[id].bus).toBe('sfx');
      expect(CUE_CATALOG[id].baseGain).toBeGreaterThan(0);
      expect(getCue(id).id).toBe(id);
    }
    expect(getCue('weapon.fire.flamewand').baseGain).not.toBe(getCue('weapon.fire.spark').baseGain);
  });

  it('attenuates both remote cues while keeping local cues at full gain', () => {
    const rendered: VoiceRenderRequest[] = [];
    let nowMs = 0;
    const options: MixerOptions = {
      storage: memoryStorage(),
      createContext: () => new FakeContext(),
      now: () => nowMs,
      autoRestoreDuck: false,
      renderVoice: (request) => {
        rendered.push(request);
        return { cueId: request.cueId, end: () => {} };
      },
    };
    const mixer = new AudioMixer(options);
    mixer.unlock();

    for (const id of ['weapon.fire.flamewand', 'weapon.fire.spark'] as const) {
      mixer.playCue(id);
      nowMs += 1000;
      mixer.playCue(id, { remote: true });
      nowMs += 1000;
    }

    expect(rendered).toHaveLength(4);
    expect(rendered[0]?.remote).toBe(false);
    expect(rendered[1]?.remote).toBe(true);
    expect(rendered[1]?.gain).toBeCloseTo(
      getCue('weapon.fire.flamewand').baseGain * REMOTE_PLAYER_GAIN,
    );
    expect(rendered[2]?.gain).toBeCloseTo(getCue('weapon.fire.spark').baseGain);
    expect(rendered[3]?.gain).toBeCloseTo(
      getCue('weapon.fire.spark').baseGain * REMOTE_PLAYER_GAIN,
    );
    expect(REMOTE_PLAYER_GAIN).toBeLessThan(1);
  });
});
