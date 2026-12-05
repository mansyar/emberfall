import { isCueId, type CueId } from './cues';

export const AUDIO_MANIFEST_URL = '/audio/manifest.json';
export const AUDIO_MAX_TOTAL_BYTES = 2_000_000;
export const AUDIO_ASSET_KINDS = ['sfx', 'jingle'] as const;

export type AudioAssetKind = (typeof AUDIO_ASSET_KINDS)[number];

export interface AudioPack {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly license: 'CC0-1.0';
  readonly url: string;
  readonly archive: string;
  readonly archiveSha256: string;
}

export interface AudioAsset {
  readonly id: CueId;
  readonly file: string;
  readonly kind: AudioAssetKind;
  readonly pack: string;
  readonly source: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface AudioManifest {
  readonly version: 1;
  readonly packs: readonly AudioPack[];
  readonly assets: readonly AudioAsset[];
}

export interface ManifestVerification {
  readonly ok: boolean;
  readonly checked: number;
  readonly errors: readonly string[];
}

export interface ManifestResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export type ManifestFetch = (input: string) => Promise<ManifestResponse>;

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(field: string, detail: string): never {
  throw new Error(`audio manifest: ${field} ${detail}`);
}

function readString(source: Record<string, unknown>, key: string, field: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.length === 0) {
    invalid(field, `requires a non-empty string "${key}"`);
  }
  return value;
}

function readSha256(source: Record<string, unknown>, key: string, field: string): string {
  const value = readString(source, key, field);
  if (!SHA256_PATTERN.test(value)) {
    invalid(field, `requires a lowercase SHA-256 "${key}"`);
  }
  return value;
}

function readBytes(source: Record<string, unknown>, key: string, field: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    invalid(field, `requires a positive integer "${key}"`);
  }
  return value;
}

function parsePack(value: unknown, index: number): AudioPack {
  const field = `packs[${index}]`;
  if (!isRecord(value)) invalid(field, 'must be an object');
  const license = value['license'];
  if (license !== 'CC0-1.0') {
    invalid(field, 'license must be "CC0-1.0"');
  }
  return {
    id: readString(value, 'id', field),
    name: readString(value, 'name', field),
    author: readString(value, 'author', field),
    license,
    url: readString(value, 'url', field),
    archive: readString(value, 'archive', field),
    archiveSha256: readSha256(value, 'archiveSha256', field),
  };
}

function parseAsset(value: unknown, index: number, packIds: ReadonlySet<string>): AudioAsset {
  const field = `assets[${index}]`;
  if (!isRecord(value)) invalid(field, 'must be an object');
  const id = readString(value, 'id', field);
  if (!isCueId(id)) invalid(field, `"${id}" is not a known cue id`);
  const kind = value['kind'];
  if (kind !== 'sfx' && kind !== 'jingle') {
    invalid(field, 'kind must be "sfx" or "jingle"');
  }
  const pack = readString(value, 'pack', field);
  if (!packIds.has(pack)) invalid(field, `unknown pack "${pack}"`);
  return {
    id,
    file: readString(value, 'file', field),
    kind,
    pack,
    source: readString(value, 'source', field),
    bytes: readBytes(value, 'bytes', field),
    sha256: readSha256(value, 'sha256', field),
  };
}

export function validateAudioManifest(value: unknown): AudioManifest {
  if (!isRecord(value)) invalid('root', 'must be an object');
  if (value['version'] !== 1) invalid('version', 'must be 1');
  if (!Array.isArray(value['packs'])) invalid('packs', 'must be an array');
  if (!Array.isArray(value['assets'])) invalid('assets', 'must be an array');

  const packs = value['packs'].map((pack, index) => parsePack(pack, index));
  const packIds = new Set(packs.map((pack) => pack.id));
  if (packIds.size !== packs.length) invalid('packs', 'must have unique ids');

  const assets = value['assets'].map((asset, index) => parseAsset(asset, index, packIds));
  const cueIds = new Set(assets.map((asset) => asset.id));
  if (cueIds.size !== assets.length) invalid('assets', 'must have unique cue ids');
  const files = new Set(assets.map((asset) => asset.file));
  if (files.size !== assets.length) invalid('assets', 'must have unique files');

  const total = totalAudioBytes({ version: 1, packs, assets });
  if (total > AUDIO_MAX_TOTAL_BYTES) {
    invalid('assets', `total bytes ${total} exceeds ${AUDIO_MAX_TOTAL_BYTES}`);
  }
  return { version: 1, packs, assets };
}

export function totalAudioBytes(manifest: AudioManifest): number {
  return manifest.assets.reduce((total, asset) => total + asset.bytes, 0);
}

export function audioFileUrl(file: string, baseUrl = '/audio/'): string {
  return `${baseUrl}${file.replace(/^\/+/, '')}`;
}

export async function loadAudioManifest(fetchImpl: ManifestFetch = fetch): Promise<AudioManifest> {
  const response = await fetchImpl(AUDIO_MANIFEST_URL);
  if (!response.ok) {
    throw new Error(`audio manifest: request failed (${response.status})`);
  }
  return validateAudioManifest(await response.json());
}

export async function verifyAudioManifestFiles(
  manifest: AudioManifest,
  readBytes: (file: string) => Promise<Uint8Array>,
  sha256: (bytes: Uint8Array) => Promise<string> | string,
): Promise<ManifestVerification> {
  const errors: string[] = [];
  let checked = 0;
  let total = 0;

  for (const asset of manifest.assets) {
    let bytes: Uint8Array;
    try {
      bytes = await readBytes(asset.file);
    } catch (error) {
      errors.push(`${asset.file}: unreadable (${String(error)})`);
      continue;
    }
    checked += 1;
    total += bytes.byteLength;
    if (bytes.byteLength !== asset.bytes) {
      errors.push(`${asset.file}: byte count ${bytes.byteLength} !== ${asset.bytes}`);
    }
    const actual = await sha256(bytes);
    if (actual !== asset.sha256) {
      errors.push(`${asset.file}: SHA-256 mismatch`);
    }
  }

  if (total > AUDIO_MAX_TOTAL_BYTES) {
    errors.push(`total bytes ${total} exceeds ${AUDIO_MAX_TOTAL_BYTES}`);
  }
  return { ok: errors.length === 0, checked, errors };
}
