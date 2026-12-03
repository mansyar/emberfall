/**
 * Pinned CC0 art manifest and runtime loader (FR-1, FR-10).
 *
 * The manifest is the source of truth for what ships under `client/public/art`.
 * Importing this module must stay side-effect free: the client, the unit tests
 * under Node, and the asset fetch script under Bun all import it.
 *
 * Missing art is never fatal. `AssetLoader.get` returns `null` for an unknown or
 * failed texture so the caller keeps its shape fallback.
 */

export const ART_MANIFEST_URL = '/art/manifest.json';

export const ART_ASSET_KINDS = ['tile', 'prop', 'actor', 'enemy', 'fx', 'ui', 'font'] as const;

export type ArtAssetKind = (typeof ART_ASSET_KINDS)[number];

/** `art=off` selects the existing shape renderer; every other value is art-on. */
export type ArtMode = 'on' | 'off';

export interface ArtPack {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly url: string;
  readonly archive: string;
  readonly archiveSha256: string;
}

export interface ArtAsset {
  readonly id: string;
  readonly file: string;
  readonly kind: ArtAssetKind;
  readonly pack: string;
  readonly source: string;
  readonly width: number;
  readonly height: number;
  readonly sha256: string;
}

export interface ArtManifest {
  readonly version: 1;
  readonly packs: readonly ArtPack[];
  readonly assets: readonly ArtAsset[];
}

export interface ManifestVerification {
  readonly ok: boolean;
  readonly checked: number;
  readonly errors: readonly string[];
}

/** Minimal `fetch` surface so tests can pass a stub without a network. */
export type ManifestFetch = (
  url: string,
) => Promise<{ readonly ok: boolean; readonly status: number; json(): Promise<unknown> }>;

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

const KIND_SET: ReadonlySet<string> = new Set(ART_ASSET_KINDS);

function isArtAssetKind(value: string): value is ArtAssetKind {
  return KIND_SET.has(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(context: string, detail: string): never {
  throw new Error(`art manifest: ${context} ${detail}`);
}

function readString(record: Record<string, unknown>, key: string, context: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    invalid(context, `"${key}" must be a non-empty string`);
  }
  return value;
}

function readSha256(record: Record<string, unknown>, key: string, context: string): string {
  const value = readString(record, key, context);
  if (!SHA256_PATTERN.test(value)) {
    invalid(context, `"${key}" must be 64 lowercase hex characters`);
  }
  return value;
}

function readDimension(record: Record<string, unknown>, key: string, context: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    invalid(context, `"${key}" must be a non-negative integer`);
  }
  return value;
}

function parsePack(value: unknown, context: string): ArtPack {
  if (!isRecord(value)) {
    invalid(context, 'must be an object');
  }
  return {
    id: readString(value, 'id', context),
    name: readString(value, 'name', context),
    author: readString(value, 'author', context),
    license: readString(value, 'license', context),
    url: readString(value, 'url', context),
    archive: readString(value, 'archive', context),
    archiveSha256: readSha256(value, 'archiveSha256', context),
  };
}

function parseAsset(
  state: { packIds: ReadonlySet<string> },
  value: unknown,
  context: string,
): ArtAsset {
  if (!isRecord(value)) {
    invalid(context, 'must be an object');
  }
  const kind = readString(value, 'kind', context);
  if (!isArtAssetKind(kind)) {
    invalid(context, `"kind" must be one of ${ART_ASSET_KINDS.join(', ')}`);
  }
  const pack = readString(value, 'pack', context);
  if (!state.packIds.has(pack)) {
    invalid(context, `unknown pack "${pack}"`);
  }
  return {
    id: readString(value, 'id', context),
    file: readString(value, 'file', context),
    kind,
    pack,
    source: readString(value, 'source', context),
    width: readDimension(value, 'width', context),
    height: readDimension(value, 'height', context),
    sha256: readSha256(value, 'sha256', context),
  };
}

/**
 * Validate an untrusted parsed manifest. Throws an `Error` naming the broken
 * field so a corrupt build fails loudly instead of rendering nothing.
 */
export function validateManifest(value: unknown): ArtManifest {
  if (!isRecord(value)) {
    invalid('root', 'must be an object');
  }
  if (value.version !== 1) {
    invalid('root', '"version" must be 1');
  }
  if (!Array.isArray(value.packs) || value.packs.length === 0) {
    invalid('root', '"packs" must be a non-empty array');
  }
  if (!Array.isArray(value.assets)) {
    invalid('root', '"assets" must be an array');
  }

  const packs = value.packs.map((pack, index) => parsePack(pack, `packs[${index}]`));
  const packIds = new Set<string>();
  for (const pack of packs) {
    if (packIds.has(pack.id)) {
      invalid('packs', `duplicate pack id "${pack.id}"`);
    }
    packIds.add(pack.id);
  }

  const assets = value.assets.map((asset, index) =>
    parseAsset({ packIds }, asset, `assets[${index}]`),
  );
  const assetIds = new Set<string>();
  for (const asset of assets) {
    if (assetIds.has(asset.id)) {
      invalid('assets', `duplicate asset id "${asset.id}"`);
    }
    assetIds.add(asset.id);
  }

  return { version: 1, packs, assets };
}

/** Read the art toggle from a location search string; only `art=off` is off. */
export function readArtMode(search: string): ArtMode {
  const params = new URLSearchParams(search);
  return params.get('art') === 'off' ? 'off' : 'on';
}

/** Fetch and validate the committed manifest. */
export async function loadArtManifest(fetchImpl: ManifestFetch = fetch): Promise<ArtManifest> {
  const response = await fetchImpl(ART_MANIFEST_URL);
  if (!response.ok) {
    throw new Error(`art manifest: ${ART_MANIFEST_URL} returned ${response.status}`);
  }
  return validateManifest(await response.json());
}

/**
 * Hash every file listed in the manifest and compare it to the recorded value.
 * `readFile` receives the manifest-relative path; callers bind the art root.
 */
export async function verifyManifestFiles(
  manifest: ArtManifest,
  readFile: (file: string) => Promise<Uint8Array>,
  hash: (bytes: Uint8Array) => string,
): Promise<ManifestVerification> {
  const errors: string[] = [];
  let checked = 0;

  for (const asset of manifest.assets) {
    let bytes: Uint8Array;
    try {
      bytes = await readFile(asset.file);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errors.push(`${asset.file}: ${detail}`);
      continue;
    }
    checked += 1;
    const actual = hash(bytes);
    if (actual !== asset.sha256) {
      errors.push(`${asset.file}: sha256 ${actual} does not match manifest ${asset.sha256}`);
    }
  }

  return { ok: errors.length === 0, checked, errors };
}

/**
 * Deterministic preload of every manifest texture. Failures are recorded by id
 * and skipped; they never abort the rest of the load.
 */
export class AssetLoader {
  readonly missing: string[] = [];

  private readonly manifest: ArtManifest;
  private readonly loadTexture: (file: string) => Promise<unknown>;
  private readonly textures = new Map<string, unknown>();

  constructor(manifest: ArtManifest, loadTexture: (file: string) => Promise<unknown>) {
    this.manifest = manifest;
    this.loadTexture = loadTexture;
  }

  async preload(): Promise<void> {
    const ordered = [...this.manifest.assets].sort((a, b) => {
      if (a.id < b.id) {
        return -1;
      }
      return a.id > b.id ? 1 : 0;
    });

    const results = await Promise.allSettled(
      ordered.map(async (asset) => ({
        id: asset.id,
        texture: await this.loadTexture(asset.file),
      })),
    );

    results.forEach((result, index) => {
      const asset = ordered[index];
      if (asset === undefined) {
        return;
      }
      if (
        result.status === 'fulfilled' &&
        result.value.texture !== null &&
        result.value.texture !== undefined
      ) {
        this.textures.set(asset.id, result.value.texture);
        return;
      }
      this.missing.push(asset.id);
    });
  }

  /** Texture for `id`, or `null` when it failed to load or is not listed. */
  get(id: string): unknown | null {
    return this.textures.get(id) ?? null;
  }
}

/**
 * Adapter over Pixi `Assets.load`. Imported lazily so this module stays safe to
 * import in Node (tests and the fetch script) without window or WebGL.
 */
export function createPixiTextureLoader(baseUrl = '/art/'): (file: string) => Promise<unknown> {
  return async (file: string) => {
    const { Assets, Texture } = await import('pixi.js');
    const texture = await Assets.load(`${baseUrl}${file}`);
    if (!file.startsWith('fx/') || typeof document === 'undefined') {
      return texture;
    }
    return keyBlackTexture(texture, Texture);
  };
}

/**
 * The Particle Pack ships its effects on an opaque black background. Keying the
 * black out at load time keeps every burst soft-edged; tinting alone cannot make
 * a normal-blend sprite transparent.
 */
function keyBlackTexture(
  texture: { width: number; height: number; source?: { resource?: unknown } },
  TextureClass: { from(source: HTMLCanvasElement): unknown },
): unknown {
  const source = texture.source?.resource;
  if (
    !(source instanceof HTMLImageElement) &&
    !(source instanceof HTMLCanvasElement) &&
    !(source instanceof ImageBitmap)
  ) {
    return texture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = texture.width;
  canvas.height = texture.height;
  const context = canvas.getContext('2d');
  if (context === null) {
    return texture;
  }
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  for (let index = 0; index < data.length; index += 4) {
    const luminance = Math.max(data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0);
    data[index + 3] = Math.round(((data[index + 3] ?? 0) * luminance) / 255);
  }
  context.putImageData(image, 0, 0);
  return TextureClass.from(canvas);
}
