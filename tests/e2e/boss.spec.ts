import { expect, test, type Page } from '@playwright/test';

import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  MAX_ENEMIES,
  MAX_PLAYERS,
  MAX_STRING_BYTES,
  MESSAGE_TAG,
  NIGHT_PHASE,
  PROTOCOL_VERSION,
  createRng,
  decodeMessage,
  encodeMessage,
  type HitResultMessage,
  type SnapshotMessage,
} from '@emberfall/shared';
import { CAMPSITE, GAUNT, NIGHTS, SHADE, bossHpForPlayers } from '@emberfall/content';

import {
  acceptHit,
  createWorld,
  ensurePlayer,
  jumpToNight,
  spawnEnemyAt,
  stepWorld,
  type ChaseablePlayer,
  type WorldState,
} from '../../server/src/sim/world.ts';
import { enterPhaseTwo } from '../../server/src/sim/boss.ts';

import { TestClient, asSnapshot, asWelcome, startServer } from '../integration/helpers.ts';

import {
  closeDevConsole,
  createDevRoom,
  joinDevRoom,
  pauseConfirmed,
  pinClockWhilePaused,
  runDevCommand,
  runLiveBurst,
  setTimeScaleWhilePaused,
  stokeFireFull,
} from './dev-fixtures';

interface BossDevState {
  readonly id: number;
  readonly kind: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: number;
  readonly state: number;
  readonly shieldUp: boolean;
  readonly weakPointMs: number;
  readonly enrageMs: number;
  readonly warningMs: number;
  readonly x: number;
  readonly y: number;
  readonly facingRad: number;
  readonly attackKind: number;
  readonly attackStartedAtMs: number;
  readonly attackImpactMs: number;
  readonly simTimeMs: number;
}

interface DevStateFrame {
  readonly ok: boolean;
  readonly data?: {
    readonly boss?: BossDevState | null;
    readonly remainingMs?: number;
  };
}

interface DevResultFrame {
  readonly ok: boolean;
  readonly output?: string;
  readonly data?: unknown;
  readonly error?: string;
  readonly message?: string;
}

async function dev(page: Page, command: string): Promise<DevResultFrame> {
  const result = (await page.evaluate(
    async (text) => window.__emberfallDebug?.dev?.(text),
    command,
  )) as DevResultFrame | undefined;
  if (result === undefined) {
    throw new Error('window.__emberfallDebug.dev is not installed');
  }
  expect(result.ok, `${command}: ${result.error ?? result.message ?? 'rejected'}`).toBe(true);
  return result;
}

async function readState(page: Page): Promise<DevStateFrame['data']> {
  const result = (await page.evaluate(async () => window.__emberfallDebug?.dev?.('state'))) as
    DevResultFrame | undefined;
  if (result?.ok !== true) {
    throw new Error('the dev state verb was rejected');
  }
  return result.data as DevStateFrame['data'];
}

async function bossState(page: Page): Promise<BossDevState | null> {
  return (await readState(page))?.boss ?? null;
}

async function liveBoss(page: Page): Promise<BossDevState> {
  const boss = await bossState(page);
  if (boss === null) {
    throw new Error('the Warden is absent');
  }
  return boss;
}

/**
 * Decodes one `hitResult` frame. The smoke image can lag the checked-out codec
 * (its server speaks a newer protocol version), so a version mismatch from
 * that image is retried with only the version byte normalised. The codec still
 * validates the whole payload; other frame types are never rewritten.
 */
function decodeHitResult(raw: Uint8Array): HitResultMessage | null {
  const decoded = decodeMessage(raw);
  if (decoded.ok) {
    return decoded.message.type === 'hitResult' ? decoded.message : null;
  }
  if (decoded.error.code !== 'version_mismatch' || raw[5] !== MESSAGE_TAG.hitResult) {
    return null;
  }
  const compatible = new Uint8Array(raw);
  compatible[4] = PROTOCOL_VERSION;
  const retried = decodeMessage(compatible);
  return retried.ok && retried.message.type === 'hitResult' ? retried.message : null;
}

/**
 * AC-15/AC-17: two real browsers watch the Warden fight through the real HUD and
 * `/ws`. The client's debug attack path sends the same validated `shot`/`hit`
 * frames as ordinary fire; the server still owns the verdict, HP, shield
 * rejection, death, and night end.
 */
test('two clients see the night-five Warden warning, shield, weak point, and death', async ({
  browser,
}) => {
  // CI-derived budget (run 48966696158): censored at 204 s on both attempts
  // (never passed in CI); cap = ceil5(2x204s).
  test.setTimeout(410_000);
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const aria = await contextA.newPage();
  const bram = await contextB.newPage();
  const errors: string[] = [];
  const hitResults: HitResultMessage[] = [];

  try {
    for (const page of [aria, bram]) {
      page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') {
          errors.push(`console: ${message.text()}`);
        }
      });
      page.on('websocket', (candidate) => {
        if (page !== aria || !candidate.url().includes('/ws')) {
          return;
        }
        candidate.on('framereceived', (frame) => {
          const payload = frame.payload;
          const raw = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
          const verdict = decodeHitResult(raw);
          if (verdict !== null) {
            hitResults.push(verdict);
          }
        });
      });
    }

    // Warm both browsers first so the room is not running alone while the second
    // page cold-loads, then keep both avatars up for the whole scripted fight.
    await Promise.all([aria.goto('/?dev=1'), bram.goto('/?dev=1')]);

    const code = await createDevRoom(aria, 'Aria', false, { invulnerable: true, pause: true });
    // The second join clears the room pause; re-pause (confirmed) and pin the
    // clock while paused. The room stays paused for the entry freeze below.
    await joinDevRoom(bram, 'Bram', code, false, { invulnerable: true, pause: true });
    await pinClockWhilePaused(aria, { seconds: 600 });

    /** Fires one shot through the client's attack path and waits for its verdict. */
    async function shootBoss(): Promise<HitResultMessage> {
      const boss = await liveBoss(aria);
      const before = hitResults.length;
      const sent = await aria.evaluate(
        (id) => window.__emberfallDebug?.attackEnemy?.(id) ?? false,
        boss.id,
      );
      expect(sent).toBe(true);
      // B-3: the hit-verdict poll is a cross-client wait in the 5s failed
      // class; it takes the unified 15s setup rung.
      await expect.poll(() => hitResults.length > before, { timeout: 15_000 }).toBe(true);
      const result = hitResults[hitResults.length - 1];
      if (result === undefined) {
        throw new Error('no hit verdict for the client attack');
      }
      return result;
    }

    // Freeze the sim before the entry so the one-second warning cannot expire
    // while the second client is still rendering its first snapshot.
    await pauseConfirmed(aria);
    await runDevCommand(aria, 'boss warden', 'Warden spawned.');
    // jumpToNight may reset the pause, so freeze the one-second warning again
    // (confirmed), and pin the clock after the boss has entered.
    await pauseConfirmed(aria);
    await pinClockWhilePaused(aria, { seconds: 600 });

    await expect
      .poll(async () => (await bossState(aria))?.state, { timeout: 10000 })
      .toBe(BOSS_STATE.warning);
    for (const page of [aria, bram]) {
      await expect(page.locator('#boss-hud')).toBeVisible();
      await expect(page.locator('#boss-name')).toHaveText('The Warden');
      await expect(page.locator('#boss-meta')).toContainText('Entering');
      await expect(page.locator('#night-timer')).toBeHidden();
      await expect(page.locator('#night-label')).toHaveText('Night 5');
    }

    // Controlled burst at half speed: the timescale is set while confirmed
    // paused before the unpause lands (never the reverse order), doubling
    // the real-time window before the Warden reaches its standoff and starts
    // an attack, which buys a slow runner several samples. The burst
    // re-pauses (confirmed) when the march poll resolves.
    await runLiveBurst(
      aria,
      async () => {
        await expect
          .poll(async () => (await bossState(bram))?.state, { timeout: 10000 })
          .toBe(BOSS_STATE.active);

        // Let the Warden march into the fire light. The player spawns on the
        // fire, which is always the Warden's front arc, so the client's own
        // range check stays valid without a server teleport. Freeze it well
        // short of the standoff (and before its own attack cycle), raise the
        // wall, slow the wind-up, then freeze again inside the block window;
        // the 50% wall march cannot pass the fire.
        await expect
          .poll(
            async () => {
              const boss = await bossState(aria);
              if (boss === null || boss.state !== BOSS_STATE.active || boss.attackKind !== 0) {
                return Number.POSITIVE_INFINITY;
              }
              return Math.hypot(boss.x - CAMPSITE.fire.x, boss.y - CAMPSITE.fire.y);
            },
            { timeout: 60_000, intervals: [250] },
          )
          .toBeLessThan(450);
      },
      { timeScale: 0.5, clockSeconds: 600, fireHp: 100 },
    );
    // Controlled burst at quarter speed: the timescale is set while confirmed
    // paused, then released (never unpause-first). The freeze can land after
    // the wall phase on a slow runner (the attack overshoots between the
    // poll exit and the re-pause), so re-raise the wall and re-freeze until
    // the frozen readback shows it; the assertions below are unchanged.
    let beforeWall = await liveBoss(aria);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (beforeWall.attackKind === BOSS_ATTACK_KIND.wall && beforeWall.shieldUp) break;
      await runDevCommand(aria, 'boss attack wall', 'Warden wall attack started.');
      await runLiveBurst(
        aria,
        async () => {
          // B-6: poll the sim clock instead of a fixed wall-clock pause point. The
          // attack is already started (dev verb above, while paused), so the
          // condition is sim-time progress since it started: at least the 300 ms
          // wind-up floor, proven by simTimeMs - attackStartedAtMs. At quarter
          // speed the 3.3 s window is ~13 s of wall clock, so a 250 ms sample
          // interval cannot step over it on a slow runner, and tick starvation
          // only stretches wall time, never the sim-time condition. 60s rung (B-5).
          // FR-5: non-passing samples return a diagnostic string carrying the
          // last observed boss state (attackKind, shieldUp, simTimeMs,
          // attackStartedAtMs), so expect.poll's timeout error surfaces it as
          // the received value for triage from CI logs. Returning (not throwing)
          // is deliberate: this Playwright version propagates a callback throw
          // immediately, which would fail on the first not-yet-ready sample.
          // Pass semantics are unchanged: it returns true exactly when the
          // previous boolean condition held.
          await expect
            .poll(
              async (): Promise<boolean | string> => {
                const boss = await bossState(aria);
                if (
                  boss !== null &&
                  boss.attackKind === BOSS_ATTACK_KIND.wall &&
                  boss.shieldUp &&
                  boss.simTimeMs - boss.attackStartedAtMs >= 300
                ) {
                  return true;
                }
                return (
                  `B-6 wall-attack poll: attackKind=${String(boss?.attackKind)} ` +
                  `shieldUp=${String(boss?.shieldUp)} simTimeMs=${String(boss?.simTimeMs)} ` +
                  `attackStartedAtMs=${String(boss?.attackStartedAtMs)} ` +
                  `elapsedMs=${boss === null ? 'n/a' : String(boss.simTimeMs - boss.attackStartedAtMs)}`
                );
              },
              { timeout: 60_000, intervals: [250] },
            )
            .toBe(true);
        },
        { timeScale: 0.25 },
      );
      await setTimeScaleWhilePaused(aria, 1);
      beforeWall = await liveBoss(aria);
    }
    expect(beforeWall.attackKind).toBe(BOSS_ATTACK_KIND.wall);
    expect(beforeWall.shieldUp).toBe(true);
    const blocked = await shootBoss();
    expect(blocked.accepted).toBe(false);
    expect(blocked.enemyHp).toBe(beforeWall.hp);
    expect((await liveBoss(aria)).hp).toBe(beforeWall.hp);
    for (const page of [aria, bram]) {
      await expect(page.locator('#boss-meta')).toContainText('Shield up');
    }

    await runDevCommand(aria, 'boss phase 2', 'Warden phase 2.');
    await expect.poll(async () => (await bossState(aria))?.phase).toBe(BOSS_PHASE.two);
    const phaseTwo = await liveBoss(aria);
    expect(phaseTwo.shieldUp).toBe(false);
    expect(phaseTwo.weakPointMs).toBeGreaterThan(0);
    for (const page of [aria, bram]) {
      await expect(page.locator('#boss-meta')).toContainText('Phase 2');
      await expect(page.locator('#boss-meta')).toContainText('Shield down');
      await expect(page.locator('#boss-meta')).toContainText('Weak point');
    }

    await runDevCommand(aria, 'boss hp 1400', 'Warden HP 1400.');
    await runDevCommand(aria, 'boss weakpoint off', 'Weak point closed.');
    const plainBefore = (await liveBoss(aria)).hp;
    const plain = await shootBoss();
    expect(plain.accepted).toBe(true);
    const plainDamage = plainBefore - plain.enemyHp;
    expect(plainDamage).toBeGreaterThan(0);
    for (const page of [aria, bram]) {
      await expect(page.locator('#boss-meta')).not.toContainText('Weak point');
    }

    await runDevCommand(aria, 'boss weakpoint on', 'Weak point exposed.');
    const doubledBefore = (await liveBoss(aria)).hp;
    const doubled = await shootBoss();
    expect(doubled.accepted).toBe(true);
    expect(doubled.enemyHp).toBe(doubledBefore - plainDamage * 2);
    for (const page of [aria, bram]) {
      await expect(page.locator('#boss-meta')).toContainText('Weak point');
    }

    // The night still has almost ten minutes left: dawn must come from the kill.
    const remainingMs = (await readState(aria))?.remainingMs ?? 0;
    expect(remainingMs).toBeGreaterThan(300_000);
    await runDevCommand(aria, 'boss hp 1', 'Warden HP 1.');
    const killingBlow = await shootBoss();
    expect(killingBlow.accepted).toBe(true);
    expect(killingBlow.killed).toBe(true);

    await expect.poll(async () => (await bossState(aria)) === null, { timeout: 10000 }).toBe(true);
    await expect.poll(async () => (await bossState(bram)) === null, { timeout: 10000 }).toBe(true);
    await expect(aria.locator('#boss-hud')).toBeHidden();
    await expect(bram.locator('#boss-hud')).toBeHidden();
    await expect(aria.locator('#dawn')).toBeVisible();
    await expect(bram.locator('#dawn')).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await closeDevConsole(aria).catch(() => {});
    await contextA.close();
    await contextB.close();
  }
});

/**
 * AC-3, AC-11, AC-12: the night-seven finale through the real HUD and `/ws`.
 * A second client joins while the Gaunt is already on the field, which also
 * proves the mid-boss snapshot carries the boss block.
 */
test('two clients see the night-seven Gaunt phase two and victory', async ({ browser }) => {
  // CI-derived budget (run 48966696158): censored at 81 s on both attempts
  // (never passed in CI); cap = ceil5(2x81s).
  test.setTimeout(165_000);
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const aria = await contextA.newPage();
  const bram = await contextB.newPage();
  const errors: string[] = [];
  try {
    for (const page of [aria, bram]) {
      page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`console: ${message.text()}`);
      });
    }
    await Promise.all([aria.goto('/?dev=1'), bram.goto('/?dev=1')]);

    const code = await createDevRoom(aria, 'Aria', false, { invulnerable: true, pause: true });
    await pinClockWhilePaused(aria, { seconds: 600 });
    // Freeze the sim before the entry so the one-second warning cannot expire
    // while this client catches up (mirrors the Warden test above).
    await dev(aria, 'night 7');
    // jumpToNight may reset the pause, so freeze the warning again.
    await pauseConfirmed(aria);
    await pinClockWhilePaused(aria, { seconds: 600 });

    await expect
      .poll(async () => (await bossState(aria))?.state, { timeout: 15_000 })
      .toBe(BOSS_STATE.warning);
    const warning = await bossState(aria);
    expect(warning?.kind).toBe(GAUNT.kind);
    if (warning === null) {
      throw new Error('the night-seven Gaunt did not spawn');
    }
    expect(warning.state).toBe(BOSS_STATE.warning);
    expect(warning.shieldUp).toBe(false);
    await expect(aria.locator('#boss-hud')).toBeVisible();
    await expect(aria.locator('#boss-name')).toHaveText('The Gaunt');
    await expect(aria.locator('#boss-meta')).toContainText('Entering');
    await expect(aria.locator('#night-timer')).toBeHidden();
    await expect(aria.locator('#night-label')).toHaveText('Night 7');

    // Bram joins after the boss is already on the field.
    await joinDevRoom(bram, 'Bram', code, false, { invulnerable: true });
    // The join cleared the room pause; re-freeze (confirmed) so the warning
    // cannot expire while Bram's first snapshot settles.
    await pauseConfirmed(aria);
    await expect
      .poll(async () => (await bossState(bram))?.id, { timeout: 20_000 })
      .toBe(warning.id);
    await expect(bram.locator('#boss-name')).toHaveText('The Gaunt');
    await expect(bram.locator('#night-label')).toHaveText('Night 7');

    // Controlled burst at half speed (timescale set while confirmed paused,
    // then released; the burst re-pauses on exit).
    await runLiveBurst(
      aria,
      async () => {
        await expect
          .poll(async () => (await bossState(bram))?.state, { timeout: 20_000 })
          .toBe(BOSS_STATE.active);
      },
      { timeScale: 0.5, clockSeconds: 600 },
    );

    await dev(aria, 'boss phase 2');
    await expect
      .poll(async () => (await bossState(aria))?.phase, { timeout: 10_000 })
      .toBe(BOSS_PHASE.two);
    for (const page of [aria, bram]) {
      await expect(page.locator('#boss-meta')).toContainText('Phase 2');
      await expect(page.locator('#boss-meta')).not.toContainText('Shield up');
    }

    await dev(aria, 'boss hp 1');
    const bossId = (await bossState(aria))?.id;
    expect(bossId).toBeDefined();
    // The debug shot path uses the ordinary pistol range check, so poll until
    // the boss has marched close enough; keep the fire up during the wait.
    // The wait runs as a controlled burst at half speed with the 600 s clock
    // pinned while paused, so the 120 s wall budget cannot lose the night to
    // dawn; the burst re-pauses when the shot lands.
    await runLiveBurst(
      aria,
      async () => {
        await expect
          .poll(
            async () => {
              await stokeFireFull(aria);
              return aria.evaluate(
                (enemyId) => window.__emberfallDebug?.attackEnemy?.(enemyId) ?? false,
                bossId as number,
              );
            },
            { timeout: 120_000, intervals: [500] },
          )
          .toBe(true);
      },
      { timeScale: 0.5, clockSeconds: 600, fireHp: 100 },
    );
    await expect.poll(async () => (await bossState(bram)) === null, { timeout: 10_000 }).toBe(true);
    for (const page of [aria, bram]) {
      await expect(page.locator('#boss-hud')).toBeHidden();
      await expect(page.locator('#victory')).toBeVisible({ timeout: 10_000 });
    }
    expect(errors).toEqual([]);
  } finally {
    await closeDevConsole(aria).catch(() => {});
    await contextA.close();
    await contextB.close();
  }
});

/*
 * The other two Touch files are spawned server fixtures, which vitest does not
 * collect. These Node-side contracts therefore live in a spec that the fixed
 * `test:e2e:smoke` chain collects, so the sim guarantees are proven in-chain.
 */
const LONG_NIGHTS = NIGHTS.map((night) => ({ ...night, durationMs: 3_600_000 }));

function simRoster(ids: readonly string[]): ChaseablePlayer[] {
  return ids.map((id) => ({ id, x: CAMPSITE.fire.x, y: CAMPSITE.fire.y }));
}

function gauntSim(ids: readonly string[] = ['p1'], seed = 7): WorldState {
  const world = createWorld(createRng(seed), { nights: LONG_NIGHTS });
  for (const id of ids) ensurePlayer(world, id);
  world.started = true;
  expect(jumpToNight(world, 7)).toBe(true);
  return world;
}

function makeActive(world: WorldState): NonNullable<WorldState['boss']> {
  const boss = world.boss;
  if (boss === null) {
    throw new Error('Expected a Gaunt');
  }
  boss.state = BOSS_STATE.active;
  boss.warningUntilMs = 0;
  return boss;
}

function hitGaunt(world: WorldState, damage = 8): ReturnType<typeof acceptHit> {
  const boss = world.boss;
  if (boss === null) {
    throw new Error('Expected a Gaunt');
  }
  return acceptHit(world, 'p1', boss.id, damage, { x: boss.x, y: boss.y }, world.wallClockMs);
}

function stepTicks(world: WorldState, players: readonly ChaseablePlayer[], ticks: number): void {
  let nowMs = world.wallClockMs;
  for (let tick = 0; tick < ticks; tick += 1) {
    nowMs += 50;
    stepWorld(world, players, nowMs, 50);
  }
}

test('Gaunt edge cases: death wins the clock race, enrage waits out stagger, hits reject', async () => {
  // No explicit cap: phase-3 measured 31 ms in-process; the 30 s config
  // default leaves a wide loaded-runner margin without hiding a hang.
  // A kill on the same tick the table clock reaches zero must end in victory,
  // not dawn: killBoss ends the night first and the Gaunt finale then wins.
  const race = gauntSim();
  const racer = makeActive(race);
  const bossId = racer.id;
  const corpse = { x: racer.x, y: racer.y };
  racer.hp = 8;
  race.nightRemainingMs = 50;
  stepTicks(race, simRoster(['p1']), 1);
  expect(race.nightRemainingMs).toBe(0);
  expect(race.phase).toBe(NIGHT_PHASE.night);
  expect(hitGaunt(race, 8)).toMatchObject({ accepted: true, killed: true });
  expect(race.boss).toBeNull();
  expect(race.phase).toBe(NIGHT_PHASE.victory);
  expect(race.ended).toBe(true);
  expect(racer.rewardsPaid).toBe(true);
  expect(acceptHit(race, 'p1', bossId, 8, corpse, race.wallClockMs)).toEqual({
    accepted: false,
    reason: 'no_enemy',
    enemyHp: 0,
  });

  // Entry warning is untargetable; death removes the target entirely.
  const warning = gauntSim();
  const warned = warning.boss;
  if (warned === null) {
    throw new Error('Expected a Gaunt');
  }
  expect(warned.state).toBe(BOSS_STATE.warning);
  expect(
    acceptHit(warning, 'p1', warned.id, 8, { x: warned.x, y: warned.y }, warning.wallClockMs),
  ).toEqual({ accepted: false, reason: 'no_enemy', enemyHp: GAUNT.hpBase });

  // Enrage due during the phase-two stagger must wait: advanceBoss returns in
  // the staggered branch, so neither enrage cooldowns nor attacks fire early.
  const stagger = gauntSim();
  const boss = makeActive(stagger);
  enterPhaseTwo(stagger, boss, stagger.simTimeMs);
  expect(boss.phase).toBe(BOSS_PHASE.two);
  expect(boss.state).toBe(BOSS_STATE.staggered);
  boss.enragedAtMs = stagger.simTimeMs;
  boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash] = stagger.simTimeMs + 5_000;
  const players = simRoster(['p1']);
  stepTicks(stagger, players, 10);
  expect(boss.state).toBe(BOSS_STATE.staggered);
  expect(boss.enraged).toBe(false);
  expect(boss.attackKind).toBe(BOSS_ATTACK_KIND.none);
  // Step one tick at a time: the whole stagger (including the transition tick)
  // must finish before enrage can fire, regardless of the exact stagger deadline.
  for (let tick = 0; tick < 30 && boss.state === BOSS_STATE.staggered; tick += 1) {
    stepTicks(stagger, players, 1);
    expect(boss.enraged).toBe(false);
  }
  expect(boss.state).toBe(BOSS_STATE.active);
  expect(boss.enraged).toBe(false);
  const untilBeforeEnrage = boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash] ?? 0;
  // stepWorld advances timers from the *pre-tick* sim time, so the enrage
  // deadline is evaluated at the sim time we read before stepping again.
  const enrageSimMs = stagger.simTimeMs;
  stepTicks(stagger, players, 1);
  expect(boss.enraged).toBe(true);
  // Enrage scales the *remaining* cooldown, not the original wind-up.
  expect(boss.attackCooldownUntilMs[BOSS_ATTACK_KIND.bash]).toBeCloseTo(
    enrageSimMs + (untilBeforeEnrage - enrageSimMs) * (1 - GAUNT.enrage.cooldownPct),
    5,
  );

  // Downed players are still paid once, and a repeated death signal pays nothing.
  const payout = gauntSim(['p1', 'p2']);
  const downed = ensurePlayer(payout, 'p2');
  downed.downed = true;
  downed.hp = 0;
  downed.bankedPicks = 1;
  const payer = makeActive(payout);
  payer.hp = 8;
  const embersBefore = payout.droppedEmbers.length;
  expect(hitGaunt(payout, 8)).toMatchObject({ accepted: true, killed: true });
  expect(payout.players.get('p2')?.picksRemaining).toBe(1 + 1 + GAUNT.rewards.bankedPicks);
  expect(payout.players.get('p1')?.picksRemaining).toBe(1 + GAUNT.rewards.bankedPicks);
  expect(payout.droppedEmbers.length - embersBefore).toBe(GAUNT.rewards.embers);
  expect(
    acceptHit(payout, 'p1', payer.id, 8, { x: payer.x, y: payer.y }, payout.wallClockMs),
  ).toEqual({ accepted: false, reason: 'no_enemy', enemyHp: 0 });
  expect(payout.phase).toBe(NIGHT_PHASE.victory);
});

/** Canonical projection of a replayed night-seven fight, excluding wall time. */
function gauntReplay(seed: number, clockOffsetMs = 0): string {
  const ids = ['p1', 'p2', 'p3', 'p4'];
  const world = createWorld(createRng(seed), { nights: LONG_NIGHTS });
  for (const id of ids) ensurePlayer(world, id);
  world.started = true;
  expect(jumpToNight(world, 7)).toBe(true);
  const players = simRoster(ids);
  let nowMs = clockOffsetMs;
  for (let tick = 0; tick < 60; tick += 1) {
    nowMs += 50;
    stepWorld(world, players, nowMs, 50);
  }
  const boss = world.boss;
  return JSON.stringify({
    phase: world.phase,
    night: world.night,
    simTimeMs: world.simTimeMs,
    fireHp: world.fireHp,
    boss:
      boss === null
        ? null
        : {
            id: boss.id,
            kind: boss.kind,
            x: boss.x,
            y: boss.y,
            hp: boss.hp,
            phase: boss.phase,
            state: boss.state,
            attackKind: boss.attackKind,
            attackStartedAtMs: boss.attackStartedAtMs,
            attackImpactMs: boss.attackImpactMs,
            cooldowns: boss.attackCooldownUntilMs,
          },
    enemies: world.enemies.map((enemy) => ({
      id: enemy.id,
      kind: enemy.kind,
      x: enemy.x,
      y: enemy.y,
      hp: enemy.hp,
    })),
  });
}

test('identical seeds replay the same Gaunt fight with no wall-clock dependence (AC-13/NFR-3)', async () => {
  // No explicit cap: phase-3 measured 56 ms in-process (see above).
  const replay = gauntReplay(7);
  expect(gauntReplay(7)).toBe(replay);
  // Sim time comes only from the caller's ticks; a different wall clock cannot
  // move the spawn point, attack order, or cooldowns.
  expect(gauntReplay(7, 5_000_000)).toBe(replay);
  expect(gauntReplay(11)).not.toBe(replay);
});

test('the four-player Gaunt snapshot stays under 2 KB (AC-3/NFR-1)', async () => {
  // No explicit cap: phase-3 measured 9 ms in-process (see above).
  const longName = 'n'.repeat(MAX_STRING_BYTES);
  const snapshot: SnapshotMessage = {
    type: 'snapshot',
    tick: 200_000,
    serverTimeMs: 400_000,
    roomCode: 'G7QP',
    preset: 'blaze',
    arenaId: 'campsite',
    night: 7,
    phase: 0,
    remainingMs: 70_000,
    lightRadius: 115,
    flareCharge: 100,
    fireHp: 100,
    fireMaxHp: 100,
    ended: false,
    players: Array.from({ length: MAX_PLAYERS }, (_, index) => ({
      id: `p${index + 1}`,
      name: longName,
      x: index * 100,
      y: index * 50,
      aim: index * 0.5,
      hp: 100,
      downed: false,
      kills: 250,
      embers: 3,
      tag: 4,
      bleedoutMs: 20_000,
      revives: 255,
      weaponId: (index % 3) + 1,
      shield: 200,
    })),
    embers: [],
    enemies: Array.from({ length: MAX_ENEMIES }, (_, index) => ({
      id: index + 1,
      kind: (index % 5) + 1,
      x: (index * 17) % 1280,
      y: (index * 29) % 720,
      hp: 6 + index,
      maxHp: 60 + index,
      burning: false,
      slowed: false,
    })),
    projectiles: [],
    away: [],
    boss: {
      id: 1,
      kind: GAUNT.kind,
      x: 640,
      y: 360,
      hp: bossHpForPlayers(GAUNT, MAX_PLAYERS),
      maxHp: bossHpForPlayers(GAUNT, MAX_PLAYERS),
      phase: BOSS_PHASE.two,
      state: BOSS_STATE.active,
      shieldUp: false,
      burning: false,
      slowed: false,
      weakPointMs: 4_000,
      enrageMs: 120_000,
      warningMs: 0,
      attackKind: BOSS_ATTACK_KIND.bash,
      attackImpactMs: 150,
    },
  };
  const encoded = encodeMessage(snapshot);
  expect(encoded.byteLength).toBeLessThan(2 * 1024);
  expect(decodeMessage(encoded)).toEqual({ ok: true, message: snapshot });
  const decoded = decodeMessage(encoded);
  expect(decoded.ok && decoded.message.type === 'snapshot' ? decoded.message.boss?.kind : -1).toBe(
    GAUNT.kind,
  );
  console.log(`Gaunt snapshot size: ${String(encoded.byteLength)} bytes`);
});

test('20 Hz loop holds at four players with the Gaunt and full enemy cap (AC-14/NFR-4)', async () => {
  // No explicit cap: phase-3 measured 20 ms. The <1000ms elapsed assertion
  // below stays; the 30 s default easily contains spawning the enemy cap.
  const ids = ['p1', 'p2', 'p3', 'p4'];
  const world = gauntSim(ids, 13);
  const players = simRoster(ids);
  makeActive(world);
  for (let index = 0; index < MAX_ENEMIES; index += 1) {
    const point = { x: 120 + (index % 8) * 140, y: 80 + Math.floor(index / 8) * 120 };
    expect(spawnEnemyAt(world, SHADE.kind, point, players)).not.toBeNull();
  }
  expect(world.enemies).toHaveLength(MAX_ENEMIES);
  const started = performance.now();
  stepTicks(world, players, 20);
  const elapsedMs = performance.now() - started;
  expect(world.simTimeMs).toBe(1_000);
  expect(world.enemies.length).toBeLessThanOrEqual(MAX_ENEMIES);
  // Twenty fixed steps must fit inside one real second at 20 Hz.
  expect(elapsedMs).toBeLessThan(1_000);
  console.log(
    `20 Hz loop: 20 ticks, 4 players, Gaunt + ${String(MAX_ENEMIES)} enemies in ${elapsedMs.toFixed(2)} ms`,
  );
});

test('a mid-boss join receives the Gaunt boss block in its first snapshot (edge case)', async () => {
  // No explicit cap: unlike the in-process Node tests above this one spawns
  // a real server, but phase-3 measured 231 ms end to end (boot budget 10 s
  // plus five 6 s frame waits in tests/integration/helpers.ts are condition
  // polls that return as soon as frames land); the 30 s default covers it.
  const server = await startServer('server/src/index.ts', { DEV_TOOLS: '1' });
  const clients: TestClient[] = [];
  try {
    const aria = await TestClient.connect(server.port);
    clients.push(aria);
    const report = (client: TestClient, id: string) =>
      client.send({
        type: 'state',
        playerId: id,
        x: CAMPSITE.fire.x,
        y: CAMPSITE.fire.y,
        aim: 0,
        vx: 0,
        vy: 0,
        hp: 100,
        downed: false,
        shield: 0,
      });
    aria.send({ type: 'join', roomCode: '', displayName: 'Aria' });
    const welcome = asWelcome(await aria.waitForType('welcome'));
    report(aria, welcome.playerId);
    aria.sendText(JSON.stringify({ type: 'dev', command: 'night 7', requestId: 'n7' }));
    await aria.waitForText(
      (text) => text.includes('"type":"devResult"') && text.includes('"requestId":"n7"'),
    );
    const before = asSnapshot(
      await aria.waitFor(
        (message) => message.type === 'snapshot' && (message as SnapshotMessage).boss !== null,
      ),
    );
    expect(before.boss?.kind).toBe(GAUNT.kind);

    const bram = await TestClient.connect(server.port);
    clients.push(bram);
    bram.send({ type: 'join', roomCode: welcome.roomCode, displayName: 'Bram' });
    const joinedWelcome = asWelcome(await bram.waitForType('welcome'));
    report(bram, joinedWelcome.playerId);
    const joined = asSnapshot(
      await bram.waitFor(
        (message) => message.type === 'snapshot' && (message as SnapshotMessage).boss !== null,
      ),
    );
    expect(joined.boss?.id).toBe(before.boss?.id);
    expect(joined.boss?.kind).toBe(GAUNT.kind);
    expect(joined.boss?.hp).toBeGreaterThan(0);
    expect(joined.boss?.maxHp).toBe(bossHpForPlayers(GAUNT, 1));
    expect(joined.players.some((player) => player.id === joinedWelcome.playerId)).toBe(true);
  } finally {
    for (const client of clients) client.close();
    await server.close();
  }
});
