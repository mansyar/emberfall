/**
 * Typed catalog of every shipped gameplay cue. Unknown weapon and ping IDs
 * resolve to default hooks so later tracks plug in without touching callers
 * (FR-5, AC-5).
 */
import type { CueBusId, CuePriority } from './types';

export const CUE_IDS = [
  'weapon.fire.ember_pistol',
  'weapon.fire.scatter',
  'weapon.fire.needle',
  'weapon.fire.flamewand',
  'weapon.fire.spark',
  'weapon.fire.bell',
  'combat.hit',
  'combat.crit',
  'combat.enemy_death',
  'combat.dash',
  'combat.reload',
  'player.hurt',
  'player.downed',
  'player.revive_tick',
  'player.revive_complete',
  'ping.help',
  'player.last_ember',
  'campfire.stoke_tick',
  'campfire.stoke_complete',
  'campfire.hit',
  'flare.trigger',
  'progression.night_start',
  'progression.dawn_jingle',
  'progression.card_pick',
  'progression.victory',
  'progression.defeat',
  'boss.warden_intro',
  'boss.telegraph',
  'boss.impact',
  'boss.weakpoint_break',
  'boss.enrage',
  'boss.defeat',
] as const;

export type CueId = (typeof CUE_IDS)[number];

export interface DuckSettings {
  readonly targetGain: number;
  readonly durationMs: number;
  readonly rampSeconds: number;
}

export interface CueDefinition {
  readonly id: CueId;
  readonly bus: CueBusId;
  readonly baseGain: number;
  readonly cooldownMs: number;
  readonly priority: CuePriority;
  readonly duck?: DuckSettings;
}

const PRIORITY_DUCK: DuckSettings = Object.freeze({
  targetGain: 0.3,
  durationMs: 600,
  rampSeconds: 0.02,
});

/** All cues route to the sfx bus; ambience/music beds are owned by Phase 3. */
export const CUE_CATALOG = {
  'weapon.fire.ember_pistol': {
    id: 'weapon.fire.ember_pistol',
    bus: 'sfx',
    baseGain: 0.5,
    cooldownMs: 60,
    priority: 'normal',
  },
  'weapon.fire.scatter': {
    id: 'weapon.fire.scatter',
    bus: 'sfx',
    baseGain: 0.62,
    cooldownMs: 80,
    priority: 'normal',
  },
  'weapon.fire.needle': {
    id: 'weapon.fire.needle',
    bus: 'sfx',
    baseGain: 0.5,
    cooldownMs: 80,
    priority: 'normal',
  },
  'weapon.fire.flamewand': {
    id: 'weapon.fire.flamewand',
    bus: 'sfx',
    baseGain: 0.42,
    cooldownMs: 90,
    priority: 'normal',
  },
  'weapon.fire.spark': {
    id: 'weapon.fire.spark',
    bus: 'sfx',
    baseGain: 0.46,
    cooldownMs: 80,
    priority: 'normal',
  },
  'weapon.fire.bell': {
    id: 'weapon.fire.bell',
    bus: 'sfx',
    baseGain: 0.62,
    cooldownMs: 400,
    priority: 'normal',
    duck: PRIORITY_DUCK,
  },
  'combat.hit': { id: 'combat.hit', bus: 'sfx', baseGain: 0.4, cooldownMs: 80, priority: 'normal' },
  'combat.crit': {
    id: 'combat.crit',
    bus: 'sfx',
    baseGain: 0.46,
    cooldownMs: 140,
    priority: 'normal',
  },
  'combat.enemy_death': {
    id: 'combat.enemy_death',
    bus: 'sfx',
    baseGain: 0.5,
    cooldownMs: 200,
    priority: 'normal',
  },
  'combat.dash': {
    id: 'combat.dash',
    bus: 'sfx',
    baseGain: 0.35,
    cooldownMs: 150,
    priority: 'normal',
  },
  'combat.reload': {
    id: 'combat.reload',
    bus: 'sfx',
    baseGain: 0.45,
    cooldownMs: 200,
    priority: 'normal',
  },
  'player.hurt': {
    id: 'player.hurt',
    bus: 'sfx',
    baseGain: 0.6,
    cooldownMs: 250,
    priority: 'normal',
  },
  'player.downed': {
    id: 'player.downed',
    bus: 'sfx',
    baseGain: 0.75,
    cooldownMs: 1000,
    priority: 'priority',
    duck: PRIORITY_DUCK,
  },
  'player.revive_tick': {
    id: 'player.revive_tick',
    bus: 'sfx',
    baseGain: 0.25,
    cooldownMs: 120,
    priority: 'normal',
  },
  'player.revive_complete': {
    id: 'player.revive_complete',
    bus: 'sfx',
    baseGain: 0.7,
    cooldownMs: 600,
    priority: 'priority',
    duck: PRIORITY_DUCK,
  },
  'ping.help': { id: 'ping.help', bus: 'sfx', baseGain: 0.6, cooldownMs: 800, priority: 'normal' },
  'player.last_ember': {
    id: 'player.last_ember',
    bus: 'sfx',
    baseGain: 0.7,
    cooldownMs: 1200,
    priority: 'normal',
  },
  'campfire.stoke_tick': {
    id: 'campfire.stoke_tick',
    bus: 'sfx',
    baseGain: 0.3,
    cooldownMs: 100,
    priority: 'normal',
  },
  'campfire.stoke_complete': {
    id: 'campfire.stoke_complete',
    bus: 'sfx',
    baseGain: 0.6,
    cooldownMs: 600,
    priority: 'normal',
  },
  'campfire.hit': {
    id: 'campfire.hit',
    bus: 'sfx',
    baseGain: 0.8,
    cooldownMs: 350,
    priority: 'priority',
    duck: PRIORITY_DUCK,
  },
  'flare.trigger': {
    id: 'flare.trigger',
    bus: 'sfx',
    baseGain: 0.8,
    cooldownMs: 500,
    priority: 'priority',
    duck: PRIORITY_DUCK,
  },
  'progression.night_start': {
    id: 'progression.night_start',
    bus: 'sfx',
    baseGain: 0.6,
    cooldownMs: 1000,
    priority: 'normal',
  },
  'progression.dawn_jingle': {
    id: 'progression.dawn_jingle',
    bus: 'sfx',
    baseGain: 0.6,
    cooldownMs: 2000,
    priority: 'normal',
  },
  'progression.card_pick': {
    id: 'progression.card_pick',
    bus: 'sfx',
    baseGain: 0.5,
    cooldownMs: 250,
    priority: 'normal',
  },
  'progression.victory': {
    id: 'progression.victory',
    bus: 'sfx',
    baseGain: 0.7,
    cooldownMs: 2000,
    priority: 'normal',
  },
  'progression.defeat': {
    id: 'progression.defeat',
    bus: 'sfx',
    baseGain: 0.7,
    cooldownMs: 2000,
    priority: 'normal',
  },
  'boss.warden_intro': {
    id: 'boss.warden_intro',
    bus: 'sfx',
    baseGain: 0.8,
    cooldownMs: 2000,
    priority: 'normal',
  },
  'boss.telegraph': {
    id: 'boss.telegraph',
    bus: 'sfx',
    baseGain: 0.65,
    cooldownMs: 400,
    priority: 'normal',
  },
  'boss.impact': {
    id: 'boss.impact',
    bus: 'sfx',
    baseGain: 0.75,
    cooldownMs: 200,
    priority: 'normal',
  },
  'boss.weakpoint_break': {
    id: 'boss.weakpoint_break',
    bus: 'sfx',
    baseGain: 0.75,
    cooldownMs: 600,
    priority: 'normal',
  },
  'boss.enrage': {
    id: 'boss.enrage',
    bus: 'sfx',
    baseGain: 0.8,
    cooldownMs: 2000,
    priority: 'normal',
  },
  'boss.defeat': {
    id: 'boss.defeat',
    bus: 'sfx',
    baseGain: 0.8,
    cooldownMs: 2000,
    priority: 'normal',
  },
} as const satisfies Readonly<Record<CueId, CueDefinition>>;

export function isCueId(id: string): id is CueId {
  return Object.hasOwn(CUE_CATALOG, id);
}

export function getCue(id: CueId): CueDefinition {
  return CUE_CATALOG[id];
}

export function resolveWeaponFireCue(weaponId: string): CueId {
  const candidate = `weapon.fire.${weaponId}`;
  return isCueId(candidate) ? candidate : 'weapon.fire.ember_pistol';
}

export function resolvePingCue(pingId: string): CueId {
  const candidate = `ping.${pingId}`;
  return isCueId(candidate) ? candidate : 'ping.help';
}
