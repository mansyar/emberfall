import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  ART_MANIFEST_URL,
  AssetLoader,
  loadArtManifest,
  readArtMode,
  validateManifest,
  verifyManifestFiles,
  type ArtAsset,
  type ArtManifest,
  type ArtPack,
} from '../../client/src/render/assets';

const ART_DIR = join(process.cwd(), 'client', 'public', 'art');
const MANIFEST_PATH = join(ART_DIR, 'manifest.json');

const PACK: ArtPack = {
  id: 'tiny-town',
  name: 'Kenney Tiny Town',
  author: 'Kenney',
  license: 'CC0-1.0',
  url: 'https://example.test/kenney_tinytown.zip',
  archive: 'kenney_tinytown.zip',
  archiveSha256: 'a'.repeat(64),
};

const ASSET: ArtAsset = {
  id: 'town.grass.0',
  file: 'town/grass_0.png',
  kind: 'tile',
  pack: 'tiny-town',
  source: 'Tiles/tile_0000.png',
  width: 16,
  height: 16,
  sha256: 'b'.repeat(64),
};

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function manifestWith(overrides: Record<string, unknown> = {}): unknown {
  return { version: 1, packs: [PACK], assets: [ASSET], ...overrides };
}

async function readCommittedManifest(): Promise<ArtManifest> {
  const text = await readFile(MANIFEST_PATH, 'utf8');
  const parsed: unknown = JSON.parse(text);
  return validateManifest(parsed);
}

describe('committed art manifest', () => {
  it('parses, resolves every pack, and matches every file checksum', async () => {
    const manifest = await readCommittedManifest();
    const packIds = new Set(manifest.packs.map((pack) => pack.id));

    for (const asset of manifest.assets) {
      expect(packIds.has(asset.pack)).toBe(true);
    }

    const result = await verifyManifestFiles(
      manifest,
      (file) => readFile(join(ART_DIR, file)),
      sha256,
    );

    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.checked).toBe(manifest.assets.length);
  });

  it('keeps asset ids unique and sorted', async () => {
    const manifest = await readCommittedManifest();
    const ids = manifest.assets.map((asset) => asset.id);

    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('validateManifest', () => {
  it('accepts a valid manifest', () => {
    expect(validateManifest(manifestWith()).assets).toHaveLength(1);
  });

  it('rejects duplicate asset ids', () => {
    expect(() => validateManifest(manifestWith({ assets: [ASSET, ASSET] }))).toThrow(
      /duplicate asset id/,
    );
  });

  it('rejects duplicate pack ids', () => {
    expect(() => validateManifest(manifestWith({ packs: [PACK, PACK] }))).toThrow(
      /duplicate pack id/,
    );
  });

  it('rejects an unknown kind', () => {
    expect(() => validateManifest(manifestWith({ assets: [{ ...ASSET, kind: 'decal' }] }))).toThrow(
      /must be one of/,
    );
  });

  it('rejects an asset whose pack is missing', () => {
    expect(() =>
      validateManifest(manifestWith({ assets: [{ ...ASSET, pack: 'missing-pack' }] })),
    ).toThrow(/unknown pack/);
  });

  it('rejects negative dimensions', () => {
    expect(() => validateManifest(manifestWith({ assets: [{ ...ASSET, width: -1 }] }))).toThrow(
      /non-negative integer/,
    );
  });

  it('rejects a malformed sha256', () => {
    expect(() =>
      validateManifest(manifestWith({ assets: [{ ...ASSET, sha256: 'not-a-checksum' }] })),
    ).toThrow(/64 lowercase hex/);
  });

  it('rejects a manifest with no packs', () => {
    expect(() => validateManifest(manifestWith({ packs: [] }))).toThrow(/non-empty array/);
  });
});

describe('readArtMode', () => {
  it('keeps art on for a missing or explicit on flag', () => {
    expect(readArtMode('')).toBe('on');
    expect(readArtMode('?art=on')).toBe('on');
  });

  it('turns art off only for art=off', () => {
    expect(readArtMode('?art=off')).toBe('off');
    expect(readArtMode('?art=off&dev=1')).toBe('off');
  });

  it('keeps art on for unrelated parameters', () => {
    expect(readArtMode('?debug=1')).toBe('on');
    expect(readArtMode('?art=maybe')).toBe('on');
  });
});

describe('AssetLoader', () => {
  const orderedManifest: ArtManifest = {
    version: 1,
    packs: [PACK],
    assets: [
      { ...ASSET, id: 'b.second', file: 'b.png' },
      { ...ASSET, id: 'a.first', file: 'a.png' },
    ],
  };

  it('preloads in sorted id order and records failures', async () => {
    const calls: string[] = [];
    const texture = { name: 'a' };
    const loader = new AssetLoader(orderedManifest, async (file) => {
      calls.push(file);
      if (file === 'b.png') {
        throw new Error('decode failed');
      }
      return texture;
    });

    await loader.preload();

    expect(calls).toEqual(['a.png', 'b.png']);
    expect(loader.get('a.first')).toBe(texture);
    expect(loader.get('b.second')).toBeNull();
    expect(loader.get('unknown.id')).toBeNull();
    expect(loader.missing).toEqual(['b.second']);
  });

  it('treats a null texture as missing', async () => {
    const loader = new AssetLoader(orderedManifest, async () => null);

    await loader.preload();

    expect(loader.get('a.first')).toBeNull();
    expect(loader.missing).toEqual(['a.first', 'b.second']);
  });
});

describe('loadArtManifest', () => {
  it('fetches and validates the committed manifest URL', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => manifestWith(),
    }));

    const manifest = await loadArtManifest(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledWith(ART_MANIFEST_URL);
    expect(manifest.assets).toHaveLength(1);
  });

  it('throws when the manifest request fails', async () => {
    await expect(
      loadArtManifest(async () => ({ ok: false, status: 503, json: async () => ({}) })),
    ).rejects.toThrow(/503/);
  });
});

describe('verifyManifestFiles', () => {
  it('rejects a checksum mismatch', async () => {
    const manifest = validateManifest(manifestWith());
    const result = await verifyManifestFiles(
      manifest,
      async () => new Uint8Array([1, 2, 3]),
      () => 'c'.repeat(64),
    );

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/sha256/);
  });

  it('reports a listed file that cannot be read', async () => {
    const manifest = validateManifest(manifestWith());
    const result = await verifyManifestFiles(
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
