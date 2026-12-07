import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { NEEDLE, PISTOL, REVIVE, SCATTER, STOKE } from '@emberfall/content';
import { describe, expect, it } from 'vitest';

import { PLAYER_RADIUS_PX, PLAYER_VISUAL_RADIUS_PX } from '../../client/src/game/constants';
import { validateManifest } from '../../client/src/render/assets';
import {
  FLARE_BURST_MS,
  flareBurstRadiusPx,
  flareBurstWidthPx,
  reviveBurstRadiusPx,
  StokeArcVisual,
  WISP_GLOW_RADIUS_PX,
} from '../../client/src/render/playfield';
import { loadUiFont, type UiFontSet } from '../../client/src/ui/font';
import {
  DEFAULT_STOKE_PROMPT,
  formatFlareToast,
  formatStokePrompt,
  formatWeaponName,
} from '../../client/src/ui/hud';
import { NEUTRAL_TAG_LABEL, tagLabel, tagModifier } from '../../client/src/ui/tags';

const STYLE_DIR = join(process.cwd(), 'client', 'src', 'styles');
const ART_DIR = join(process.cwd(), 'client', 'public', 'art');
const STYLE_SHEETS = [
  'fonts.css',
  'tokens.css',
  'base.css',
  'lobby.css',
  'hud.css',
  'dawn.css',
  'dev.css',
] as const;

function stylesheet(name: (typeof STYLE_SHEETS)[number]): Promise<string> {
  return readFile(join(STYLE_DIR, name), 'utf8');
}

function indexHtml(): Promise<string> {
  return readFile(join(process.cwd(), 'client', 'index.html'), 'utf8');
}

describe('legibility constants', () => {
  it('keeps the collision radius at 6 and draws the body at 10', () => {
    expect(PLAYER_RADIUS_PX).toBe(6);
    expect(PLAYER_VISUAL_RADIUS_PX).toBe(10);
    expect(PLAYER_VISUAL_RADIUS_PX / PLAYER_RADIUS_PX).toBeCloseTo(1.67, 2);
  });

  it('freezes the pistol values FR-4 and FR-10 depend on', () => {
    expect(PISTOL.damage).toBe(8);
    expect(PISTOL.fireRatePerSecond).toBe(3);
    expect(PISTOL.projectileSpeed).toBe(600);
    expect(PISTOL.projectileRadius).toBe(3);
    expect(PISTOL.reloadMs).toBe(1200);
    expect(PISTOL.magazineSize).toBe(12);
  });
});

describe('revive presentation scale', () => {
  it('keeps the wisp glow at two body radii without drifting from tuning', () => {
    expect(WISP_GLOW_RADIUS_PX).toBe(20);
    expect(WISP_GLOW_RADIUS_PX).toBe(PLAYER_VISUAL_RADIUS_PX * 2);
    expect(WISP_GLOW_RADIUS_PX).toBe(REVIVE.wispLightRadiusPx);
  });

  it('keeps the revive burst inside the 40 px sprite budget', () => {
    expect(reviveBurstRadiusPx(1)).toBe(10);
    expect(reviveBurstRadiusPx(0)).toBe(20);
    expect(reviveBurstRadiusPx(0) * 2).toBe(2 * PLAYER_VISUAL_RADIUS_PX * 2);
  });
});

describe('dawn-flare presentation', () => {
  it('scales the ring with tier and holds it static under reduced motion', () => {
    expect(FLARE_BURST_MS).toBe(450);
    expect(flareBurstWidthPx(0)).toBe(2);
    expect(flareBurstWidthPx(2)).toBe(6);
    expect(flareBurstRadiusPx(0, 0, false)).toBeLessThan(flareBurstRadiusPx(2, 0, false));
    expect(flareBurstRadiusPx(1, 1, true)).toBe(flareBurstRadiusPx(1, 0, true));
    expect(flareBurstRadiusPx(1, 1, true)).toBe(STOKE.rangePx * 1.35);
  });

  it('uses the exact hold-E and charging prompt text', () => {
    expect(DEFAULT_STOKE_PROMPT).toBe('Hold E to stoke the fire');
    expect(formatStokePrompt({ charging: false, charge: 33 })).toBe('Hold E to stoke the fire');
    expect(formatStokePrompt({ charging: true, charge: 33 })).toBe('Stoking — 33%');
  });

  it('uses the exact three dawn toast strings', () => {
    expect(formatFlareToast({ charge: 0, cleared: 0, emberHeal: 0 })).toBe(
      'Dawn flare: no charge — no embers earned.',
    );
    expect(formatFlareToast({ charge: 67, cleared: 2, emberHeal: 10 })).toBe(
      'Dawn flare: cleared 2 — fire +10.',
    );
    expect(formatFlareToast({ charge: 33, cleared: 0, emberHeal: 0 })).toBe(
      'Dawn flare: nothing left to burn.',
    );
  });
});

describe('stoke arc redraws', () => {
  it('draws the guide once and the arc only when the whole percent or visibility changes', () => {
    const visual = new StokeArcVisual();
    expect(visual.guideDraws).toBe(1);
    expect(visual.arcRedraws).toBe(0);

    visual.setProgress(0.3, true);
    expect(visual.guideDraws).toBe(1);
    expect(visual.arcRedraws).toBe(1);

    visual.setProgress(0.301, true);
    expect(visual.arcRedraws).toBe(1);
    visual.setProgress(0.31, true);
    expect(visual.arcRedraws).toBe(2);

    visual.setProgress(0.31, false);
    expect(visual.arcRedraws).toBe(3);
    visual.setProgress(0.31, true);
    expect(visual.guideDraws).toBe(1);
    expect(visual.arcRedraws).toBe(4);

    visual.destroy();
  });
});

describe('pixel UI styles', () => {
  it('declares the Kenpixel face with a swap fallback', async () => {
    const fonts = await stylesheet('fonts.css');
    expect(fonts).toContain('@font-face');
    expect(fonts).toContain("font-family: 'Kenpixel';");
    expect(fonts).toContain("src: url('/art/fonts/kenpixel.ttf') format('truetype');");
    expect(fonts).toContain('font-display: swap;');
  });

  it('puts the pixel face on the UI stack without changing size tokens', async () => {
    const tokens = await stylesheet('tokens.css');
    expect(tokens).toContain("--font-ui: 'Kenpixel', ui-monospace, monospace;");
    expect(tokens).toContain('--text-sm: 12px;');
    expect(tokens).toContain('--text-md: 14px;');
    expect(tokens).toContain('--text-lg: 20px;');
    expect(tokens).toContain('--text-xl: 32px;');
  });

  it('defines the 9-slice geometry, image, and border tokens', async () => {
    const tokens = await stylesheet('tokens.css');
    for (const declaration of [
      '--panel-slice: 12px;',
      '--panel-border-width: 2px;',
      "--panel-image: url('/art/ui/panel.png');",
      "--panel-pressed-image: url('/art/ui/panel_pressed.png');",
      "--panel-grey-image: url('/art/ui/panel_grey.png');",
      "--panel-inset-image: url('/art/ui/inset.png');",
      '--panel-warm-border: var(--color-fire-mid);',
      '--panel-cool-border: var(--color-cool-mid);',
    ]) {
      expect(tokens).toContain(declaration);
    }
  });

  it('draws tinted 9-slice panels with a warm border fallback', async () => {
    const base = await stylesheet('base.css');
    expect(base).toContain('border-image: var(--panel-image) 12 fill / 12px stretch;');
    expect(base).toContain('image-rendering: pixelated;');
    expect(base).toMatch(
      /\.pixel-panel \{[^}]*background-color: var\(--panel-fill\);[^}]*border: var\(--panel-border-width\) solid var\(--panel-warm-border\);/s,
    );
    expect(base).toContain('.pixel-panel--grey');
    expect(base).toContain('.pixel-panel--pressed');
    expect(base).toContain('.pixel-panel--compact');
    expect(base).toContain('.pixel-inset');
  });

  it('keeps focus visible and reduced motion effective', async () => {
    const base = await stylesheet('base.css');
    expect(base).toMatch(
      /:focus-visible \{[^}]*outline: 2px solid var\(--color-fire-mid\);[^}]*outline-offset: 2px;/s,
    );
    expect(base).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.button,[^}]*\.hud-meter-fill \{[^}]*transition: none;/s,
    );
    expect(base).toContain('.button:disabled');
    expect(base).toMatch(/\.button:disabled \{[^}]*opacity: 0\.5;/s);
  });

  it('only references art that is in the committed manifest and on disk', async () => {
    const urls = new Set<string>();
    for (const sheet of STYLE_SHEETS) {
      const text = await stylesheet(sheet);
      for (const match of text.matchAll(/url\('(\/art\/[^']+)'\)/g)) {
        const url = match[1];
        if (url !== undefined) {
          urls.add(url);
        }
      }
    }
    expect(urls.size).toBeGreaterThanOrEqual(5);

    const parsed: unknown = JSON.parse(await readFile(join(ART_DIR, 'manifest.json'), 'utf8'));
    const manifestFiles = new Set(
      validateManifest(parsed).assets.map((asset) => `/art/${asset.file}`),
    );
    for (const url of urls) {
      expect(manifestFiles.has(url), `${url} is missing from the art manifest`).toBe(true);
      await expect(access(join(ART_DIR, url.replace('/art/', '')))).resolves.toBeUndefined();
    }
  });
});

describe('down and revive HUD markup', () => {
  it('provides the downed, prompt, toast, and ended-summary elements', async () => {
    const html = await indexHtml();
    for (const id of [
      'downed-title',
      'downed-text',
      'downed-timer',
      'downed-fill',
      'hud-prompt',
      'hud-prompt-text',
      'hud-prompt-fill',
      'hud-toast',
      'ended-summary',
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toMatch(/id="hud-toast"[^>]*role="status"|role="status"[^>]*id="hud-toast"/);
  });

  it('provides the flare gauge and stoke prompt without reusing the revive prompt', async () => {
    const html = await indexHtml();
    for (const id of [
      'flare-meter',
      'flare-fill',
      'flare-value',
      'stoke-prompt',
      'stoke-prompt-text',
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('<span id="stoke-prompt-text">Hold E to stoke the fire</span>');
    expect(html).not.toContain('id="hud-stoke-prompt"');
  });

  it('offers restart and lobby controls with a summary in both end states', async () => {
    const html = await indexHtml();
    const victoryStart = html.indexOf('id="victory"');
    const endedSection = html.slice(html.indexOf('id="ended"'), victoryStart);
    const victorySection = html.slice(victoryStart);

    const overlays = [
      [endedSection, 'ended-restart', 'ended-lobby', 'ended-summary'],
      [victorySection, 'victory-restart', 'victory-lobby', 'victory-summary'],
    ] as const;
    for (const [section, restartId, lobbyId, summaryId] of overlays) {
      expect(section).toContain(`id="${restartId}"`);
      expect(section).toContain(`id="${lobbyId}"`);
      expect(section).toContain(`id="${summaryId}"`);
    }

    const hudSource = await readFile(join(process.cwd(), 'client', 'src', 'ui', 'hud.ts'), 'utf8');
    expect(hudSource).toContain('formatSummary(summary)');
  });

  it('marks the defeat card as a labelled modal dialog', async () => {
    const html = await indexHtml();
    const endedStart = html.indexOf('id="ended"');
    const openTag = html.slice(
      html.lastIndexOf('<', endedStart),
      html.indexOf('>', endedStart) + 1,
    );

    expect(openTag).toContain('role="dialog"');
    expect(openTag).toContain('aria-modal="true"');
    expect(openTag).toContain('aria-labelledby="ended-title"');
    expect(html).toContain('id="ended-title"');
  });

  it('lets the defeat card receive clicks without waking the downed card', async () => {
    const hud = await stylesheet('hud.css');
    // `.hud` is pointer-events: none so the playfield keeps the mouse. The
    // defeat card has buttons and must opt back in, or the canvas under it
    // intercepts every click on Restart and Back to lobby.
    expect(hud).toMatch(/\.hud-overlay--ended \{[^}]*pointer-events: auto;/s);
    // The down/revive card has no controls; leaving it pane-through keeps aim
    // and mouse behaviour over the playfield unchanged.
    expect(hud).not.toMatch(/\.hud-overlay \{[^}]*pointer-events: auto;/s);
  });

  it('styles the prompt, toast, and overlay timer with no new art URLs', async () => {
    const hud = await stylesheet('hud.css');
    for (const selector of ['.hud-prompt', '.hud-toast', '.hud-overlay-timer']) {
      expect(hud).toContain(selector);
    }
    expect(hud).not.toContain('/art/');
  });

  it('keeps the flare gauge and stoke prompt pane-through', async () => {
    const hud = await stylesheet('hud.css');
    expect(hud).toMatch(/\.hud-stoke \{[^}]*pointer-events: none;/s);
    expect(hud).toMatch(/\.hud-stoke-prompt \{[^}]*pointer-events: none;/s);
    expect(hud).toContain('--meter-fill, 0%');
    expect(hud).not.toContain('!important');
  });

  it('disables the prompt, flare, and toast motion under reduced motion', async () => {
    const hud = await stylesheet('hud.css');
    expect(hud).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.hud-prompt[^}]*\.hud-stoke-prompt[^}]*\.hud-meter-fill--flare[^}]*\.hud-toast[^}]*\.hud-overlay-timer[^}]*\}/s,
    );
  });
});

describe('loadUiFont', () => {
  it('resolves when the environment has no font set', async () => {
    await expect(loadUiFont(undefined)).resolves.toBeUndefined();
  });

  it('loads the pixel face and then waits for the font set', async () => {
    const calls: string[] = [];
    const fonts: UiFontSet = {
      load: async (font) => {
        calls.push(`load:${font}`);
        return [];
      },
      get ready() {
        calls.push('ready');
        return Promise.resolve(undefined);
      },
    };

    await loadUiFont(fonts);

    expect(calls).toEqual(['load:12px Kenpixel', 'ready']);
  });

  it('does not reject when the browser refuses the face', async () => {
    const fonts: UiFontSet = {
      load: () => Promise.reject(new Error('missing face')),
      ready: Promise.resolve(undefined),
    };

    await expect(loadUiFont(fonts)).resolves.toBeUndefined();
  });
});

describe('active weapon readout and neutral dawn tags', () => {
  it('uses canonical title-case weapon names with a safe fallback', () => {
    expect(formatWeaponName(PISTOL.id)).toBe('Ember Pistol');
    expect(formatWeaponName(SCATTER.id)).toBe('Scattergun');
    expect(formatWeaponName(NEEDLE.id)).toBe('Needle Bow');
    expect(formatWeaponName('not_a_weapon')).toBe('Ember Pistol');
    for (const id of [PISTOL.id, SCATTER.id, NEEDLE.id]) {
      expect(formatWeaponName(id)).not.toContain('!');
    }
  });

  it('mounts the weapon label beside the ammo readout', async () => {
    const html = await indexHtml();
    expect(html).toContain('<p class="hud-weapon" id="weapon-label">Ember Pistol</p>');
    expect(await stylesheet('hud.css')).toContain('.hud-weapon');

    const mainSource = await readFile(join(process.cwd(), 'client', 'src', 'main.ts'), 'utf8');
    expect(mainSource).toContain("weaponLabel: requireElement<HTMLElement>('#weapon-label')");
    expect(mainSource).toContain('game.applyLoadout(message.cards, message.weaponId)');
    expect(mainSource).toContain('hud.setWeapon(game.stats.weaponId)');
  });

  it('renders tag 0 as a clean neutral weapon badge', async () => {
    expect(tagLabel(0)).toBe(NEUTRAL_TAG_LABEL);
    expect(NEUTRAL_TAG_LABEL).toBe('Weapon');
    expect(tagModifier(0)).toBe('tag--neutral');
    expect(tagLabel(1)).not.toBe(NEUTRAL_TAG_LABEL);

    const dawnSource = await readFile(
      join(process.cwd(), 'client', 'src', 'ui', 'dawn.ts'),
      'utf8',
    );
    expect(dawnSource).toContain('tag.textContent = tagLabel(entry.tag);');
    expect(dawnSource).not.toContain('tag.textContent = tagName(entry.tag);');
    expect(await stylesheet('dawn.css')).toContain('.dawn-card-tag--neutral');
  });
});
