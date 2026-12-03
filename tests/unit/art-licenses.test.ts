import { access, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { validateManifest, type ArtManifest } from '../../client/src/render/assets';

const ART_DIR = join(process.cwd(), 'client', 'public', 'art');
const LICENSES_PATH = join(ART_DIR, 'LICENSES.md');
const LICENSE_DIR = join(ART_DIR, 'licenses');

async function readManifest(): Promise<ArtManifest> {
  const parsed: unknown = JSON.parse(await readFile(join(ART_DIR, 'manifest.json'), 'utf8'));
  return validateManifest(parsed);
}

describe('art licenses', () => {
  it('has a non-empty license text file for every manifest pack', async () => {
    const manifest = await readManifest();
    const files = new Set((await readdir(LICENSE_DIR)).filter((file) => file.endsWith('.txt')));

    for (const pack of manifest.packs) {
      const file = `${pack.id}.txt`;
      expect(files.has(file), `${pack.id} has no licenses/${file}`).toBe(true);
      const text = await readFile(join(LICENSE_DIR, file), 'utf8');
      expect(text.trim().length, `licenses/${file} is empty`).toBeGreaterThan(0);
    }
  });

  it('names every pack id and the CC0 license in LICENSES.md', async () => {
    const manifest = await readManifest();
    const text = await readFile(LICENSES_PATH, 'utf8');

    for (const pack of manifest.packs) {
      expect(text, `LICENSES.md does not mention ${pack.id}`).toContain(pack.id);
    }
    expect(text).toMatch(/CC0 1\.0|CC0-1\.0/i);
  });

  it('ships every manifest file on disk', async () => {
    const manifest = await readManifest();

    for (const asset of manifest.assets) {
      await expect(access(join(ART_DIR, asset.file)), asset.file).resolves.toBeUndefined();
    }
  });
});
