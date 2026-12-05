import type { Boss } from './schemas.ts';

/**
 * The Warden guards night 5: a slow march behind a tower shield that teaches
 * players to wait for a weak point (GDD §15.1). Attack and timing values are
 * design content; the runtime reads them from the validated bundle.
 */
export const WARDEN = {
  id: 'warden',
  kind: 6,
  name: 'The Warden',
  hpBase: 1600,
  hpPerExtraPlayerPct: 0.5,
  radius: 20,
  speed: 45,
  phase2SpeedPct: 0.3,
  standoffPx: 40,
  warningMs: 1000,
  attacks: [
    {
      id: 'bash',
      windupMs: 700,
      activeMs: 120,
      recoveryMs: 500,
      cooldownMs: 3500,
      playerDamage: 18,
      fireDamage: 10,
      rangePx: 70,
      arcDeg: 90,
      knockbackPx: 80,
    },
    {
      id: 'wall',
      windupMs: 300,
      durationMs: 3000,
      recoveryMs: 400,
      cooldownMs: 12000,
      speedPct: 0.5,
      blockArcDeg: 120,
    },
    {
      id: 'slam',
      windupMs: 800,
      activeMs: 150,
      recoveryMs: 900,
      cooldownMs: 6000,
      playerDamage: 25,
      fireDamage: 15,
      radiusPx: 90,
      phase: 2,
    },
    {
      id: 'summon',
      windupMs: 500,
      phase1CooldownMs: 12000,
      phase2CooldownMs: 15000,
      phase1Kind: 2,
      phase1Count: 3,
      phase1Cap: 6,
      phase2Kind: 3,
      phase2Count: 2,
      totalCap: 12,
    },
  ],
  phase2AtPct: 0.6,
  staggerMs: 1200,
  weakPointMs: 4000,
  enrage: { atMs: 120000, cooldownPct: 0.25 },
  rewards: { embers: 3, fireHeal: 10, bankedPicks: 1 },
  bossNightPressurePct: 0.5,
} satisfies Boss;

/** Boss max HP scales linearly for every player past the first (GDD §15). */
export function bossHpForPlayers(boss: Boss, players: number): number {
  return Math.round(boss.hpBase * (1 + boss.hpPerExtraPlayerPct * Math.max(0, players - 1)));
}
