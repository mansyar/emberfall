import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BOSS_ATTACK_KIND,
  BOSS_PHASE,
  BOSS_STATE,
  type BossAttackMessage,
  type SnapshotMessage,
} from '@emberfall/shared';
import { TestClient, asError, startServer } from './helpers.ts';
import {
  startDevConsoleHarness,
  stopDevConsoleHarness,
  connect,
  join,
  dev,
  snapshotMatching,
} from './dev-console-fixtures.ts';

beforeEach(async () => {
  await startDevConsoleHarness();
});

afterEach(async () => {
  await stopDevConsoleHarness();
});

describe('boss dev verbs (AC-15, FR-17)', () => {
  async function spawnWarden(): Promise<TestClient> {
    const joined = await join('Ada');
    const spawned = await dev(joined.client, 'boss warden', 'spawn');
    expect(spawned.ok).toBe(true);
    expect(spawned.output).toBe('Warden spawned.');
    expect(spawned.data?.night).toBe(5);
    return joined.client;
  }

  function activeBoss(client: TestClient): Promise<SnapshotMessage> {
    return snapshotMatching(client, (snapshot) => snapshot.boss?.state === BOSS_STATE.active, 3000);
  }

  async function readyBoss(client: TestClient): Promise<void> {
    const reset = await dev(client, 'boss phase 1', 'ready');
    expect(reset.ok).toBe(true);
    await snapshotMatching(
      client,
      (snapshot) =>
        snapshot.boss?.state === BOSS_STATE.active &&
        snapshot.boss?.phase === BOSS_PHASE.one &&
        snapshot.boss?.shieldUp === true &&
        snapshot.boss?.attackKind === BOSS_ATTACK_KIND.none &&
        snapshot.boss?.hp === snapshot.boss?.maxHp,
      3000,
    );
  }

  function attackEvent(client: TestClient, kind: number): Promise<BossAttackMessage> {
    return client
      .waitFor(
        (message) =>
          message.type === 'bossAttack' && (message as BossAttackMessage).attackKind === kind,
        3000,
      )
      .then((message) => message as BossAttackMessage)
      .catch(() => {
        throw new Error(`Timed out waiting for boss attack kind ${kind}`);
      });
  }

  it('spawns the Warden on night 5 with a warning before it activates', async () => {
    const client = await spawnWarden();

    const warning = await snapshotMatching(
      client,
      (snapshot) =>
        snapshot.night === 5 &&
        snapshot.boss !== null &&
        snapshot.boss.state === BOSS_STATE.warning,
      3000,
    );
    expect(warning.boss?.phase).toBe(BOSS_PHASE.one);
    expect(warning.boss?.shieldUp).toBe(true);
    expect(warning.boss?.hp).toBe(warning.boss?.maxHp);
    expect(warning.boss?.warningMs).toBeGreaterThan(0);

    const state = await dev(client, 'state', 'state');
    expect(state.data?.night).toBe(5);
    expect(state.data?.boss?.hp).toBe(warning.boss?.hp);
    expect(state.data?.boss?.shieldUp).toBe(true);
    expect(state.data?.boss?.phase).toBe(BOSS_PHASE.one);

    const active = await activeBoss(client);
    expect(active.boss?.state).toBe(BOSS_STATE.active);
  });

  it('rejects the Gaunt and malformed boss arguments', async () => {
    const client = await spawnWarden();

    const gaunt = await dev(client, 'boss gaunt', 'gaunt');
    expect(gaunt.ok).toBe(false);
    expect(gaunt.error).toBe('unsupported');
    expect(gaunt.message).toBe('The Gaunt arrives in RM-5.');

    const usage = await dev(client, 'boss', 'usage');
    expect(usage.error).toBe('invalid_args');
    expect(usage.message).toBe(
      'Usage: boss <warden|hp <n>|phase <1|2>|attack <bash|wall|slam|summon>|weakpoint <on|off>>.',
    );

    const help = await dev(client, 'help', 'help');
    const commands = help.data?.commands as Array<{ verb: string; usage: string; summary: string }>;
    const entry = commands.find((command) => command.verb === 'boss');
    expect(entry?.usage).toContain('boss <warden|hp|phase|attack|weakpoint>');
    expect(entry?.summary).not.toContain('M2');
  });

  it('sets boss HP, clamps it, and lets the sim apply the phase threshold', async () => {
    const client = await spawnWarden();
    await activeBoss(client);

    const wounded = await dev(client, 'boss hp 1200', 'hp');
    expect(wounded.ok).toBe(true);
    expect(wounded.data?.hp).toBe(1200);
    expect(await snapshotMatching(client, (snapshot) => snapshot.boss?.hp === 1200)).toBeDefined();

    const clamped = await dev(client, 'boss hp 5000', 'clamp');
    expect(clamped.ok).toBe(true);
    expect(clamped.data?.hp).toBe(1600);
    expect(await snapshotMatching(client, (snapshot) => snapshot.boss?.hp === 1600)).toBeDefined();

    expect((await dev(client, 'boss hp 0', 'zero')).error).toBe('invalid_args');
    expect((await dev(client, 'boss hp 99999', 'tooBig')).error).toBe('invalid_args');
    expect((await dev(client, 'boss hp nope', 'bad')).error).toBe('invalid_args');

    await readyBoss(client);
    await dev(client, 'boss hp 900', 'threshold');
    const phaseTwo = await snapshotMatching(
      client,
      (snapshot) => snapshot.boss?.phase === BOSS_PHASE.two,
      3000,
    );
    expect(phaseTwo.boss?.shieldUp).toBe(false);
    expect(phaseTwo.boss?.weakPointMs).toBeGreaterThan(0);
  });

  it('enters and resets phase two with the stagger, shield, and weak point', async () => {
    const client = await spawnWarden();
    await activeBoss(client);

    const second = await dev(client, 'boss phase 2', 'phase2');
    expect(second.ok).toBe(true);
    expect(second.data?.boss?.phase).toBe(BOSS_PHASE.two);
    expect(second.data?.boss?.shieldUp).toBe(false);
    expect(second.data?.boss?.weakPointMs).toBeGreaterThan(0);

    const staggered = await snapshotMatching(
      client,
      (snapshot) => snapshot.boss?.state === BOSS_STATE.staggered,
      3000,
    );
    expect(staggered.boss?.phase).toBe(BOSS_PHASE.two);
    expect(staggered.boss?.shieldUp).toBe(false);
    expect(staggered.boss?.weakPointMs).toBeGreaterThan(0);

    const first = await dev(client, 'boss phase 1', 'phase1');
    expect(first.ok).toBe(true);
    const replay = await snapshotMatching(
      client,
      (snapshot) =>
        snapshot.boss?.phase === BOSS_PHASE.one &&
        snapshot.boss?.shieldUp === true &&
        snapshot.boss?.state === BOSS_STATE.active,
      3000,
    );
    expect(replay.boss?.hp).toBe(replay.boss?.maxHp);
    expect(replay.boss?.weakPointMs).toBe(0);
    expect((await dev(client, 'boss phase 3', 'bad')).error).toBe('invalid_args');
  });

  it('forces each attack through the real attack seam and respects its gates', async () => {
    const client = await spawnWarden();
    await activeBoss(client);

    const wall = await dev(client, 'boss attack wall', 'wall');
    expect(wall.ok).toBe(true);
    expect((await attackEvent(client, BOSS_ATTACK_KIND.wall)).attackId).toBeGreaterThan(0);
    const wallSnapshot = await snapshotMatching(
      client,
      (snapshot) => snapshot.boss?.attackKind === BOSS_ATTACK_KIND.wall,
    );
    expect(wallSnapshot.boss?.attackKind).toBe(BOSS_ATTACK_KIND.wall);

    const inFlight = await dev(client, 'boss attack bash', 'inflight');
    expect(inFlight.ok).toBe(false);
    expect(inFlight.error).toBe('invalid_phase');

    await readyBoss(client);
    const earlySlam = await dev(client, 'boss attack slam', 'earlySlam');
    expect(earlySlam.ok).toBe(false);
    expect(earlySlam.error).toBe('invalid_phase');

    const phase = await dev(client, 'boss phase 2', 'phase2');
    expect(phase.ok).toBe(true);
    await activeBoss(client);
    const slam = await dev(client, 'boss attack slam', 'slam');
    expect(slam.ok).toBe(true);
    expect((await attackEvent(client, BOSS_ATTACK_KIND.slam)).attackId).toBeGreaterThan(0);

    await readyBoss(client);
    const bash = await dev(client, 'boss attack bash', 'bash');
    expect(bash.ok).toBe(true);
    expect((await attackEvent(client, BOSS_ATTACK_KIND.bash)).attackId).toBeGreaterThan(0);

    await readyBoss(client);
    const summon = await dev(client, 'boss attack summon', 'summon');
    expect(summon.ok).toBe(true);
    expect((await attackEvent(client, BOSS_ATTACK_KIND.summon)).attackId).toBeGreaterThan(0);

    expect((await dev(client, 'boss attack fish', 'bad')).error).toBe('invalid_args');
  });

  it('opens and closes the weak point', async () => {
    const client = await spawnWarden();
    await activeBoss(client);

    const on = await dev(client, 'boss weakpoint on', 'on');
    expect(on.ok).toBe(true);
    expect(on.data?.boss?.weakPointMs).toBeGreaterThan(0);
    expect(
      (await snapshotMatching(client, (snapshot) => (snapshot.boss?.weakPointMs ?? 0) > 0)).boss
        ?.weakPointMs,
    ).toBeGreaterThan(0);

    const off = await dev(client, 'boss weakpoint off', 'off');
    expect(off.ok).toBe(true);
    expect(off.data?.boss?.weakPointMs).toBe(0);
    expect(
      await snapshotMatching(client, (snapshot) => snapshot.boss?.weakPointMs === 0),
    ).toBeDefined();
    expect((await dev(client, 'boss weakpoint maybe', 'bad')).error).toBe('invalid_args');
  });

  it('refuses the Warden after the run ends', async () => {
    const joined = await join('Ada');
    await dev(joined.client, 'night 10', 'night10');
    await dev(joined.client, 'phase dawn', 'dawn');
    await dev(joined.client, 'phase night', 'end');

    const ended = await dev(joined.client, 'boss warden', 'ended');
    expect(ended.ok).toBe(false);
    expect(ended.error).toBe('invalid_phase');
    expect(ended.message).toBe('The run has ended.');
  });

  it('refuses boss dev commands in production', async () => {
    const production = await startServer('server/src/index.ts', { DEV_TOOLS: '' });
    try {
      const client = await connect(production);
      client.sendText(JSON.stringify({ type: 'dev', command: 'boss warden', requestId: 'gate' }));

      const error = asError(await client.waitForType('error'));
      expect(error.code).toBe('protocol_error');
      expect(error.message).toBe('Frames must be binary.');
      await expect(client.waitForText(() => true, 300)).rejects.toThrow('Timed out');
    } finally {
      await production.close();
    }
  });
});
