/**
 * Zod schemas for declarative game content. Everything under `content/src` is
 * plain data; these schemas are the only runtime contract and are validated
 * once at module load, before a server accepts players.
 */
import { z } from 'zod';

/** Spawn points must sit at least this far from the fire, in pixels. */
const MIN_ARENA_SPAWN_DISTANCE_PX = 220;

/** Arenas carry five to seven obstacles and exactly eight edge spawn points. */
const MIN_ARENA_OBSTACLES = 5;
const MAX_ARENA_OBSTACLES = 7;
const ARENA_SPAWN_POINTS = 8;

/** A run is ten nights, and a bundle carries exactly twenty-two upgrade cards. */
const NIGHTS_PER_RUN = 10;
export const CARDS_PER_BUNDLE = 22;

/** A run carries at most three embers at once, matching the wire field. */
export const MAX_CARRIED_EMBERS = 3;

const finiteNumber = z.number().refine((value) => Number.isFinite(value), {
  message: 'must be a finite number',
});

const positiveNumber = finiteNumber.refine((value) => value > 0, {
  message: 'must be positive',
});

const nonNegativeNumber = finiteNumber.refine((value) => value >= 0, {
  message: 'must not be negative',
});

const percentFraction = finiteNumber.refine((value) => value >= 0 && value <= 1, {
  message: 'must be between 0 and 1',
});

const idSchema = z.string().refine((value) => /^[a-z][a-z0-9_]*$/.test(value), {
  message: 'must be a snake_case content id',
});

const textSchema = z.string().min(1);

/** Wire ids travel in a single byte, with zero reserved for "no weapon". */
const wireIdSchema = z.number().int().min(1).max(255);

const projectileWeaponSchema = z.strictObject({
  kind: z.literal('projectile'),
  id: idSchema,
  wireId: wireIdSchema,
  name: textSchema,
  damage: positiveNumber,
  fireRatePerSecond: positiveNumber,
  projectileSpeed: positiveNumber,
  range: positiveNumber,
  projectileRadius: positiveNumber,
  magazineSize: z.number().int().min(1),
  reloadMs: positiveNumber,
  pellets: z.number().int().min(1),
  spreadDeg: nonNegativeNumber,
  basePierce: z.number().int().min(0),
});

/** A cone spans a positive angle of at most a full circle. */
const coneAngleDegSchema = finiteNumber.refine((value) => value > 0 && value <= 360, {
  message: 'must be greater than 0 and at most 360',
});

/** Continuous short-range fire with no projectile and an innate Burn. */
const coneWeaponSchema = z.strictObject({
  kind: z.literal('cone'),
  id: idSchema,
  wireId: wireIdSchema,
  name: textSchema,
  damage: positiveNumber,
  fireRatePerSecond: positiveNumber,
  range: positiveNumber,
  coneAngleDeg: coneAngleDegSchema,
  magazineSize: z.number().int().min(1),
  reloadMs: positiveNumber,
  burnDamagePerSecond: positiveNumber,
  burnDurationMs: positiveNumber,
});

/** A projectile bolt that jumps to nearby targets after its primary hit. */
const chainWeaponSchema = z.strictObject({
  kind: z.literal('chain'),
  id: idSchema,
  wireId: wireIdSchema,
  name: textSchema,
  damage: positiveNumber,
  fireRatePerSecond: positiveNumber,
  projectileSpeed: positiveNumber,
  range: positiveNumber,
  projectileRadius: positiveNumber,
  magazineSize: z.number().int().min(1),
  reloadMs: positiveNumber,
  pellets: z.number().int().min(1),
  spreadDeg: nonNegativeNumber,
  basePierce: z.number().int().min(0),
  baseChainCount: z.number().int().min(1),
  chainRangePx: positiveNumber,
});

/** A cooldown pulse that damages, slows, and heals within a radius. */
const pulseWeaponSchema = z.strictObject({
  kind: z.literal('pulse'),
  id: idSchema,
  wireId: wireIdSchema,
  name: textSchema,
  damage: positiveNumber,
  fireRatePerSecond: positiveNumber,
  range: positiveNumber,
  /** Radius of each damaging and healing pulse, in pixels. */
  pulseRadiusPx: positiveNumber,
  /** Health each pulse restores to the wielder and allies in range. */
  healAmount: positiveNumber,
  /** Movement slow applied to ordinary enemies, as a fraction. */
  slowPct: percentFraction,
  /** Reduced slow applied to bosses, as a fraction. */
  bossSlowPct: percentFraction,
  /** How long a slow lasts, in milliseconds; reapplication refreshes it. */
  slowDurationMs: positiveNumber,
  /** Pulse weapons fire on cooldown and never reload. */
  magazineSize: z.number().int().min(0),
  reloadMs: nonNegativeNumber,
});

/**
 * Weapons are discriminated by `kind` so new archetypes can be added later
 * without loosening the projectile contract.
 */
const weaponSchema = z.discriminatedUnion('kind', [
  projectileWeaponSchema,
  coneWeaponSchema,
  chainWeaponSchema,
  pulseWeaponSchema,
]);

const enemyBehaviorSchema = z.enum(['chase', 'ranged', 'charger']);

const enemyFields = {
  id: idSchema,
  kind: z.number().int().min(1).max(255),
  hp: positiveNumber,
  speed: positiveNumber,
  radius: positiveNumber,
  contactDamage: nonNegativeNumber,
  contactCooldownMs: positiveNumber,
  respawnMs: positiveNumber,
  cost: z.number().int().min(1),
  firstNight: z.number().int().min(1).max(NIGHTS_PER_RUN),
  fireDamage: nonNegativeNumber,
  behavior: enemyBehaviorSchema,
  attackRangePx: positiveNumber.optional(),
  attackCooldownMs: positiveNumber.optional(),
  projectileDamage: nonNegativeNumber.optional(),
  projectileSpeed: positiveNumber.optional(),
  projectileRadius: positiveNumber.optional(),
  detonateRadiusPx: positiveNumber.optional(),
};

const enemySchema = z.strictObject(enemyFields).superRefine((enemy, ctx) => {
  if (enemy.behavior === 'ranged') {
    const required = [
      'attackRangePx',
      'attackCooldownMs',
      'projectileDamage',
      'projectileSpeed',
      'projectileRadius',
    ] as const;

    for (const field of required) {
      if (enemy[field] === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `ranged enemies require ${field}`,
          path: [field],
        });
      }
    }
  }

  if (enemy.behavior === 'charger') {
    if (enemy.detonateRadiusPx === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'charger enemies require detonateRadiusPx',
        path: ['detonateRadiusPx'],
      });
    }
    if (!(enemy.fireDamage > 0)) {
      ctx.addIssue({
        code: 'custom',
        message: 'charger enemies require a positive fireDamage',
        path: ['fireDamage'],
      });
    }
  }
});

/** Attack ids carried by the boss schemas; each boss declares one complete set. */
const BOSS_ATTACK_IDS = [
  'bash',
  'wall',
  'slam',
  'summon',
  'reaping_sweep',
  'grave_slam',
  'triple_grave',
] as const;

/** The only complete attack sets a boss may declare (Warden, then Gaunt). */
const BOSS_ATTACK_SETS = [
  ['bash', 'wall', 'slam', 'summon'],
  ['reaping_sweep', 'grave_slam', 'triple_grave'],
] as const;

const bossAttackIdSchema = z.enum(BOSS_ATTACK_IDS);
const bossKindSchema = z.number().int().min(1).max(255);
const bossCountSchema = z.number().int().min(0);
const arcDegreesSchema = z.number().int().min(0).max(360);

const bossBashAttackSchema = z.strictObject({
  id: z.literal('bash'),
  windupMs: positiveNumber,
  activeMs: positiveNumber,
  recoveryMs: positiveNumber,
  cooldownMs: positiveNumber,
  playerDamage: nonNegativeNumber,
  fireDamage: nonNegativeNumber,
  rangePx: positiveNumber,
  arcDeg: arcDegreesSchema,
  knockbackPx: nonNegativeNumber,
});

const bossWallAttackSchema = z.strictObject({
  id: z.literal('wall'),
  windupMs: positiveNumber,
  durationMs: positiveNumber,
  recoveryMs: positiveNumber,
  cooldownMs: positiveNumber,
  speedPct: percentFraction,
  blockArcDeg: arcDegreesSchema,
});

const bossSlamAttackSchema = z.strictObject({
  id: z.literal('slam'),
  windupMs: positiveNumber,
  activeMs: positiveNumber,
  recoveryMs: positiveNumber,
  cooldownMs: positiveNumber,
  playerDamage: nonNegativeNumber,
  fireDamage: nonNegativeNumber,
  radiusPx: positiveNumber,
  phase: z.literal(2),
});

const bossSummonAttackSchema = z.strictObject({
  id: z.literal('summon'),
  windupMs: positiveNumber,
  phase1CooldownMs: positiveNumber,
  phase2CooldownMs: positiveNumber,
  phase1Kind: bossKindSchema,
  phase1Count: bossCountSchema,
  phase1Cap: bossCountSchema,
  phase2Kind: bossKindSchema,
  phase2Count: bossCountSchema,
  totalCap: bossCountSchema,
});

/** The Gaunt's wide cone, usable in both phases. */
const bossReapingSweepAttackSchema = z.strictObject({
  id: z.literal('reaping_sweep'),
  windupMs: positiveNumber,
  activeMs: positiveNumber,
  recoveryMs: positiveNumber,
  cooldownMs: positiveNumber,
  playerDamage: nonNegativeNumber,
  fireDamage: nonNegativeNumber,
  rangePx: positiveNumber,
  arcDeg: arcDegreesSchema,
  knockbackPx: nonNegativeNumber,
});

/** The Gaunt's single ground circle, usable in both phases. */
const bossGraveSlamAttackSchema = z.strictObject({
  id: z.literal('grave_slam'),
  windupMs: positiveNumber,
  activeMs: positiveNumber,
  recoveryMs: positiveNumber,
  cooldownMs: positiveNumber,
  playerDamage: nonNegativeNumber,
  fireDamage: nonNegativeNumber,
  radiusPx: positiveNumber,
});

/** Three sequential ground circles reserved for the Gaunt's second phase. */
const bossTripleGraveAttackSchema = z.strictObject({
  id: z.literal('triple_grave'),
  windupMs: positiveNumber,
  activeMs: positiveNumber,
  recoveryMs: positiveNumber,
  cooldownMs: positiveNumber,
  playerDamage: nonNegativeNumber,
  fireDamage: nonNegativeNumber,
  radiusPx: positiveNumber,
  circles: bossCountSchema,
  intervalMs: positiveNumber,
  phase: z.literal(2),
});

const bossAttackSchema = z.discriminatedUnion('id', [
  bossBashAttackSchema,
  bossWallAttackSchema,
  bossSlamAttackSchema,
  bossSummonAttackSchema,
  bossReapingSweepAttackSchema,
  bossGraveSlamAttackSchema,
  bossTripleGraveAttackSchema,
]);

const bossEnrageSchema = z.strictObject({
  atMs: positiveNumber,
  cooldownPct: percentFraction,
});

const bossRewardsSchema = z.strictObject({
  embers: bossCountSchema,
  fireHeal: nonNegativeNumber,
  bankedPicks: bossCountSchema,
});

const bossSchema = z.strictObject({
  id: idSchema,
  kind: bossKindSchema,
  name: textSchema,
  hpBase: positiveNumber,
  hpPerExtraPlayerPct: percentFraction,
  radius: positiveNumber,
  speed: positiveNumber,
  phase2SpeedPct: percentFraction,
  standoffPx: nonNegativeNumber,
  warningMs: positiveNumber,
  attacks: z.array(bossAttackSchema).min(1),
  phase2AtPct: percentFraction,
  staggerMs: positiveNumber,
  weakPointMs: positiveNumber,
  enrage: bossEnrageSchema,
  rewards: bossRewardsSchema,
  bossNightPressurePct: percentFraction,
});

const cardModifiersSchema = z.strictObject({
  damagePct: finiteNumber.optional(),
  fireRatePct: finiteNumber.optional(),
  maxHpFlat: finiteNumber.optional(),
  pierceFlat: finiteNumber.optional(),
  regenInsidePerSecond: finiteNumber.optional(),
  lightRadiusFlat: finiteNumber.optional(),
  dashCooldownPct: finiteNumber.optional(),
  outsideLightDamagePct: finiteNumber.optional(),
  outsideLightSpeedPct: finiteNumber.optional(),
  /** Burn modifiers are stacks: zero is a no-op, negatives are invalid. */
  burnDamagePerSecond: nonNegativeNumber.optional(),
  burnDurationMs: nonNegativeNumber.optional(),
  burnSpreadCount: nonNegativeNumber.optional(),
  /** Deep Pockets: fractional magazine growth per stack. */
  magazinePct: finiteNumber.optional(),
  /** Split Shot: extra pellets, cone angle, or pulse radius growth per stack. */
  extraProjectiles: nonNegativeNumber.optional(),
  /** Ember Sight: additive crit chance and crit damage per stack. */
  critChancePct: finiteNumber.optional(),
  critDamagePct: finiteNumber.optional(),
  /** Kind Hands: revive channel speed and the temporary revive overshield. */
  reviveSpeedPct: finiteNumber.optional(),
  reviveShieldPct: finiteNumber.optional(),
  reviveShieldMs: nonNegativeNumber.optional(),
  /** Shared Warmth: aura and self regeneration. */
  auraRegenPerSecond: finiteNumber.optional(),
  auraRadiusPx: nonNegativeNumber.optional(),
  selfRegenAnywherePerSecond: finiteNumber.optional(),
  /** Second Dawn: extra cards in each dawn offer. */
  extraDawnChoices: nonNegativeNumber.optional(),
});

const cardSchema = z.strictObject({
  id: idSchema,
  name: textSchema,
  description: textSchema,
  /** Zero is neutral: equipping the card does not change the player's tag. */
  tag: z.number().int().min(0).max(4),
  maxStacks: z.number().int().min(1).max(255),
  /** Weapon replacement cards swap the player's weapon when picked. */
  replacesWeaponId: idSchema.optional(),
  modifiers: cardModifiersSchema,
});

const runSchema = z.strictObject({
  nights: z.number().int().min(1).max(NIGHTS_PER_RUN),
  dawnDurationMs: positiveNumber,
  dawnFireHeal: nonNegativeNumber,
  reviveHpPercent: percentFraction,
});

const lightSchema = z.strictObject({
  baseRadiusPx: positiveNumber,
  shrinkPerNightPx: nonNegativeNumber,
  regenPerSecond: nonNegativeNumber,
  regenDelayMs: nonNegativeNumber,
  fireRateBonusPct: nonNegativeNumber,
});

const emberSchema = z.strictObject({
  pityKills: z.number().int().min(1),
  pityKillsLowFire: z.number().int().min(1),
  lowFirePercent: percentFraction,
  swarmlingKillWeight: percentFraction,
  pickupRadiusPx: positiveNumber,
  depositRadiusPx: positiveNumber,
  healPerEmber: nonNegativeNumber,
  carryCap: z.number().int().min(1).max(MAX_CARRIED_EMBERS),
});

/** Dawn-flare stoke tuning: charge needed to clear each enemy tier. */
const stokeSchema = z
  .strictObject({
    maxCharge: z.number().int().min(1).max(100),
    chargeMs: positiveNumber,
    rangePx: positiveNumber,
    rangeTolerancePx: nonNegativeNumber,
    clearsShadeCharge: z.number().int().min(0),
    clearsBruteCharge: z.number().int().min(0),
    emberHealPerCleared: nonNegativeNumber,
  })
  .refine(
    (stoke) =>
      stoke.clearsShadeCharge <= stoke.clearsBruteCharge &&
      stoke.clearsBruteCharge <= stoke.maxCharge,
    { message: 'clear thresholds must rise from Shade to Brute and fit within maxCharge' },
  );

const reviveSchema = z.strictObject({
  bleedoutMs: positiveNumber,
  lightDrainFactor: percentFraction,
  rangePx: positiveNumber,
  rangeTolerancePx: nonNegativeNumber,
  channelMsByParty: z.strictObject({
    two: positiveNumber,
    three: positiveNumber,
    four: positiveNumber,
  }),
  releaseDecayPerSecond: percentFraction,
  lastEmberDamagePct: nonNegativeNumber,
  lastEmberSpeedPct: nonNegativeNumber,
  wispSpeedPct: percentFraction,
  wispLightRadiusPx: positiveNumber,
  pingCooldownMs: nonNegativeNumber,
  pingTtlMs: positiveNumber,
});

const nightSchema = z.strictObject({
  night: z.number().int().min(1).max(NIGHTS_PER_RUN),
  durationMs: positiveNumber,
  pulsePoints: z.number().int().min(0),
  bossId: idSchema.optional(),
});

const pointSchema = z.strictObject({
  x: finiteNumber,
  y: finiteNumber,
});

const obstacleSchema = z.strictObject({
  x: finiteNumber,
  y: finiteNumber,
  width: positiveNumber,
  height: positiveNumber,
});

const fireSchema = z.strictObject({
  x: finiteNumber,
  y: finiteNumber,
  hp: positiveNumber,
});

function pointInsideRect(
  point: { readonly x: number; readonly y: number },
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): boolean {
  return (
    point.x > rect.x &&
    point.x < rect.x + rect.width &&
    point.y > rect.y &&
    point.y < rect.y + rect.height
  );
}

const arenaSchema = z
  .strictObject({
    id: idSchema,
    width: positiveNumber,
    height: positiveNumber,
    fire: fireSchema,
    obstacles: z.array(obstacleSchema).min(MIN_ARENA_OBSTACLES).max(MAX_ARENA_OBSTACLES),
    spawnPoints: z.array(pointSchema).length(ARENA_SPAWN_POINTS),
  })
  .refine(
    (arena) =>
      arena.fire.x >= 0 &&
      arena.fire.x <= arena.width &&
      arena.fire.y >= 0 &&
      arena.fire.y <= arena.height,
    { message: 'the fire must be inside the arena' },
  )
  .refine(
    (arena) =>
      arena.obstacles.every(
        (obstacle) =>
          obstacle.x >= 0 &&
          obstacle.y >= 0 &&
          obstacle.x + obstacle.width <= arena.width &&
          obstacle.y + obstacle.height <= arena.height,
      ),
    { message: 'obstacles must be inside the arena' },
  )
  .refine(
    (arena) =>
      arena.spawnPoints.every(
        (spawn) =>
          spawn.x >= 0 && spawn.x <= arena.width && spawn.y >= 0 && spawn.y <= arena.height,
      ),
    { message: 'spawn points must be inside the arena' },
  )
  .refine(
    (arena) =>
      arena.spawnPoints.every(
        (spawn) => !arena.obstacles.some((obstacle) => pointInsideRect(spawn, obstacle)),
      ),
    { message: 'spawn points must not start inside an obstacle' },
  )
  .refine(
    (arena) =>
      arena.spawnPoints.every(
        (spawn) =>
          Math.hypot(spawn.x - arena.fire.x, spawn.y - arena.fire.y) >= MIN_ARENA_SPAWN_DISTANCE_PX,
      ),
    { message: `spawn points must be at least ${MIN_ARENA_SPAWN_DISTANCE_PX} px from the fire` },
  );

export const contentSchema = z
  .strictObject({
    run: runSchema,
    light: lightSchema,
    ember: emberSchema,
    stoke: stokeSchema,
    revive: reviveSchema,
    nights: z.array(nightSchema).length(NIGHTS_PER_RUN),
    weapons: z.array(weaponSchema).min(1),
    enemies: z.array(enemySchema).min(1),
    bosses: z.array(bossSchema).min(1),
    cards: z.array(cardSchema).length(CARDS_PER_BUNDLE),
    arena: arenaSchema,
  })
  .refine(
    (content) =>
      new Set(content.weapons.map((weapon) => weapon.id)).size === content.weapons.length,
    {
      message: 'weapon ids must be unique',
      path: ['weapons'],
    },
  )
  .refine(
    (content) =>
      new Set(content.weapons.map((weapon) => weapon.wireId)).size === content.weapons.length,
    {
      message: 'weapon wire ids must be unique',
      path: ['weapons'],
    },
  )
  .refine(
    (content) => {
      const weaponIds = new Set(content.weapons.map((weapon) => weapon.id));
      return content.cards.every(
        (card) => card.replacesWeaponId === undefined || weaponIds.has(card.replacesWeaponId),
      );
    },
    {
      message: 'card replacesWeaponId must resolve to a weapon',
      path: ['cards'],
    },
  )
  .refine(
    (content) => new Set(content.enemies.map((enemy) => enemy.id)).size === content.enemies.length,
    {
      message: 'enemy ids must be unique',
      path: ['enemies'],
    },
  )
  .refine(
    (content) =>
      new Set(content.enemies.map((enemy) => enemy.kind)).size === content.enemies.length,
    {
      message: 'enemy kinds must be unique',
      path: ['enemies'],
    },
  )
  .refine((content) => content.nights.length === content.run.nights, {
    message: 'the night table must match run.nights',
    path: ['nights'],
  })
  .refine((content) => content.nights.every((night, index) => night.night === index + 1), {
    message: 'nights must be ordered 1 through 10 with no gaps',
    path: ['nights'],
  })
  .refine(
    (content) => new Set(content.cards.map((card) => card.id)).size === content.cards.length,
    {
      message: 'card ids must be unique',
      path: ['cards'],
    },
  )
  .refine(
    (content) => [1, 2, 3, 4].every((tag) => content.cards.some((card) => card.tag === tag)),
    {
      message: 'every card tag must appear at least once',
      path: ['cards'],
    },
  )
  .refine(
    (content) => new Set(content.bosses.map((boss) => boss.id)).size === content.bosses.length,
    {
      message: 'boss ids must be unique',
      path: ['bosses'],
    },
  )
  .refine(
    (content) => new Set(content.bosses.map((boss) => boss.kind)).size === content.bosses.length,
    {
      message: 'boss kinds must be unique',
      path: ['bosses'],
    },
  )
  .refine(
    (content) => {
      const enemyKinds = new Set(content.enemies.map((enemy) => enemy.kind));
      return content.bosses.every((boss) => !enemyKinds.has(boss.kind));
    },
    {
      message: 'boss kinds must not collide with enemy kinds',
      path: ['bosses'],
    },
  )
  .refine(
    (content) => {
      const bossIds = new Set(content.bosses.map((boss) => boss.id));
      return content.nights.every(
        (night) => night.bossId === undefined || bossIds.has(night.bossId),
      );
    },
    {
      message: 'night boss ids must resolve to a boss',
      path: ['nights'],
    },
  )
  .refine(
    (content) =>
      content.bosses.every((boss) => {
        const ids = new Set(boss.attacks.map((attack) => attack.id));
        return BOSS_ATTACK_SETS.some(
          (allowed) =>
            allowed.length === boss.attacks.length &&
            allowed.length === ids.size &&
            allowed.every((id) => ids.has(id)),
        );
      }),
    {
      message: 'boss attacks must match one complete attack set exactly',
      path: ['bosses'],
    },
  );

export type ProjectileWeapon = z.infer<typeof projectileWeaponSchema>;
export type PulseWeapon = z.infer<typeof pulseWeaponSchema>;
export type Weapon = z.infer<typeof weaponSchema>;
export type Enemy = z.infer<typeof enemySchema>;
export type EnemyBehavior = z.infer<typeof enemyBehaviorSchema>;
export type Arena = z.infer<typeof arenaSchema>;
export type Card = z.infer<typeof cardSchema>;
export type CardModifiers = z.infer<typeof cardModifiersSchema>;
export type RunSettings = z.infer<typeof runSchema>;
export type LightSettings = z.infer<typeof lightSchema>;
export type EmberSettings = z.infer<typeof emberSchema>;
export type StokeSettings = z.infer<typeof stokeSchema>;
export type ReviveSettings = z.infer<typeof reviveSchema>;
export type Night = z.infer<typeof nightSchema>;
export type BossAttackId = z.infer<typeof bossAttackIdSchema>;
export type BossAttack = z.infer<typeof bossAttackSchema>;
export type Boss = z.infer<typeof bossSchema>;
export type Content = z.infer<typeof contentSchema>;
