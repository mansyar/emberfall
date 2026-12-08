/**
 * Fetch, verify, and copy the pinned CC0 art and audio subsets (FR-1, FR-3, AC-3, AC-12).
 *
 * `bun run fetch-assets` downloads the pinned archives into `.cache/art` and
 * `.cache/audio`, verifies each archive hash, extracts them, copies every
 * manifest-listed file, hashes the result, and fails on any mismatch.
 *
 * `bun run fetch-assets:check` never touches the network: it validates both
 * `client/public/art/manifest.json` and `client/public/audio/manifest.json`,
 * hashes every committed file, and enforces the 2.0 MB audio budget (NFR-2).
 *
 * Offline bootstrap flags:
 * - `--source <dir>` copies from already-extracted packs instead of downloading.
 * - `--write` regenerates the manifests and checksums from the copied files.
 * - `--audio-only` writes/verifies only the audio subset, leaving art untouched.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import type { CueId } from '../client/src/audio/cues';
import {
  AUDIO_MAX_TOTAL_BYTES,
  validateAudioManifest,
  verifyAudioManifestFiles,
  type AudioAsset,
  type AudioAssetKind,
  type AudioPack,
} from '../client/src/audio/manifest';
import {
  validateManifest,
  verifyManifestFiles,
  type ArtAsset,
  type ArtAssetKind,
  type ArtManifest,
  type ArtPack,
} from '../client/src/render/assets';

const ART_DIR = join('client', 'public', 'art');
const MANIFEST_PATH = join(ART_DIR, 'manifest.json');
const LICENSES_DIR = join(ART_DIR, 'licenses');
const CACHE_DIR = join('.cache', 'art');
const ARCHIVE_DIR = join(CACHE_DIR, 'archives');
const EXTRACT_DIR = join(CACHE_DIR, 'extract');

const AUDIO_DIR = join('client', 'public', 'audio');
const AUDIO_MANIFEST_PATH = join(AUDIO_DIR, 'manifest.json');
const AUDIO_LICENSES_DIR = join(AUDIO_DIR, 'licenses');
const AUDIO_CACHE_DIR = join('.cache', 'audio');
const AUDIO_ARCHIVE_DIR = join(AUDIO_CACHE_DIR, 'archives');
const AUDIO_EXTRACT_DIR = join(AUDIO_CACHE_DIR, 'extract');

interface ArchivePack {
  readonly archive: string;
  readonly url: string;
  readonly archiveSha256: string;
}

interface AudioPackSource extends AudioPack, ArchivePack {
  /** Directory name in the local `--source` probe layout. */
  readonly probeDir: string;
  /** License filename at the pack root; `undefined` means write an attribution note. */
  readonly licenseFile?: string;
}

interface AudioSelectionEntry {
  readonly id: CueId;
  readonly file: string;
  readonly kind: AudioAssetKind;
  readonly pack: string;
  readonly source: string;
}

interface PackSource extends ArtPack, ArchivePack {
  /** Directory name in the local `--source` probe layout. */
  readonly probeDir: string;
  /** License filename at the pack root, or `undefined` when none ships. */
  readonly licenseFile?: string;
}

interface SelectionEntry {
  readonly id: string;
  readonly file: string;
  readonly kind: ArtAssetKind;
  readonly pack: string;
  readonly source: string;
}

interface CliOptions {
  readonly check: boolean;
  readonly write: boolean;
  readonly audioOnly: boolean;
  readonly source?: string;
}

interface FileSize {
  readonly file: string;
  readonly bytes: number;
}

const PACKS = [
  {
    id: 'tiny-dungeon',
    name: 'Kenney Tiny Dungeon',
    author: 'Kenney',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/kenney_tinydungeon.zip',
    archive: 'kenney_tinydungeon.zip',
    archiveSha256: 'c109438ab06f65fd80f9b2686a4cf9c7c11dc64444b47333ec71d602f8bb5fc7',
    probeDir: 'dungeon',
    licenseFile: 'License.txt',
  },
  {
    id: 'tiny-town',
    name: 'Kenney Tiny Town',
    author: 'Kenney',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/kenney_tinytown.zip',
    archive: 'kenney_tinytown.zip',
    archiveSha256: '861e7385e0fa4e5fc08e254568ed6b354c6f0802e9f99ad147f2f03141440dec',
    probeDir: 'town',
    licenseFile: 'License.txt',
  },
  {
    id: 'tiny-creatures',
    name: 'Tiny Creatures',
    author: 'Clint Bellanger',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/tiny-creatures.zip',
    archive: 'tiny-creatures.zip',
    archiveSha256: 'b397566a1a0f9189dbeb1119a797e35d5985b587596b02f6631d1eacec40252d',
    probeDir: 'creatures',
    licenseFile: 'tiny-creatures/License.txt',
  },
  {
    id: 'particle-pack',
    name: 'Kenney Particle Pack',
    author: 'Kenney',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/kenney_particlePack.zip',
    archive: 'kenney_particlePack.zip',
    archiveSha256: '163b839ba7f62f8a420da93a62beaa80013588d5d6b1eb30841e1a553635ad70',
    probeDir: 'particles',
    licenseFile: 'License.txt',
  },
  {
    id: 'pixel-ui',
    name: 'Kenney Pixel UI Pack',
    author: 'Kenney',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/PixelUIpack.zip',
    archive: 'PixelUIpack.zip',
    archiveSha256: 'b76f2f60f2be76eb8e66511038fa4d48faec11e638316fa37d06084878cdf0c7',
    probeDir: 'PixelUIpack',
    licenseFile: 'License.txt',
  },
  {
    id: 'kenney-fonts',
    name: 'Kenney Fonts',
    author: 'Kenney',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/ken_fonts.zip',
    archive: 'ken_fonts.zip',
    archiveSha256: 'dbbfbe27de7682ba9ce8f4642b7cc6a88bc3e2c998618c82ef922ae228e66505',
    probeDir: 'ken_fonts',
    licenseFile: 'license.txt',
  },
] as const satisfies readonly PackSource[];

const TOWN_TILES: readonly SelectionEntry[] = [
  {
    id: 'town.grass.0',
    file: 'town/grass_0.png',
    kind: 'tile',
    pack: 'tiny-town',
    source: 'Tiles/tile_0000.png',
  },
  {
    id: 'town.grass.1',
    file: 'town/grass_1.png',
    kind: 'tile',
    pack: 'tiny-town',
    source: 'Tiles/tile_0001.png',
  },
  {
    id: 'town.grass.2',
    file: 'town/grass_2.png',
    kind: 'tile',
    pack: 'tiny-town',
    source: 'Tiles/tile_0002.png',
  },
  {
    id: 'town.dirt.39',
    file: 'town/dirt_39.png',
    kind: 'tile',
    pack: 'tiny-town',
    source: 'Tiles/tile_0039.png',
  },
  {
    id: 'town.dirt.40',
    file: 'town/dirt_40.png',
    kind: 'tile',
    pack: 'tiny-town',
    source: 'Tiles/tile_0040.png',
  },
  {
    id: 'town.path.48',
    file: 'town/path_48.png',
    kind: 'tile',
    pack: 'tiny-town',
    source: 'Tiles/tile_0048.png',
  },
  {
    id: 'town.path.49',
    file: 'town/path_49.png',
    kind: 'tile',
    pack: 'tiny-town',
    source: 'Tiles/tile_0049.png',
  },
  {
    id: 'town.tree.3',
    file: 'town/tree_3.png',
    kind: 'prop',
    pack: 'tiny-town',
    source: 'Tiles/tile_0003.png',
  },
  {
    id: 'town.tree.15',
    file: 'town/tree_15.png',
    kind: 'prop',
    pack: 'tiny-town',
    source: 'Tiles/tile_0015.png',
  },
  {
    id: 'town.fence.h',
    file: 'town/fence_h_44.png',
    kind: 'prop',
    pack: 'tiny-town',
    source: 'Tiles/tile_0044.png',
  },
  {
    id: 'town.fence.v',
    file: 'town/fence_v_45.png',
    kind: 'prop',
    pack: 'tiny-town',
    source: 'Tiles/tile_0045.png',
  },
  {
    id: 'town.rock.76',
    file: 'town/rock_76.png',
    kind: 'prop',
    pack: 'tiny-town',
    source: 'Tiles/tile_0076.png',
  },
  {
    id: 'town.bush.5',
    file: 'town/bush_5.png',
    kind: 'prop',
    pack: 'tiny-town',
    source: 'Tiles/tile_0005.png',
  },
];

const DUNGEON_PROPS: readonly SelectionEntry[] = [
  {
    id: 'dungeon.floor.24',
    file: 'dungeon/floor_24.png',
    kind: 'tile',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0024.png',
  },
  {
    id: 'dungeon.floor.25',
    file: 'dungeon/floor_25.png',
    kind: 'tile',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0025.png',
  },
  {
    id: 'dungeon.wall.2',
    file: 'dungeon/wall_2.png',
    kind: 'tile',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0002.png',
  },
  {
    id: 'dungeon.crate.51',
    file: 'dungeon/crate_51.png',
    kind: 'prop',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0051.png',
  },
  {
    id: 'dungeon.logs.67',
    file: 'dungeon/logs_67.png',
    kind: 'prop',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0067.png',
  },
  {
    id: 'dungeon.rubble.0',
    file: 'dungeon/rubble_0.png',
    kind: 'prop',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0000.png',
  },
];

const ACTORS: readonly SelectionEntry[] = [
  {
    id: 'actor.survivor',
    file: 'actors/survivor.png',
    kind: 'actor',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0112.png',
  },
  {
    id: 'actor.warden',
    file: 'actors/warden.png',
    kind: 'actor',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0097.png',
  },
  {
    id: 'actor.warden-shield',
    file: 'actors/warden_shield.png',
    kind: 'actor',
    pack: 'tiny-dungeon',
    source: 'Tiles/tile_0092.png',
  },
  {
    id: 'actor.gaunt',
    file: 'actors/gaunt.png',
    kind: 'actor',
    pack: 'tiny-creatures',
    source: 'tiny-creatures/Tiles/tile_0167.png',
  },
  {
    id: 'enemy.shade',
    file: 'actors/shade.png',
    kind: 'enemy',
    pack: 'tiny-creatures',
    source: 'tiny-creatures/Tiles/tile_0004.png',
  },
  {
    id: 'enemy.swarmling',
    file: 'actors/swarmling.png',
    kind: 'enemy',
    pack: 'tiny-creatures',
    source: 'tiny-creatures/Tiles/tile_0039.png',
  },
  {
    id: 'enemy.cinder',
    file: 'actors/cinder.png',
    kind: 'enemy',
    pack: 'tiny-creatures',
    source: 'tiny-creatures/Tiles/tile_0045.png',
  },
  {
    id: 'enemy.spitter',
    file: 'actors/spitter.png',
    kind: 'enemy',
    pack: 'tiny-creatures',
    source: 'tiny-creatures/Tiles/tile_0005.png',
  },
  {
    id: 'enemy.brute',
    file: 'actors/brute.png',
    kind: 'enemy',
    pack: 'tiny-creatures',
    source: 'tiny-creatures/Tiles/tile_0126.png',
  },
  {
    id: 'fx.ember',
    file: 'actors/ember.png',
    kind: 'fx',
    pack: 'tiny-creatures',
    source: 'tiny-creatures/Tiles/tile_0055.png',
  },
];

const PARTICLE_NAMES = [
  'flame_01',
  'flame_02',
  'flame_03',
  'flame_04',
  'fire_01',
  'fire_02',
  'spark_01',
  'spark_02',
  'spark_03',
  'spark_04',
  'smoke_01',
  'smoke_02',
  'smoke_03',
  'muzzle_01',
  'muzzle_02',
  'trace_01',
  'trace_02',
  'circle_01',
  'light_01',
  'scorch_01',
  'star_01',
  'dirt_01',
  'dirt_02',
  'twirl_01',
] as const;

const PARTICLE_FX: readonly SelectionEntry[] = PARTICLE_NAMES.map((name) => ({
  id: `fx.${name}`,
  file: `fx/${name}.png`,
  kind: 'fx',
  pack: 'particle-pack',
  source: `PNG/${name}.png`,
}));

const UI: readonly SelectionEntry[] = [
  {
    id: 'ui.panel',
    file: 'ui/panel.png',
    kind: 'ui',
    pack: 'pixel-ui',
    source: '9-Slice/Ancient/white.png',
  },
  {
    id: 'ui.panel.pressed',
    file: 'ui/panel_pressed.png',
    kind: 'ui',
    pack: 'pixel-ui',
    source: '9-Slice/Ancient/white_pressed.png',
  },
  {
    id: 'ui.inset',
    file: 'ui/inset.png',
    kind: 'ui',
    pack: 'pixel-ui',
    source: '9-Slice/Ancient/white_inlay.png',
  },
  {
    id: 'ui.panel.grey',
    file: 'ui/panel_grey.png',
    kind: 'ui',
    pack: 'pixel-ui',
    source: '9-Slice/Ancient/grey.png',
  },
];

const FONT: readonly SelectionEntry[] = [
  {
    id: 'font.kenpixel',
    file: 'fonts/kenpixel.ttf',
    kind: 'font',
    pack: 'kenney-fonts',
    source: 'kenpixel.ttf',
  },
];

const SELECTION: readonly SelectionEntry[] = [
  ...TOWN_TILES,
  ...DUNGEON_PROPS,
  ...ACTORS,
  ...PARTICLE_FX,
  ...UI,
  ...FONT,
];

/** Pinned OpenGameArt CC0-1.0 Kenney packs used for the audio subset. */
const AUDIO_PACKS: readonly AudioPackSource[] = [
  {
    id: 'interface-sounds',
    name: 'Kenney Interface Sounds',
    author: 'Kenney',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/kenney_interfaceSounds.zip',
    archive: 'kenney_interfaceSounds.zip',
    archiveSha256: 'f2193d072726d6758a5f7871b2dcc54dcce0d5c35c6f0a62f92549b327c81232',
    probeDir: 'interface-sounds',
    licenseFile: 'License.txt',
  },
  {
    id: 'rpg-audio',
    name: 'Kenney RPG Sound Effects',
    author: 'Kenney Vleugels',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/RPGsounds_Kenney.zip',
    archive: 'RPGsounds_Kenney.zip',
    archiveSha256: '3ae398ad63e293f9c450bda22d5d81c3af69c74df66fc1400f33c012c0bbc231',
    probeDir: 'rpg-audio',
    licenseFile: 'license.txt',
  },
  {
    id: 'digital-sfx',
    name: 'Kenney Digital Sound Effects',
    author: 'Kenney Vleugels',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/Digital_SFX_Set.zip',
    archive: 'Digital_SFX_Set.zip',
    archiveSha256: '022f0f4b73da55989567fe2b373c8af89d74f5d015257e293cab497ca606d063',
    probeDir: 'digital-sfx',
  },
  {
    id: 'music-jingles',
    name: 'Kenney Short Music Jingles',
    author: 'Kenney Vleugels',
    license: 'CC0-1.0',
    url: 'https://opengameart.org/sites/default/files/jingleSounds_Kenney.zip',
    archive: 'jingleSounds_Kenney.zip',
    archiveSha256: 'be324b6cf26e35c95c2a344569a2470512819d0246cc81328bef3499de3682e5',
    probeDir: 'music-jingles',
    licenseFile: 'license.txt',
  },
] as const satisfies readonly AudioPackSource[];

/** One curated file per gameplay cue; all 26 CueIds are covered (FR-3, AC-3). */
const AUDIO_SELECTION: readonly AudioSelectionEntry[] = [
  {
    id: 'weapon.fire.ember_pistol',
    file: 'digital-sfx/laser1.mp3',
    kind: 'sfx',
    pack: 'digital-sfx',
    source: 'laser1.mp3',
  },
  {
    id: 'combat.hit',
    file: 'rpg-audio/metalClick.ogg',
    kind: 'sfx',
    pack: 'rpg-audio',
    source: 'OGG/metalClick.ogg',
  },
  {
    id: 'combat.enemy_death',
    file: 'rpg-audio/chop.ogg',
    kind: 'sfx',
    pack: 'rpg-audio',
    source: 'OGG/chop.ogg',
  },
  {
    id: 'combat.dash',
    file: 'rpg-audio/cloth1.ogg',
    kind: 'sfx',
    pack: 'rpg-audio',
    source: 'OGG/cloth1.ogg',
  },
  {
    id: 'combat.reload',
    file: 'rpg-audio/metalLatch.ogg',
    kind: 'sfx',
    pack: 'rpg-audio',
    source: 'OGG/metalLatch.ogg',
  },
  {
    id: 'player.hurt',
    file: 'interface-sounds/error_003.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/error_003.ogg',
  },
  {
    id: 'player.downed',
    file: 'interface-sounds/error_008.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/error_008.ogg',
  },
  {
    id: 'player.revive_tick',
    file: 'interface-sounds/tick_001.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/tick_001.ogg',
  },
  {
    id: 'player.revive_complete',
    file: 'interface-sounds/confirmation_003.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/confirmation_003.ogg',
  },
  {
    id: 'ping.help',
    file: 'interface-sounds/question_002.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/question_002.ogg',
  },
  {
    id: 'player.last_ember',
    file: 'interface-sounds/bong_001.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/bong_001.ogg',
  },
  {
    id: 'campfire.stoke_tick',
    file: 'interface-sounds/tick_004.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/tick_004.ogg',
  },
  {
    id: 'campfire.stoke_complete',
    file: 'interface-sounds/confirmation_001.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/confirmation_001.ogg',
  },
  {
    id: 'campfire.hit',
    file: 'rpg-audio/metalPot1.ogg',
    kind: 'sfx',
    pack: 'rpg-audio',
    source: 'OGG/metalPot1.ogg',
  },
  {
    id: 'flare.trigger',
    file: 'digital-sfx/phaseJump1.mp3',
    kind: 'sfx',
    pack: 'digital-sfx',
    source: 'phaseJump1.mp3',
  },
  {
    id: 'progression.night_start',
    file: 'music-jingles/jingles_NES00.ogg',
    kind: 'jingle',
    pack: 'music-jingles',
    source: 'OGG/jingles_NES/jingles_NES00.ogg',
  },
  {
    id: 'progression.dawn_jingle',
    file: 'music-jingles/jingles_PIZZA00.ogg',
    kind: 'jingle',
    pack: 'music-jingles',
    source: 'OGG/jingles_PIZZA/jingles_PIZZA00.ogg',
  },
  {
    id: 'progression.card_pick',
    file: 'interface-sounds/select_005.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/select_005.ogg',
  },
  {
    id: 'progression.victory',
    file: 'music-jingles/jingles_SAX16.ogg',
    kind: 'jingle',
    pack: 'music-jingles',
    source: 'OGG/jingles_SAX/jingles_SAX16.ogg',
  },
  {
    id: 'progression.defeat',
    file: 'music-jingles/jingles_STEEL16.ogg',
    kind: 'jingle',
    pack: 'music-jingles',
    source: 'OGG/jingles_STEEL/jingles_STEEL16.ogg',
  },
  {
    id: 'boss.warden_intro',
    file: 'music-jingles/jingles_STEEL08.ogg',
    kind: 'jingle',
    pack: 'music-jingles',
    source: 'OGG/jingles_STEEL/jingles_STEEL08.ogg',
  },
  {
    id: 'boss.telegraph',
    file: 'rpg-audio/creak2.ogg',
    kind: 'sfx',
    pack: 'rpg-audio',
    source: 'OGG/creak2.ogg',
  },
  {
    id: 'boss.impact',
    file: 'rpg-audio/metalPot2.ogg',
    kind: 'sfx',
    pack: 'rpg-audio',
    source: 'OGG/metalPot2.ogg',
  },
  {
    id: 'boss.weakpoint_break',
    file: 'interface-sounds/glass_003.ogg',
    kind: 'sfx',
    pack: 'interface-sounds',
    source: 'Audio/glass_003.ogg',
  },
  {
    id: 'boss.enrage',
    file: 'digital-sfx/powerUp12.mp3',
    kind: 'sfx',
    pack: 'digital-sfx',
    source: 'powerUp12.mp3',
  },
  {
    id: 'boss.defeat',
    file: 'music-jingles/jingles_HIT16.ogg',
    kind: 'jingle',
    pack: 'music-jingles',
    source: 'OGG/jingles_HIT/jingles_HIT16.ogg',
  },
];

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function readPngSize(bytes: Uint8Array, file: string): { width: number; height: number } {
  const isPng = bytes.length >= 24 && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
  if (!isPng) {
    throw new Error(`art fetch: ${file} is not a PNG`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

function packForManifest(pack: PackSource): ArtPack {
  return {
    id: pack.id,
    name: pack.name,
    author: pack.author,
    license: pack.license,
    url: pack.url,
    archive: pack.archive,
    archiveSha256: pack.archiveSha256,
  };
}

async function downloadArchive(url: string, destination: string, scope = 'art'): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${scope} fetch: ${url} returned ${response.status}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
}

async function ensureArchive(
  pack: ArchivePack,
  archiveDir = ARCHIVE_DIR,
  scope = 'art',
): Promise<string> {
  const path = join(archiveDir, pack.archive);
  if (await fileExists(path)) {
    const cached = sha256Hex(await readFile(path));
    if (cached === pack.archiveSha256) {
      return path;
    }
  }
  await downloadArchive(pack.url, path, scope);
  const actual = sha256Hex(await readFile(path));
  if (actual !== pack.archiveSha256) {
    throw new Error(
      `${scope} fetch: ${pack.archive} sha256 ${actual} does not match pinned ${pack.archiveSha256}`,
    );
  }
  return path;
}

async function extractArchive(
  archivePath: string,
  destination: string,
  scope = 'art',
): Promise<void> {
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });

  // bsdtar on Windows handles zip; Linux images ship `unzip`.
  const command =
    process.platform === 'win32'
      ? ['tar', '-xf', archivePath, '-C', destination]
      : ['unzip', '-q', archivePath, '-d', destination];

  const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'pipe' });
  const exitCode = await child.exited;
  if (exitCode !== 0) {
    const stderr = await new Response(child.stderr).text();
    throw new Error(`${scope} fetch: ${command[0]} failed (${exitCode}): ${stderr.trim()}`);
  }
}

async function copyAssets(
  entries: readonly SelectionEntry[],
  roots: ReadonlyMap<string, string>,
): Promise<void> {
  for (const entry of entries) {
    const root = roots.get(entry.pack);
    if (root === undefined) {
      throw new Error(`art fetch: no extracted source for pack "${entry.pack}"`);
    }
    const destination = join(ART_DIR, entry.file);
    await mkdir(dirname(destination), { recursive: true });
    // The upstream Kenpixel TTF is rejected by Chromium's OTS cmap parser, so
    // the committed font is a fontTools subset rebuild of the same CC0 file.
    // Keep it when present; fetch-assets:check still pins its bytes and license.
    if (entry.kind === 'font' && (await fileExists(destination))) {
      continue;
    }
    await copyFile(join(root, entry.source), destination);
  }
}

async function copyLicenses(roots: ReadonlyMap<string, string>): Promise<void> {
  for (const pack of PACKS) {
    if (pack.licenseFile === undefined) {
      continue;
    }
    const root = roots.get(pack.id);
    if (root === undefined) {
      throw new Error(`art fetch: no extracted source for pack "${pack.id}"`);
    }
    await mkdir(LICENSES_DIR, { recursive: true });
    await copyFile(join(root, pack.licenseFile), join(LICENSES_DIR, `${pack.id}.txt`));
  }
}

async function writeManifest(entries: readonly SelectionEntry[]): Promise<void> {
  const assets: ArtAsset[] = [];
  for (const entry of entries) {
    const bytes = await readFile(join(ART_DIR, entry.file));
    const size = entry.kind === 'font' ? { width: 0, height: 0 } : readPngSize(bytes, entry.file);
    assets.push({
      id: entry.id,
      file: entry.file,
      kind: entry.kind,
      pack: entry.pack,
      source: entry.source,
      width: size.width,
      height: size.height,
      sha256: sha256Hex(bytes),
    });
  }

  assets.sort((a, b) => {
    if (a.id < b.id) {
      return -1;
    }
    return a.id > b.id ? 1 : 0;
  });

  const manifest: ArtManifest = {
    version: 1,
    packs: PACKS.map(packForManifest),
    assets,
  };
  await mkdir(ART_DIR, { recursive: true });
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
}

async function readManifestIfPresent(): Promise<ArtManifest | undefined> {
  try {
    const text = await readFile(MANIFEST_PATH, 'utf8');
    const parsed: unknown = JSON.parse(text);
    return validateManifest(parsed);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

async function checkCommittedManifest(): Promise<void> {
  const manifest = await readManifestIfPresent();
  if (manifest === undefined) {
    throw new Error(`art fetch: ${MANIFEST_PATH} is missing`);
  }

  const sizes: FileSize[] = [];
  const result = await verifyManifestFiles(
    manifest,
    async (file) => {
      const bytes = await readFile(join(ART_DIR, file));
      sizes.push({ file, bytes: bytes.byteLength });
      return bytes;
    },
    sha256Hex,
  );

  for (const error of result.errors) {
    console.error(`art: ${error}`);
  }
  if (!result.ok) {
    throw new Error(`art fetch: ${result.errors.length} asset checksum problem(s)`);
  }

  const totalBytes = sizes.reduce((total, item) => total + item.bytes, 0);
  const largest = [...sizes].sort((a, b) => b.bytes - a.bytes).slice(0, 5);
  console.log(`art: ${result.checked} assets verified (${totalBytes} bytes)`);
  for (const item of largest) {
    console.log(`art: largest ${item.bytes} bytes ${item.file}`);
  }
}

function audioPackForManifest(pack: AudioPackSource): AudioPack {
  return {
    id: pack.id,
    name: pack.name,
    author: pack.author,
    license: pack.license,
    url: pack.url,
    archive: pack.archive,
    archiveSha256: pack.archiveSha256,
  };
}

const DIGITAL_SFX_LICENSE_NOTE = `Digital SFX Set - Kenney Vleugels (www.kenney.nl)
Pinned archive: https://opengameart.org/sites/default/files/Digital_SFX_Set.zip
License: CC0-1.0 (Creative Commons Zero, public domain dedication)
http://creativecommons.org/publicdomain/zero/1.0/

The upstream zip ships a readme.txt stating the sounds are free to use in
personal and commercial projects, but no separate license file. This note
records the CC0-1.0 declaration of the pinned OpenGameArt listing.
`;

async function copyAudioAssets(
  entries: readonly AudioSelectionEntry[],
  roots: ReadonlyMap<string, string>,
): Promise<void> {
  for (const entry of entries) {
    const root = roots.get(entry.pack);
    if (root === undefined) {
      throw new Error(`audio fetch: no extracted source for pack "${entry.pack}"`);
    }
    const destination = join(AUDIO_DIR, entry.file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(root, entry.source), destination);
  }
}

async function copyAudioLicenses(roots: ReadonlyMap<string, string>): Promise<void> {
  await mkdir(AUDIO_LICENSES_DIR, { recursive: true });
  for (const pack of AUDIO_PACKS) {
    const notePath = join(AUDIO_LICENSES_DIR, `${pack.id}.txt`);
    if (pack.licenseFile === undefined) {
      await writeFile(notePath, DIGITAL_SFX_LICENSE_NOTE);
      continue;
    }
    const root = roots.get(pack.id);
    if (root === undefined) {
      throw new Error(`audio fetch: no extracted source for pack "${pack.id}"`);
    }
    await copyFile(join(root, pack.licenseFile), notePath);
  }

  const rows = AUDIO_PACKS.map(
    (pack) => `| ${pack.id} | ${pack.author} | ${pack.url} | ${pack.license} |`,
  );
  await writeFile(
    join(AUDIO_DIR, 'LICENSES.md'),
    `# Audio licenses\n\nAll samples in this directory are CC0-1.0 (Creative Commons Zero).\n\n` +
      `| Pack | Author | Source | License |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n\n` +
      `Per-pack license text is in \`licenses/<pack-id>.txt\`.\n`,
  );
}

async function writeAudioManifest(): Promise<void> {
  const assets: AudioAsset[] = [];
  for (const entry of AUDIO_SELECTION) {
    const bytes = await readFile(join(AUDIO_DIR, entry.file));
    assets.push({
      id: entry.id,
      file: entry.file,
      kind: entry.kind,
      pack: entry.pack,
      source: entry.source,
      bytes: bytes.byteLength,
      sha256: sha256Hex(bytes),
    });
  }
  assets.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const manifest = {
    version: 1 as const,
    packs: AUDIO_PACKS.map(audioPackForManifest),
    assets,
  };
  await mkdir(AUDIO_DIR, { recursive: true });
  await writeFile(AUDIO_MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
}

async function readAudioManifestIfPresent(): Promise<
  ReturnType<typeof validateAudioManifest> | undefined
> {
  try {
    const text = await readFile(AUDIO_MANIFEST_PATH, 'utf8');
    return validateAudioManifest(JSON.parse(text) as unknown);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

async function checkCommittedAudioManifest(): Promise<void> {
  const manifest = await readAudioManifestIfPresent();
  if (manifest === undefined) {
    throw new Error(`audio fetch: ${AUDIO_MANIFEST_PATH} is missing`);
  }

  const result = await verifyAudioManifestFiles(
    manifest,
    async (file) => readFile(join(AUDIO_DIR, file)),
    sha256Hex,
  );
  for (const error of result.errors) {
    console.error(`audio: ${error}`);
  }
  if (!result.ok) {
    throw new Error(`audio fetch: ${result.errors.length} asset checksum problem(s)`);
  }

  for (const pack of AUDIO_PACKS) {
    const note = join(AUDIO_LICENSES_DIR, `${pack.id}.txt`);
    const text = await readFile(note, 'utf8');
    if (text.trim().length === 0) {
      throw new Error(`audio fetch: empty license file ${note}`);
    }
  }
  const licenses = await readFile(join(AUDIO_DIR, 'LICENSES.md'), 'utf8');
  for (const pack of AUDIO_PACKS) {
    if (!licenses.includes(pack.id) || !licenses.includes('CC0-1.0')) {
      throw new Error(`audio fetch: LICENSES.md missing ${pack.id} CC0-1.0 entry`);
    }
  }

  const total = manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0);
  console.log(
    `audio: ${result.checked} assets verified (${total} bytes / ${AUDIO_MAX_TOTAL_BYTES} budget)`,
  );
}

function parseArgs(argv: readonly string[]): CliOptions {
  let check = false;
  let write = false;
  let audioOnly = false;
  let source: string | undefined;
  let index = 0;

  while (index < argv.length) {
    const arg = argv[index];
    index += 1;
    if (arg === undefined) {
      break;
    }
    if (arg === '--check') {
      check = true;
      continue;
    }
    if (arg === '--write') {
      write = true;
      continue;
    }
    if (arg === '--audio-only') {
      audioOnly = true;
      continue;
    }
    if (arg === '--source') {
      const value = argv[index];
      index += 1;
      if (value === undefined) {
        throw new Error('fetch: --source needs a directory');
      }
      source = value;
      continue;
    }
    throw new Error(`fetch: unknown argument "${arg}"`);
  }

  return { check, write, audioOnly, source };
}

async function run(argv: readonly string[]): Promise<void> {
  const options = parseArgs(argv);
  if (options.check) {
    if (!options.audioOnly) {
      await checkCommittedManifest();
    }
    await checkCommittedAudioManifest();
    return;
  }

  const roots = new Map<string, string>();
  const audioRoots = new Map<string, string>();
  if (options.source !== undefined) {
    const sourceDir = resolve(options.source);
    if (!options.audioOnly) {
      for (const pack of PACKS) {
        roots.set(pack.id, join(sourceDir, pack.probeDir));
      }
    }
    for (const pack of AUDIO_PACKS) {
      audioRoots.set(pack.id, join(sourceDir, pack.probeDir));
    }
  } else {
    if (!options.audioOnly) {
      for (const pack of PACKS) {
        const archive = await ensureArchive(pack);
        const destination = join(EXTRACT_DIR, pack.id);
        await extractArchive(archive, destination);
        roots.set(pack.id, destination);
      }
    }
    for (const pack of AUDIO_PACKS) {
      const archive = await ensureArchive(pack, AUDIO_ARCHIVE_DIR, 'audio');
      const destination = join(AUDIO_EXTRACT_DIR, pack.id);
      await extractArchive(archive, destination, 'audio');
      audioRoots.set(pack.id, destination);
    }
  }

  if (!options.audioOnly) {
    const existing = await readManifestIfPresent();
    // `--write` rebuilds from the pinned selection so newly declared assets are
    // copied before the manifest that lists them is regenerated.
    const entries: readonly SelectionEntry[] = options.write
      ? SELECTION
      : (existing?.assets ?? SELECTION);
    await copyAssets(entries, roots);
    await copyLicenses(roots);
    if (options.write) {
      await writeManifest(SELECTION);
    }
    await checkCommittedManifest();
  }

  await copyAudioAssets(AUDIO_SELECTION, audioRoots);
  await copyAudioLicenses(audioRoots);
  if (options.write) {
    await writeAudioManifest();
  }
  await checkCommittedAudioManifest();
}

if (typeof Bun !== 'undefined' && import.meta.main) {
  void run(process.argv.slice(2)).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  });
}
