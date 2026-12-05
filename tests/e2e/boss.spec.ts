import { expect, test, type Page } from '@playwright/test';

import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  decodeMessage,
  type HitResultMessage,
} from '@emberfall/shared';
import { CAMPSITE } from '@emberfall/content';

import { closeDevConsole, createDevRoom, joinDevRoom, runDevCommand } from './dev-fixtures';

interface BossDevState {
  readonly id: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: number;
  readonly state: number;
  readonly shieldUp: boolean;
  readonly weakPointMs: number;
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
 * AC-15/AC-17: two real browsers watch the Warden fight through the real HUD and
 * `/ws`. The client's debug attack path sends the same validated `shot`/`hit`
 * frames as ordinary fire; the server still owns the verdict, HP, shield
 * rejection, death, and night end.
 */
test('two clients see the night-five Warden warning, shield, weak point, and death', async ({
  browser,
}) => {
  test.setTimeout(240_000);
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
          const decoded = decodeMessage(
            typeof payload === 'string' ? new TextEncoder().encode(payload) : payload,
          );
          if (decoded.ok && decoded.message.type === 'hitResult') {
            hitResults.push(decoded.message);
          }
        });
      });
    }

    // Warm both browsers first so the room is not running alone while the second
    // page cold-loads, then keep both avatars up for the whole scripted fight.
    await Promise.all([aria.goto('/?dev=1'), bram.goto('/?dev=1')]);

    const code = await createDevRoom(aria, 'Aria', false);
    await joinDevRoom(bram, 'Bram', code, false);

    for (const page of [aria, bram]) {
      await expect
        .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 5000 })
        .toBe(true);
      await page.evaluate(() => window.__emberfallDebug?.invulnerable());
    }

    /** Fires one shot through the client's attack path and waits for its verdict. */
    async function shootBoss(): Promise<HitResultMessage> {
      const boss = await liveBoss(aria);
      const before = hitResults.length;
      const sent = await aria.evaluate(
        (id) => window.__emberfallDebug?.attackEnemy?.(id) ?? false,
        boss.id,
      );
      expect(sent).toBe(true);
      await expect.poll(() => hitResults.length > before, { timeout: 5000 }).toBe(true);
      const result = hitResults[hitResults.length - 1];
      if (result === undefined) {
        throw new Error('no hit verdict for the client attack');
      }
      return result;
    }

    // Freeze the sim before the entry so the one-second warning cannot expire
    // while the second client is still rendering its first snapshot.
    await runDevCommand(aria, 'pause on', 'Paused.');
    await runDevCommand(aria, 'boss warden', 'Warden spawned.');
    // jumpToNight may reset the pause, so freeze the one-second warning again.
    await runDevCommand(aria, 'pause on', 'Paused.');
    // jumpToNight resets the clock, so pin it after the boss has entered.
    await runDevCommand(aria, 'clock 600', 'Clock set to 600000 ms.');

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

    await dev(aria, 'pause off');
    // Half speed doubles the real-time window before the Warden reaches its
    // standoff and starts an attack, which buys a slow runner several samples.
    await dev(aria, 'timescale 0.5');
    await expect
      .poll(async () => (await bossState(bram))?.state, { timeout: 10000 })
      .toBe(BOSS_STATE.active);

    // Let the Warden march into the fire light. The player spawns on the fire,
    // which is always the Warden's front arc, so the client's own range check
    // stays valid without a server teleport. Freeze it well short of the
    // standoff (and before its own attack cycle), raise the wall, slow the
    // wind-up, then freeze again inside the block window; the 50% wall march
    // cannot pass the fire.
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
    await dev(aria, 'pause on');
    await runDevCommand(aria, 'boss attack wall', 'Warden wall attack started.');
    // Slow first, then run: unpausing before the timescale lands would burn
    // wall-clock seconds of a one-timescale wind-up on a slow runner.
    await dev(aria, 'timescale 0.25');
    await dev(aria, 'pause off');
    // A fixed pause point beats polling the dev console: each state read is a
    // WebSocket round trip through a busy renderer, and on a slow runner the
    // 3.3-second wall can expire between samples. At quarter speed 1.5 s of
    // wall clock is 375 ms of sim, inside the 300 ms wind-up..3.3 s window.
    await aria.waitForTimeout(1500);
    await dev(aria, 'pause on');
    await dev(aria, 'timescale 1');

    const beforeWall = await liveBoss(aria);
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
