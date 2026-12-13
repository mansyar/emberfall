import { expect, type Page } from '@playwright/test';

export interface DevJoinOptions {
  readonly invulnerable?: boolean;
  readonly pause?: boolean;
}

/** Toggles the server simulation pause via the dev console. */
export async function setPaused(page: Page, paused: boolean): Promise<void> {
  const mode = paused ? 'on' : 'off';
  const result = await page.evaluate((cmd) => window.__emberfallDebug?.dev?.(cmd), `pause ${mode}`);
  expect(result?.ok, result?.error ?? `pause ${mode} was rejected`).toBe(true);
}

/**
 * Runs the reply check for a dev verb and returns its result frame. Converted
 * clock/pause segments go through here instead of a per-spec `dev()` helper,
 * so the ok-check exists in exactly one place (containers are 1:1 with the
 * host).
 */
export interface DevResult {
  readonly ok?: boolean;
  readonly output?: string;
  readonly error?: string;
  readonly data?: unknown;
}

export async function devVerb(page: Page, command: string): Promise<DevResult> {
  const result = await page.evaluate((text) => window.__emberfallDebug?.dev?.(text), command);
  expect(result?.ok, result?.error ?? `dev command "${command}" was rejected`).toBe(true);
  return result as DevResult;
}

/**
 * Idempotent dev-verb issuance for arming/pinning verbs: the client's dev
 * round-trip has a fixed 5 s ack window, which a starved page main thread
 * (software rendering on a loaded runner) can exceed even though the verb
 * itself is fine — chapel investigation, run 49060017675 follow-up repro:
 * `invuln on` timed out in the rearm handshake at 2-core local pressure.
 * Re-issue until accepted (sentinel return: a throwing poll callback aborts
 * expect.poll immediately under this Playwright version).
 */
async function devVerbRetrying(page: Page, command: string, timeoutMs = 60_000): Promise<void> {
  await expect
    .poll(
      async () => {
        try {
          await devVerb(page, command);
          return true;
        } catch {
          return false;
        }
      },
      { timeout: timeoutMs, intervals: [250] },
    )
    .toBe(true);
}

/** The server `state` readback fields the clock-control helpers assert on. */
export interface ServerDevState {
  readonly paused?: boolean;
  readonly timeScale?: number;
  readonly phase?: number | string;
  readonly remainingMs?: number;
  readonly ended?: boolean;
  readonly fireHp?: number;
  readonly fireMaxHp?: number;
  readonly players?: readonly { readonly invulnerable?: boolean; readonly name?: string }[];
  readonly boss?: unknown;
  readonly [key: string]: unknown;
}

/**
 * Tolerant read of the server `state` frame data. Returns null instead of
 * throwing so polls can render a diagnostic string; confirmed paths assert on
 * the returned state, never on a null read.
 */
export async function readServerDevState(page: Page): Promise<ServerDevState | null> {
  const result = await page.evaluate(async () => {
    try {
      return await window.__emberfallDebug?.dev?.('state');
    } catch {
      return null;
    }
  });
  if (result?.ok !== true) return null;
  return (result.data ?? null) as ServerDevState | null;
}

export interface ConfirmPausedOptions {
  readonly timeoutMs?: number;
  readonly timeScale?: number;
  readonly invulnerablePlayerCount?: number;
}

/**
 * Confirms the room is paused on the SERVER dev `state` readback (the client
 * debug state carries no paused/invulnerable fields). The poll returns a
 * diagnostic string, so a timeout names the observed values, not a bare rung.
 */
export async function confirmServerPaused(
  page: Page,
  options: ConfirmPausedOptions = {},
): Promise<ServerDevState> {
  await expect
    .poll(
      async (): Promise<boolean | string> => {
        const state = await readServerDevState(page);
        if (state?.paused !== true) {
          return `paused-confirm: paused=${String(state?.paused)} timeScale=${String(state?.timeScale)}`;
        }
        if (options.timeScale !== undefined && state.timeScale !== options.timeScale) {
          return `paused-confirm: timeScale=${String(state.timeScale)} expected ${options.timeScale}`;
        }
        if (options.invulnerablePlayerCount !== undefined) {
          const armed = state.players?.filter((player) => player.invulnerable === true).length ?? 0;
          if (armed < options.invulnerablePlayerCount) {
            return `paused-confirm: server-invulnerable ${armed}/${options.invulnerablePlayerCount}`;
          }
        }
        return true;
      },
      { timeout: options.timeoutMs ?? 15_000 },
    )
    .toBe(true);
  const state = await readServerDevState(page);
  expect(state?.paused).toBe(true);
  return state as ServerDevState;
}

export interface ConfirmRunningOptions {
  readonly timeoutMs?: number;
  readonly timeScale?: number;
}

/** Confirms via server dev `state` that the room is running (optionally at a timescale). */
export async function confirmServerRunning(
  page: Page,
  options: ConfirmRunningOptions = {},
): Promise<ServerDevState> {
  await expect
    .poll(
      async (): Promise<boolean | string> => {
        const state = await readServerDevState(page);
        if (state?.paused !== false) {
          return `running-confirm: paused=${String(state?.paused)} timeScale=${String(state?.timeScale)}`;
        }
        if (options.timeScale !== undefined && state.timeScale !== options.timeScale) {
          return `running-confirm: timeScale=${String(state.timeScale)} expected ${options.timeScale}`;
        }
        return true;
      },
      { timeout: options.timeoutMs ?? 15_000 },
    )
    .toBe(true);
  const state = await readServerDevState(page);
  expect(state?.paused).toBe(false);
  return state as ServerDevState;
}

/**
 * Re-issues the idempotent pause verb until the server readback shows the
 * requested flag, inside one 15 s rung. A single `pause on` right after a
 * join can miss its 5 s client reply window on a contended runner (the old
 * `setLongClock` retry loop silently absorbed the same transient for
 * `clock`); retrying the verb — never the assertion — until the confirmed
 * state lands keeps the ordering guarantee without widening any budget.
 */
async function setPausedUntilConfirmed(
  page: Page,
  paused: boolean,
  timeoutMs: number,
): Promise<ServerDevState> {
  // Already in the desired state (the common burst-to-burst case): the
  // readback is the confirmation, no verb needed. One read replaces a
  // verb+read pair on contended runners.
  const preexisting = await readServerDevState(page);
  if (preexisting?.paused === paused) return preexisting;
  let lastState: ServerDevState | null = null;
  // Condition poll (P2.T1): each rung re-issues the idempotent verb and reads
  // the server state back; 250 ms is the poll cadence, `timeoutMs` the budget.
  await expect
    .poll(
      async (): Promise<boolean | string> => {
        try {
          await setPaused(page, paused);
        } catch {
          // A rejected verb (client reply window missed) is retried on the
          // next rung; the readback below is the only proof that counts.
        }
        lastState = await readServerDevState(page);
        if (lastState?.paused === paused) return true;
        return `paused-confirm: paused=${String(lastState?.paused)} target=${paused}`;
      },
      { timeout: timeoutMs, intervals: [250] },
    )
    .toBe(true);
  // Safe: the poll only passes on a rung where lastState.paused === paused.
  return lastState as unknown as ServerDevState;
}

/** Pauses the room and confirms it on the server readback before returning. */
export async function pauseConfirmed(
  page: Page,
  options: ConfirmPausedOptions = {},
): Promise<ServerDevState> {
  const state = await setPausedUntilConfirmed(page, true, options.timeoutMs ?? 15_000);
  // The retry loop already read back paused=true; only poll again when the
  // caller also asked for a timescale/invulnerability condition.
  if (options.timeScale === undefined && options.invulnerablePlayerCount === undefined) {
    return state;
  }
  return confirmServerPaused(page, options);
}

/**
 * Sets the timescale while the room is confirmed paused, so no sim time burns
 * at the old rate between the unpause and the timescale landing. The returned
 * state is confirmed paused at the new timescale.
 */
export async function setTimeScaleWhilePaused(
  page: Page,
  timeScale: number,
  options: ConfirmPausedOptions = {},
): Promise<ServerDevState> {
  const current = await readServerDevState(page);
  if (current?.paused === true && current.timeScale === timeScale) return current;
  await pauseConfirmed(page, options);
  await devVerb(page, `timescale ${timeScale}`);
  return confirmServerPaused(page, { ...options, timeScale });
}

/**
 * Unpauses and confirms running. When a timescale is given it is set while
 * paused first (see `setTimeScaleWhilePaused`), then the room is released.
 */
export async function unpauseConfirmed(
  page: Page,
  options: ConfirmRunningOptions = {},
): Promise<ServerDevState> {
  if (options.timeScale !== undefined) {
    await setTimeScaleWhilePaused(page, options.timeScale, { timeoutMs: options.timeoutMs });
  }
  const state = await setPausedUntilConfirmed(page, false, options.timeoutMs ?? 15_000);
  if (options.timeScale === undefined) return state;
  return confirmServerRunning(page, options);
}

export interface PinClockOptions {
  readonly seconds?: number;
  readonly fireHp?: number;
  readonly invulnerablePlayerCount?: number;
  readonly timeoutMs?: number;
}

/**
 * Pins the night clock (default the 3600 s maximum) and optionally the fire
 * while the room is confirmed paused, then re-confirms paused. `setLongClock`
 * may restart an ended run internally, which resets the pause, so the pause
 * is re-confirmed before the confirming readback.
 */
export async function pinClockWhilePaused(
  page: Page,
  options: PinClockOptions = {},
): Promise<ServerDevState> {
  const seconds = options.seconds ?? 3600;
  await pauseConfirmed(page, { timeoutMs: options.timeoutMs });
  // Skip the setters when the readback shows the pin already held (the
  // common burst-to-burst case): `setLongClock` is the most expensive verb
  // sequence in the harness and re-issuing it against an already-pinned
  // clock only adds contended round-trips. The final confirm below still
  // asserts paused (+ invulnerability when asked) on a fresh readback.
  const current = await readServerDevState(page);
  const clockPinned =
    current !== null &&
    current.ended !== true &&
    typeof current.remainingMs === 'number' &&
    current.remainingMs >= 0.9 * seconds * 1000;
  const firePinned =
    options.fireHp === undefined || (current !== null && current.fireHp === options.fireHp);
  if (!clockPinned || !firePinned) {
    if (!clockPinned) {
      await setLongClock(page, seconds);
      await pauseConfirmed(page, { timeoutMs: options.timeoutMs });
    }
    if (options.fireHp !== undefined && !firePinned) {
      await devVerbRetrying(page, `set fire - hp ${options.fireHp}`);
    }
  }
  return confirmServerPaused(page, {
    timeoutMs: options.timeoutMs,
    invulnerablePlayerCount: options.invulnerablePlayerCount,
  });
}

/** Pins the fire at full through the dev verb (shared by the arena probes). */
export async function stokeFireFull(page: Page): Promise<void> {
  await devVerbRetrying(page, 'set fire - hp 100');
}

/** Arms server-side invulnerability for the calling player through the dev verb. */
export async function armServerInvulnerable(page: Page): Promise<void> {
  await devVerbRetrying(page, 'invuln on');
}

export interface ArmInvulnerableOptions {
  readonly playerCount?: number;
  readonly timeoutMs?: number;
}

/**
 * Arms invulnerability on BOTH surfaces (client debug hook and server dev
 * verb) while the room is confirmed paused, then confirms the arming on the
 * server readback. Callers pass every joined page; `playerCount` defaults to
 * the page count.
 */
export async function armInvulnerableWhilePaused(
  controlPage: Page,
  pages: readonly Page[],
  options: ArmInvulnerableOptions = {},
): Promise<ServerDevState> {
  await pauseConfirmed(controlPage, { timeoutMs: options.timeoutMs });
  for (const page of pages) {
    await makeInvulnerable(page);
    await armServerInvulnerable(page);
  }
  return confirmServerPaused(controlPage, {
    timeoutMs: options.timeoutMs,
    invulnerablePlayerCount: options.playerCount ?? pages.length,
  });
}

export interface LiveBurstOptions {
  readonly timeScale?: number;
  readonly clockSeconds?: number;
  readonly fireHp?: number;
  readonly invulnerablePlayerCount?: number;
  readonly timeoutMs?: number;
  /** Leave the room running when the action finishes instead of re-pausing. */
  readonly leaveRunning?: boolean;
}

/**
 * Runs one live segment as a controlled burst: pin the clock/fire while
 * paused, set the timescale while paused, unpause (confirmed), run the
 * action, then re-pause (confirmed) — including when the action throws, so a
 * failing segment never leaves the room running into the next assertion.
 * Input held inside the action is real held input against a running room;
 * nothing here synthesises movement, so position assertions keep their
 * meaning. The client-owned avatar cannot be moved by the server `teleport`
 * verb (its local position is the reported one), so segments start from the
 * spawn position the probes already use.
 */
export async function runLiveBurst<T>(
  controlPage: Page,
  action: () => Promise<T>,
  options: LiveBurstOptions = {},
): Promise<T> {
  if (options.clockSeconds !== undefined || options.fireHp !== undefined) {
    await pinClockWhilePaused(controlPage, {
      seconds: options.clockSeconds,
      fireHp: options.fireHp,
      invulnerablePlayerCount: options.invulnerablePlayerCount,
      timeoutMs: options.timeoutMs,
    });
  } else {
    await pauseConfirmed(controlPage, {
      timeoutMs: options.timeoutMs,
      invulnerablePlayerCount: options.invulnerablePlayerCount,
    });
  }
  await unpauseConfirmed(controlPage, {
    timeScale: options.timeScale,
    timeoutMs: options.timeoutMs,
  });
  try {
    const result = await action();
    if (options.leaveRunning !== true) {
      await pauseConfirmed(controlPage, {
        timeoutMs: options.timeoutMs,
        invulnerablePlayerCount: options.invulnerablePlayerCount,
      });
    }
    return result;
  } catch (error) {
    if (options.leaveRunning !== true) {
      // Best-effort re-pause so the original failure is what propagates.
      await pauseConfirmed(controlPage, { timeoutMs: options.timeoutMs }).catch(() => undefined);
    }
    throw error;
  }
}

/**
 * Wall-clock allowance for ONE confirmed burst transition (pause-confirm,
 * timescale-while-paused confirm, or unpause-confirm). The helper confirm
 * rungs are 15 s, but local confirms land well inside 1 s; 5 s per transition
 * is the stepped-budget allowance recorded in the Phase 3 evidence, not a
 * measured-to-pass stretch.
 */
export const STEPPED_TRANSITION_ALLOWANCE_MS = 5_000;

/**
 * Wall-clock allowance for one snapshot/DOM delivery after the sim condition
 * lands (server tick -> binary snapshot -> client paint/DOM assert).
 */
export const STEPPED_DELIVERY_ALLOWANCE_MS = 5_000;

/**
 * Wall-clock timeout for a stepped-clock poll, derived from sim math:
 * `ceil(simMs / timeScale)` is the wall time the sim needs to advance `simMs`
 * at the burst timescale, plus three confirmed transitions (pause, unpause,
 * re-pause) and one snapshot/DOM delivery allowance. Callers pass the sim
 * budget they actually rely on (see `runSteppedBurst`), so every stepped poll
 * timeout in the lifetime specs is this formula — never a copied wall stretch.
 */
export function steppedTimeoutMs(simMs: number, timeScale: number): number {
  if (!Number.isFinite(simMs) || simMs <= 0) {
    throw new Error(`steppedTimeoutMs: simMs must be positive, got ${simMs}`);
  }
  if (!Number.isFinite(timeScale) || timeScale < 0.25 || timeScale > 4) {
    throw new Error(`steppedTimeoutMs: timeScale must be in [0.25, 4], got ${timeScale}`);
  }
  const simWallMs = Math.ceil(simMs / timeScale);
  return simWallMs + 3 * STEPPED_TRANSITION_ALLOWANCE_MS + STEPPED_DELIVERY_ALLOWANCE_MS;
}

export interface SteppedBurstOptions extends LiveBurstOptions {
  /**
   * Sim milliseconds the burst is budgeted to advance (`simMs / timeScale`
   * wall ms to reach the condition, before confirm/delivery allowances).
   * The caller polls with `steppedTimeoutMs(simMs, timeScale)`.
   */
  readonly simMs: number;
  /** Explicit burst timescale in the server's [0.25, 4] range. */
  readonly timeScale: number;
}

/**
 * Phase 3 stepped burst for LIFETIME assertions (bleedout/grace drains,
 * wipe -> run-ended): composition-identical to `runLiveBurst` (pin while
 * confirmed paused when clock/fire are given, timescale while paused,
 * confirmed unpause, confirmed re-pause unless `leaveRunning`), but the
 * timescale and sim budget are REQUIRED so the poll timeout at the call site
 * is derived by `steppedTimeoutMs(simMs, timeScale)` instead of wall-clock
 * waiting at timescale 1. No new server verb: the advance is ordinary sim
 * ticks at the burst timescale, so sim-clock proxies (remainingMs drop,
 * bleedoutMs drop, defeat tick) keep their meaning.
 */
export async function runSteppedBurst<T>(
  controlPage: Page,
  action: () => Promise<T>,
  options: SteppedBurstOptions,
): Promise<T> {
  // Validate the budget derivation up front (throws on out-of-range input).
  steppedTimeoutMs(options.simMs, options.timeScale);
  return runLiveBurst(controlPage, action, { ...options, timeScale: options.timeScale });
}

export interface RestartRearmOptions {
  readonly controlPage: Page;
  readonly pages: readonly Page[];
  readonly clockSeconds?: number;
  readonly fireHp?: number;
  readonly playerCount?: number;
  readonly timeoutMs?: number;
  readonly endedHiddenTimeoutMs?: number;
}

/**
 * The post-restart re-arm handshake (P2.T1.2), shared by every restart probe:
 * attempt an immediate pause, wait bounded for `#ended` to hide on every page
 * (surfacing the server dev readback when it never hides), then re-arm
 * invulnerability on both surfaces while confirmed paused and re-pin the
 * clock/fire. `dev restart` / the binary restart both reset pause, timescale
 * and players, so nothing here assumes the pre-restart loopback state. Ends
 * confirmed paused; callers release it only through a burst.
 */
export async function rearmAfterRestartWhilePaused(
  options: RestartRearmOptions,
): Promise<ServerDevState> {
  const { controlPage, pages } = options;
  await setPaused(controlPage, true);
  try {
    await Promise.all(
      pages.map((page) =>
        expect(page.locator('#ended')).toBeHidden({
          timeout: options.endedHiddenTimeoutMs ?? 60_000,
        }),
      ),
    );
  } catch (error) {
    const state = await readServerDevState(controlPage);
    throw new Error(
      `restart re-arm handshake failed: '#ended' never hid on every page; server dev state=${JSON.stringify(state ?? null)}; original=${error instanceof Error ? error.message : String(error)}`,
    );
  }
  await armInvulnerableWhilePaused(controlPage, pages, {
    playerCount: options.playerCount,
    timeoutMs: options.timeoutMs,
  });
  if (options.clockSeconds !== undefined || options.fireHp !== undefined) {
    return pinClockWhilePaused(controlPage, {
      seconds: options.clockSeconds,
      fireHp: options.fireHp,
      invulnerablePlayerCount: options.playerCount ?? pages.length,
      timeoutMs: options.timeoutMs,
    });
  }
  return confirmServerPaused(controlPage, {
    timeoutMs: options.timeoutMs,
    invulnerablePlayerCount: options.playerCount ?? pages.length,
  });
}

/**
 * Dev-console E2E fixtures. They mirror `fixtures.ts` but open `/?dev=1`, which
 * installs the read-only debug hook and the backtick overlay together. The
 * smoke spec uses these too, because it needs the `clock` dev verb to keep a
 * slow runner inside night one.
 */
export async function createDevRoom(
  page: Page,
  name: string,
  navigate = true,
  options: DevJoinOptions = {},
): Promise<string> {
  if (navigate) await page.goto('/?dev=1');
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create room' }).click();
  if (options.invulnerable || options.pause) {
    await expect
      .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 15_000 })
      .toBe(true);
    if (options.invulnerable) {
      await page.evaluate(() => window.__emberfallDebug?.invulnerable());
    }
    if (options.pause) {
      await pauseConfirmed(page);
    }
  }
  await expect(page.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });

  const code = (await page.locator('#room-code-display').textContent())?.trim() ?? '';
  expect(code).toMatch(/^[A-Z2-9]{4}$/);
  return code;
}

/** Polls for the debug hook and arms contact-damage invulnerability for E2E. */
export async function makeInvulnerable(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 15_000 })
    .toBe(true);
  await page.evaluate(() => window.__emberfallDebug?.invulnerable());
}

/** Joins an existing room with the dev console enabled and waits for the playfield. */
export async function joinDevRoom(
  page: Page,
  name: string,
  code: string,
  navigate = true,
  options: DevJoinOptions = {},
): Promise<void> {
  if (navigate) await page.goto('/?dev=1');
  await page.getByLabel('Name').fill(name);
  await page.locator('#room-code').fill(code);
  await page.getByRole('button', { name: 'Join room' }).click();
  if (options.invulnerable) {
    await expect
      .poll(() => page.evaluate(() => Boolean(window.__emberfallDebug)), { timeout: 15_000 })
      .toBe(true);
    await page.evaluate(() => window.__emberfallDebug?.invulnerable());
  }
  if (options.pause) {
    // A second active join clears the room pause; re-pause (confirmed) when the
    // caller asked for a paused join so the window never burns sim time.
    await pauseConfirmed(page);
  }
  await expect(page.locator('.playfield-canvas')).toBeVisible({ timeout: 20_000 });
}

/**
 * Pins the room's clock after both clients have joined. The first state report
 * calls `startCombat`, which resets the night clock, so a pre-join `clock` is
 * overwritten. On a slow runner the night may already have ended, and `clock`
 * refuses an ended run; restart the room in place and pin the fresh night.
 *
 * The verb succeeding is not proof the clock stuck: if the creator's first state
 * report lands just after the call, `startCombat` resets the night to its content
 * duration and the test later loses the room to a dawn it did not expect. So read
 * the clock back and retry through a restart until the night is actually long.
 */
export async function setLongClock(page: Page, seconds = 3600): Promise<void> {
  const clock = (value: number) =>
    page.evaluate(async (v) => {
      try {
        return await window.__emberfallDebug?.dev?.(`clock ${v}`);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }, value);
  const readPhase = () => page.evaluate(() => window.__emberfallDebug?.getDebugState().phase ?? -1);
  const waitForNight = async (timeoutMs = 2500): Promise<boolean> => {
    try {
      await expect
        .poll(
          async () => {
            // A throwing callback aborts the poll at once, so a transient
            // evaluate failure reads as "not yet", never as the verdict.
            try {
              return (await readPhase()) === 0;
            } catch {
              return false;
            }
          },
          { timeout: timeoutMs, intervals: [50] },
        )
        .toBe(true);
      return true;
    } catch {
      return false;
    }
  };
  const waitForClock = async (timeoutMs = 2500): Promise<boolean> => {
    const minMs = seconds * 900;
    try {
      await expect
        .poll(
          async () => {
            try {
              const state = await page.evaluate(
                () => window.__emberfallDebug?.getDebugState() ?? null,
              );
              return state !== null && state.phase === 0 && state.remainingMs >= minMs;
            } catch {
              return false;
            }
          },
          { timeout: timeoutMs, intervals: [50] },
        )
        .toBe(true);
      return true;
    } catch {
      return false;
    }
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const set = await clock(seconds);
    if (set?.ok === true && (await waitForClock())) {
      return;
    }
    const phase = await readPhase();
    if (phase === 2 || phase === 3) {
      // dev('restart') does not broadcast runRestarted, leaving downed clients
      // sending stale downed state once the 1s grace expires. Use the real
      // binary restart when the run has ended so every client resets locally.
      await page.evaluate(() => window.__emberfallDebug?.restartRun());
      await waitForNight();
      continue;
    }
    const restarted = await page.evaluate(async () => {
      try {
        return await window.__emberfallDebug?.dev?.('restart');
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    });
    if (restarted?.ok !== true) {
      throw new Error(restarted?.error ?? set?.error ?? 'the clock dev verb was rejected');
    }
  }

  await clock(seconds);
  if (!(await waitForClock())) {
    throw new Error(`the room clock did not hold: expected about ${seconds}s of night`);
  }
}

/**
 * Opens the overlay with backtick only when it is hidden. Toggling an already
 * open console would close it and lose the next command.
 */
export async function openDevConsole(page: Page): Promise<void> {
  const root = page.locator('#dev-console');
  if (!(await root.isVisible())) {
    await page.keyboard.press('Backquote');
    await expect(root).toBeVisible();
  }
  await expect(page.locator('#dev-console-input')).toBeFocused();
}

/**
 * Runs one command through the real overlay and waits for its result in the
 * transcript. Waiting for the result, not just the echo, proves the server
 * answered before the caller asserts the world state.
 */
export async function runDevCommand(page: Page, command: string, result: string): Promise<void> {
  await openDevConsole(page);
  const input = page.locator('#dev-console-input');
  const log = page.locator('#dev-console-log');
  await input.fill(command);
  await input.press('Enter');
  await expect(log).toContainText(`> ${command}`);
  await expect(log).toContainText(result);
}

/** Closes the overlay with backtick when it is open. */
export async function closeDevConsole(page: Page): Promise<void> {
  const root = page.locator('#dev-console');
  if (await root.isVisible()) {
    await page.keyboard.press('Backquote');
    await expect(root).toBeHidden();
  }
}
