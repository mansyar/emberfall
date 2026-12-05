import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { bossVisualPlan } from '../../client/src/game/boss';
import { validateManifest, type ArtManifest } from '../../client/src/render/assets';

const ART_DIR = join(process.cwd(), 'client', 'public', 'art');

async function readManifest(): Promise<ArtManifest> {
  const parsed: unknown = JSON.parse(await readFile(join(ART_DIR, 'manifest.json'), 'utf8'));
  return validateManifest(parsed);
}

describe('Warden boss art', () => {
  it('pins a 16x16 CC0 Tiny Dungeon body and separate shield', async () => {
    const manifest = await readManifest();
    const warden = manifest.assets.find((asset) => asset.id === 'actor.warden');
    const shield = manifest.assets.find((asset) => asset.id === 'actor.warden-shield');

    expect(warden).toMatchObject({
      file: 'actors/warden.png',
      kind: 'actor',
      pack: 'tiny-dungeon',
      source: 'Tiles/tile_0097.png',
      width: 16,
      height: 16,
    });
    expect(shield).toMatchObject({
      file: 'actors/warden_shield.png',
      kind: 'actor',
      pack: 'tiny-dungeon',
      source: 'Tiles/tile_0092.png',
      width: 16,
      height: 16,
    });
  });

  it('accepts the committed manifest and keeps ids sorted', async () => {
    const parsed: unknown = JSON.parse(await readFile(join(ART_DIR, 'manifest.json'), 'utf8'));
    const manifest = validateManifest(parsed);
    const ids = manifest.assets.map((asset) => asset.id);

    expect(manifest.assets.some((asset) => asset.sha256.length !== 64)).toBe(false);
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('uses the shape fallback when art is disabled, even for available textures', () => {
    expect(bossVisualPlan('off', true, true)).toEqual({ body: false, shield: false });
    expect(bossVisualPlan('on', true, true)).toEqual({ body: true, shield: true });
    expect(bossVisualPlan('on', false, false)).toEqual({ body: false, shield: false });
  });

  it('credits the Warden knight and shield tiles in LICENSES.md', async () => {
    const text = await readFile(join(ART_DIR, 'LICENSES.md'), 'utf8');

    expect(text).toContain('Warden');
    expect(text).toContain('tile_0097.png');
    expect(text).toContain('tile_0092.png');
    expect(text).toContain('Tiny Dungeon');
  });
});
