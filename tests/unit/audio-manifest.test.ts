import { createHash } from 'node:crypto';
import { access, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { CUE_IDS } from '../../client/src/audio/cues';
import {
  AUDIO_MANIFEST_URL,
  AUDIO_MAX_TOTAL_BYTES,
  loadAudioManifest,
  totalAudioBytes,
  validateAudioManifest,
  verifyAudioManifestFiles,
  type AudioAsset,
  type AudioManifest,
  type AudioPack,
} from '../../client/src/audio/manifest';

const AUDIO_DIR = join(process.cwd(), 'client', 'public', 'audio');
const MANIFEST_PATH = join(AUDIO_DIR, 'manifest.json');
const LICENSES_PATH = join(AUDIO_DIR, 'LICENSES.md');
const LICENSE_DIR = join(AUDIO_DIR, 'licenses');

const PACK: AudioPack = {
  id: 'interface-sounds',
  name: 'Kenney Interface Sounds',
  author: 'Kenney',
  license: 'CC0-1.0',
  url: 'https://example.test/kenney_interfaceSounds.zip',
  archive: 'kenney_interfaceSounds.zip',
  archiveSha256: 'a'.repeat(64),
};

const ASSET: AudioAsset = {
  id: 'combat.hit',
  file: 'interface-sounds/click_003.ogg',
  kind: 'sfx',
  pack: 'interface-sounds',
  source: 'Audio/click_003.ogg',
  bytes: 1024,
  sha256: 'b'.repeat(64),
};

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function manifestWith(overrides: Record<string, unknown> = {}): unknown {
  return { version: 1, packs: [PACK], assets: [ASSET], ...overrides };
}

async function readCommittedManifest(): Promise<AudioManifest> {
  const parsed: unknown = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
  return validateAudioManifest(parsed);
}

describe('committed audio manifest', () => {
  it('maps only known cues with unique sorted ids and verifies every committed file', async () => {
    const manifest = await readCommittedManifest();
    const ids = manifest.assets.map((asset) => asset.id);

    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
    // A cue may be procedural-only; the reverse (an unknown sample) is not allowed.
    for (const id of ids) {
      expect(CUE_IDS, `manifest cue ${id}`).toContain(id);
    }

    const result = await verifyAudioManifestFiles(
      manifest,
      (file) => readFile(join(AUDIO_DIR, file)),
      sha256,
    );
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.checked).toBe(manifest.assets.length);
  });

  it('leaves the new weapon fire hooks to procedural synthesis', async () => {
    const manifest = await readCommittedManifest();
    const ids = manifest.assets.map((asset) => asset.id);
    expect(ids).not.toContain('weapon.fire.scatter');
    expect(ids).not.toContain('weapon.fire.needle');
  });

  it('stays within the 2.0 MB audio byte budget', async () => {
    const manifest = await readCommittedManifest();
    expect(totalAudioBytes(manifest)).toBeLessThanOrEqual(AUDIO_MAX_TOTAL_BYTES);
    expect(totalAudioBytes(manifest)).toBeGreaterThan(0);
  });

  it('ships every listed file on disk', async () => {
    const manifest = await readCommittedManifest();
    for (const asset of manifest.assets) {
      await expect(access(join(AUDIO_DIR, asset.file)), asset.file).resolves.toBeUndefined();
    }
  });
});

describe('audio licenses', () => {
  it('has a non-empty CC0 license text file for every manifest pack', async () => {
    const manifest = await readCommittedManifest();
    const entries = await readdir(LICENSE_DIR);
    const files = new Set(entries.filter((name) => name.endsWith('.txt')));

    for (const pack of manifest.packs) {
      const file = `${pack.id}.txt`;
      expect(files.has(file), `${pack.id} has no licenses/${file}`).toBe(true);
      const text = await readFile(join(LICENSE_DIR, file), 'utf8');
      expect(text.trim().length, `licenses/${file} is empty`).toBeGreaterThan(0);
      expect(pack.license).toBe('CC0-1.0');
    }
  });

  it('names every pack id and the CC0 license in LICENSES.md', async () => {
    const manifest = await readCommittedManifest();
    const text = await readFile(LICENSES_PATH, 'utf8');
    for (const pack of manifest.packs) {
      expect(text, `LICENSES.md does not mention ${pack.id}`).toContain(pack.id);
    }
    expect(text).toMatch(/CC0 1\.0|CC0-1\.0/i);
  });
});

describe('validateAudioManifest', () => {
  it('accepts a valid manifest', () => {
    expect(validateAudioManifest(manifestWith()).assets).toHaveLength(1);
  });

  it('rejects duplicate cue ids and duplicate files', () => {
    expect(() => validateAudioManifest(manifestWith({ assets: [ASSET, ASSET] }))).toThrow(
      /unique cue ids/,
    );
    expect(() =>
      validateAudioManifest(manifestWith({ assets: [ASSET, { ...ASSET, id: 'combat.dash' }] })),
    ).toThrow(/unique files/);
  });

  it('rejects unknown cue ids, unknown kinds, and unknown packs', () => {
    expect(() =>
      validateAudioManifest(manifestWith({ assets: [{ ...ASSET, id: 'not.a.cue' }] })),
    ).toThrow(/not a known cue id/);
    expect(() =>
      validateAudioManifest(manifestWith({ assets: [{ ...ASSET, kind: 'ambience' }] })),
    ).toThrow(/kind must be/);
    expect(() =>
      validateAudioManifest(manifestWith({ assets: [{ ...ASSET, pack: 'missing' }] })),
    ).toThrow(/unknown pack/);
  });

  it('rejects malformed hashes, byte counts, and non-CC0 licenses', () => {
    expect(() =>
      validateAudioManifest(manifestWith({ assets: [{ ...ASSET, sha256: 'short' }] })),
    ).toThrow(/SHA-256/);
    expect(() =>
      validateAudioManifest(manifestWith({ assets: [{ ...ASSET, bytes: -1 }] })),
    ).toThrow(/positive integer/);
    expect(() =>
      validateAudioManifest(manifestWith({ packs: [{ ...PACK, license: 'CC-BY-4.0' }] })),
    ).toThrow(/CC0-1.0/);
  });

  it('rejects a manifest whose declared bytes exceed the budget', () => {
    expect(() =>
      validateAudioManifest(
        manifestWith({ assets: [{ ...ASSET, bytes: AUDIO_MAX_TOTAL_BYTES + 1 }] }),
      ),
    ).toThrow(/exceeds/);
  });
});

describe('loadAudioManifest', () => {
  it('fetches and validates the committed manifest URL', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => manifestWith(),
    }));

    const manifest = await loadAudioManifest(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledWith(AUDIO_MANIFEST_URL);
    expect(manifest.assets).toHaveLength(1);
  });

  it('throws when the manifest request fails', async () => {
    await expect(
      loadAudioManifest(async () => ({ ok: false, status: 503, json: async () => ({}) })),
    ).rejects.toThrow(/503/);
  });
});

describe('verifyAudioManifestFiles', () => {
  it('rejects a checksum mismatch', async () => {
    const manifest = validateAudioManifest(manifestWith());
    const result = await verifyAudioManifestFiles(
      manifest,
      async () => new Uint8Array(1024),
      () => 'c'.repeat(64),
    );
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/SHA-256 mismatch/);
  });

  it('rejects a byte count mismatch even when the hash matches', async () => {
    const manifest = validateAudioManifest(manifestWith());
    const result = await verifyAudioManifestFiles(
      manifest,
      async () => new Uint8Array(16),
      () => ASSET.sha256,
    );
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/byte count 16 !== 1024/);
  });

  it('reports a listed file that cannot be read', async () => {
    const manifest = validateAudioManifest(manifestWith());
    const result = await verifyAudioManifestFiles(
      manifest,
      async () => {
        throw new Error('ENOENT: missing file');
      },
      sha256,
    );
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/ENOENT/);
  });
});
