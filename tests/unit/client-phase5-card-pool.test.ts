/**
 * Card-pool presentation: Dawn Bell pulse geometry, frost markers, Shared
 * Warmth aura, crit accents, HUD readouts, four-card Dawn offer and cues.
 */
import { CARDS } from '@emberfall/content';
import type { OfferMessage } from '@emberfall/shared';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { BELL_PULSE_CUE, CRIT_CUE } from '../../client/src/audio/events';
import { CUE_CATALOG, CUE_IDS } from '../../client/src/audio/cues';
import { completeDevCommand } from '../../client/src/dev/autocomplete';
import {
  CRIT_HIT_STOP_MS,
  bellPulseAlpha,
  bellPulseRadius,
  bellPulseSpokes,
  critSparkPolygon,
} from '../../client/src/render/combat';
import { SLOW_MARK_COLOR, SLOW_TINT, slowMarkerPolygon } from '../../client/src/render/actors';
import { AURA_MARKER_RADIUS_PX, auraDashSegments } from '../../client/src/render/markers';
import { vfxBurst } from '../../client/src/render/vfx';
import { DAWN_MAX_CARDS, dawnKeyLabel, pickByDigit } from '../../client/src/ui/dawn';
import { formatHpLabel, formatWeaponStatus, shieldWidth } from '../../client/src/ui/hud';

function source(path: string): string {
  return readFileSync(new URL(`../../client/${path}`, import.meta.url), 'utf8');
}

function offer(cards: readonly string[]): OfferMessage['cards'] {
  return cards.map((cardId) => ({ cardId, tag: 0, stacks: 1 }));
}

describe('Dawn Bell pulse and crit rings', () => {
  it('expands a pixel-snapped ring and fades it without any texture', () => {
    expect(bellPulseRadius(0, 180)).toBe(4);
    expect(bellPulseRadius(0.5, 180)).toBe(92);
    expect(bellPulseRadius(1, 180)).toBe(180);
    expect(bellPulseRadius(2, 180)).toBe(180);
    expect(bellPulseRadius(Number.NaN, 180)).toBe(4);
    expect(bellPulseAlpha(0)).toBe(1);
    expect(bellPulseAlpha(1)).toBeCloseTo(0.2);
    expect(bellPulseSpokes()).toHaveLength(8);
    expect(bellPulseSpokes(4)).toEqual([0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]);

    const visual = source('src/render/combat.ts');
    expect(visual).toContain('class BellPulseVisual');
    expect(visual).toContain('.circle(');
    expect(visual).toContain('bellPulseSpokes(');
  });

  it('gives crits a four-point shape, a spark burst and a 40 ms hit-stop', () => {
    expect(critSparkPolygon(12, 5)).toHaveLength(16);
    expect(critSparkPolygon(12, 5).slice(0, 2)).toEqual([0, -12]);
    expect(CRIT_HIT_STOP_MS).toBe(40);
    expect(vfxBurst('crit', 0, false).groups.length).toBeGreaterThan(0);
    expect(vfxBurst('bell', 0, false).groups.length).toBeGreaterThan(0);

    const controller = source('src/game/combat-controller.ts');
    expect(controller).toContain('showCritAccent(');
    expect(controller).toContain('CRIT_HIT_STOP_MS');
    expect(controller).toContain('if (!cooldownWeapon)');
  });
});

describe('Frost and Shared Warmth markers', () => {
  it('marks slowed actors with a shape and a cool tint', () => {
    expect(slowMarkerPolygon(12)).toHaveLength(8);
    expect(SLOW_TINT).not.toBe(0);
    expect(SLOW_MARK_COLOR).not.toBe(0);
    for (const path of ['src/render/combat.ts', 'src/render/boss.ts']) {
      expect(source(path)).toContain('setSlowed(');
    }
  });

  it('draws a subtle 80 px dashed ring for the aura', () => {
    expect(AURA_MARKER_RADIUS_PX).toBe(80);
    const dashes = auraDashSegments();
    expect(dashes).toHaveLength(12);
    for (const [start, end] of dashes) {
      expect(Math.abs(start.x % 2)).toBe(0);
      expect(Math.abs(start.y % 2)).toBe(0);
      expect(Math.abs(end.x % 2)).toBe(0);
      expect(Math.abs(end.y % 2)).toBe(0);
      expect(Math.hypot(start.x, start.y)).toBeGreaterThan(0);
      expect(Math.hypot(end.x, end.y)).toBeGreaterThan(0);
    }
  });
});

describe('Overshield and wave HUD', () => {
  it('prints the shield as a second number and a capped segment', () => {
    expect(formatHpLabel(40, 0)).toBe('HP 40');
    expect(formatHpLabel(40, 15)).toBe('HP 40 +15');
    expect(shieldWidth(20, 100)).toBe('20%');
    expect(shieldWidth(200, 100)).toBe('100%');
    expect(shieldWidth(-5, 100)).toBe('0%');
  });

  it('replaces ammo with a cooldown readout for the Dawn Bell', () => {
    const ready = formatWeaponStatus({
      rounds: 0,
      magazineSize: 0,
      reloading: false,
      progress: 0,
      cooldownWeapon: true,
      cooldownRemainingMs: 0,
    });
    expect(ready).toEqual({ text: 'Ready', fill: '100%', cooldown: true });

    const cooling = formatWeaponStatus({
      rounds: 0,
      magazineSize: 0,
      reloading: false,
      progress: 0.75,
      cooldownWeapon: true,
      cooldownRemainingMs: 1500,
    });
    expect(cooling.text).toBe('Cooling 1.5s');
    expect(cooling.fill).toBe('25%');

    const pistol = formatWeaponStatus({
      rounds: 7,
      magazineSize: 12,
      reloading: false,
      progress: 1,
    });
    expect(pistol).toEqual({ text: 'Ammo 7/12', fill: '0%', cooldown: false });
  });
});

describe('Four-card Dawn offer', () => {
  it('maps digit keys only to visible slots', () => {
    expect(DAWN_MAX_CARDS).toBe(4);
    expect(dawnKeyLabel(0)).toBe('1');
    expect(dawnKeyLabel(3)).toBe('4');
    expect(dawnKeyLabel(4)).toBeNull();

    const cards = offer(['w_bell', 'slow_warmth', 'shared_warmth', 'second_dawn']);
    expect(pickByDigit(cards, '1')).toBe('w_bell');
    expect(pickByDigit(cards, '4')).toBe('second_dawn');
    expect(pickByDigit(cards, '5')).toBeNull();
    expect(pickByDigit(cards, '2x')).toBeNull();
    expect(pickByDigit(offer(['w_bell']), '4')).toBeNull();
  });

  it('ships a 1280x720 four-column layout with visible key hints', () => {
    const template = source('src/ui/dawn.ts');
    expect(template).toContain('dataset.columns');
    expect(template).toContain('dawn-card-key');
    expect(template).toContain('aria-keyshortcuts');

    const css = source('src/styles/dawn.css');
    expect(css).toContain("[data-columns='4']");
    expect(css).toContain('repeat(4');
    expect(css).toContain('prefers-reduced-motion');
    expect(css).not.toContain('!important');
  });
});

describe('Card-pool audio and dev console', () => {
  it('registers procedural bell and crit cues with no sample dependency', () => {
    expect(CUE_IDS).toContain('weapon.fire.bell');
    expect(CUE_IDS).toContain('combat.crit');
    expect(CUE_CATALOG['weapon.fire.bell']?.bus).toBe('sfx');
    expect(CUE_CATALOG['combat.crit']?.bus).toBe('sfx');
    expect(BELL_PULSE_CUE).toBe('weapon.fire.bell');
    expect(CRIT_CUE).toBe('combat.crit');
    const synth = source('src/audio/synth.ts');
    expect(synth).toContain("'weapon.fire.bell':");
    expect(synth).toContain("'combat.crit':");
  });

  it('autocompletes all 22 shipped cards, including the new pool', () => {
    expect(CARDS).toHaveLength(22);
    for (const card of CARDS) {
      expect(completeDevCommand(`card ${card.id}`)).toBe(`card ${card.id}`);
    }
    expect(completeDevCommand('card w_bell')).toBe('card w_bell');
    expect(completeDevCommand('card second_dawn')).toBe('card second_dawn');
    expect(completeDevCommand('weapon bell')).toBe('weapon bell');
  });
});
