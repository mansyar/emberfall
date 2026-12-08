import { expect } from 'vitest';
import { type SnapshotMessage } from '@emberfall/shared';
import {
  TestClient,
  asSnapshot,
  asWelcome,
  delay,
  startServer,
  type RunningServer,
} from './helpers.ts';

export const devConsoleHarness: { current?: RunningServer; clients: TestClient[] } = {
  clients: [],
};

export function currentHarness(): RunningServer {
  if (devConsoleHarness.current === undefined) {
    throw new Error('The dev-console harness server has not started.');
  }
  return devConsoleHarness.current;
}

export async function startDevConsoleHarness(): Promise<void> {
  devConsoleHarness.current = await startServer('server/src/index.ts', { DEV_TOOLS: '1' });
}

export async function stopDevConsoleHarness(): Promise<void> {
  for (const client of devConsoleHarness.clients.splice(0)) {
    client.close();
  }
  await currentHarness().close();
  devConsoleHarness.current = undefined;
}

export interface DevResponse {
  type: string;
  ok: boolean;
  requestId?: string;
  output?: string;
  event?: string;
  data?: {
    roomCode?: string;
    night?: number;
    phase?: number;
    remainingMs?: number;
    ended?: boolean;
    paused?: boolean;
    timeScale?: number;
    seed?: string;
    collisionEnabled?: boolean;
    spawned?: number;
    hp?: number;
    downed?: boolean;
    invulnerable?: boolean;
    on?: boolean;
    playerId?: string;
    weaponId?: string;
    wireId?: number;
    name?: string;
    enemyId?: number;
    x?: number;
    y?: number;
    event?: string;
    players?: unknown[];
    enemies?: Array<{
      id: number;
      kind: number;
      x: number;
      y: number;
      hp: number;
      maxHp: number;
    }>;
    cards?: unknown[];
    entries?: Array<{ playerId: string; verb: string; ok: boolean }>;
    commands?: unknown[];
    boss?: {
      id: number;
      kind: number;
      x: number;
      y: number;
      hp: number;
      maxHp: number;
      phase: number;
      state: number;
      shieldUp: boolean;
      weakPointMs: number;
      enrageMs: number;
      warningMs: number;
      attackKind: number;
      facingRad: number;
    };
  };
  error?: string;
  message?: string;
}

export interface SweepResponse {
  readonly swept: string[];
  readonly hasDevLog: boolean;
}

export function parseDevText(text: string): DevResponse | null {
  try {
    return JSON.parse(text) as DevResponse;
  } catch {
    return null;
  }
}

export async function expectDevResult(promise: Promise<string>): Promise<DevResponse> {
  const parsed = parseDevText(await promise);
  if (parsed === null) {
    throw new Error('The server sent a text frame that was not dev JSON');
  }
  return parsed;
}

export async function connect(server: RunningServer = currentHarness()): Promise<TestClient> {
  const client = await TestClient.connect(server.port);
  devConsoleHarness.clients.push(client);
  return client;
}

export async function join(
  displayName: string,
  roomCode = '',
): Promise<{ client: TestClient; playerId: string; roomCode: string }> {
  const client = await connect();
  client.send({ type: 'join', roomCode, displayName });
  const welcome = asWelcome(await client.waitForType('welcome'));
  return { client, playerId: welcome.playerId, roomCode: welcome.roomCode };
}

export async function dev(
  client: TestClient,
  command: string,
  requestId?: string,
): Promise<DevResponse> {
  client.sendText(
    JSON.stringify(
      requestId === undefined ? { type: 'dev', command } : { type: 'dev', command, requestId },
    ),
  );
  return expectDevResult(
    client.waitForText(
      (text) => requestId === undefined || parseDevText(text)?.requestId === requestId,
    ),
  );
}

export async function sendDevRaw(client: TestClient, raw: string): Promise<DevResponse> {
  client.sendText(raw);
  return expectDevResult(client.waitForText(() => true));
}

/** Waits for the next snapshot that satisfies `predicate`, within `timeoutMs`. */
export function snapshotMatching(
  client: TestClient,
  predicate: (snapshot: SnapshotMessage) => boolean,
  timeoutMs = 2000,
): Promise<SnapshotMessage> {
  return client
    .waitFor(
      (message) => message.type === 'snapshot' && predicate(message as SnapshotMessage),
      timeoutMs,
    )
    .then(asSnapshot);
}

export function playerIn(snapshot: SnapshotMessage, playerId: string) {
  return snapshot.players.find((player) => player.id === playerId);
}

/** The dev sweep endpoint is test-owned, so its response shape is fixed. */
export async function sweepRooms(nowMs: number, roomCode: string): Promise<SweepResponse> {
  const response = await fetch(`${currentHarness().origin}/__dev/sweep`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nowMs, roomCode }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as SweepResponse;
}

/** Polls because a socket close reaches the server a moment after the client. */
export async function waitForNoPlayers(): Promise<void> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const response = await fetch(`${currentHarness().origin}/health`);
    expect(response.status).toBe(200);
    const health: unknown = await response.json();
    if (typeof health === 'object' && health !== null && Reflect.get(health, 'players') === 0) {
      return;
    }
    await delay(25);
  }
  throw new Error('The server never processed the socket closes.');
}

export function reportState(
  client: TestClient,
  playerId: string,
  x: number,
  y: number,
  hp: number,
  downed: boolean,
): void {
  client.send({
    type: 'state',
    playerId,
    x,
    y,
    aim: 0,
    vx: 0,
    vy: 0,
    hp,
    downed,
    shield: 0,
  });
}
