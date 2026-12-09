import { CAMPSITE, CHAPEL, POND } from '@emberfall/content';
import type { SnapshotHazard } from '@emberfall/shared';
import { describe, expect, it, vi } from 'vitest';

import { normalizeArenaId, resolveArena } from '../../client/src/game/arena-selection';
import {
  DEBRIS_SLOW_FACTOR,
  isOnOpenThinIce,
  stepHazardMovement,
} from '../../client/src/game/hazards';
import { stepMovement, type MovementState } from '../../client/src/game/movement';
import { HazardVisual, hazardDrawParams, isSameHazard } from '../../client/src/render/hazards';
import { LobbyForm, type JoinRequest } from '../../client/src/ui/lobby';
import { Game } from '../../client/src/game/game';

const REST: MovementState = { x: 640, y: 360, vx: 0, vy: 0 };
const RIGHT = { up: false, down: false, left: false, right: true };
const NONE = { up: false, down: false, left: false, right: false };

function hazard(overrides: Partial<SnapshotHazard>): SnapshotHazard {
  return {
    kind: 'thinIce',
    xPx: 640,
    yPx: 360,
    radiusPx: 64,
    phase: 'open',
    phaseRemainingMs: 3000,
    ...overrides,
  };
}

describe('arena selection resolver', () => {
  it('maps chapel and pond ids to their content arenas', () => {
    expect(resolveArena('chapel')).toBe(CHAPEL);
    expect(resolveArena('pond')).toBe(POND);
    expect(resolveArena('campsite')).toBe(CAMPSITE);
  });

  it('falls back to the campsite for absent or unknown ids', () => {
    expect(resolveArena(undefined)).toBe(CAMPSITE);
    expect(resolveArena('volcano')).toBe(CAMPSITE);
    expect(normalizeArenaId(undefined)).toBe('campsite');
    expect(normalizeArenaId('volcano')).toBe('campsite');
    expect(normalizeArenaId('pond')).toBe('pond');
  });
});

describe('thin-ice slipperiness', () => {
  it('detects only open thin-ice patches containing the player', () => {
    expect(isOnOpenThinIce(REST, [hazard({})])).toBe(true);
    expect(isOnOpenThinIce({ x: 640, y: 500 }, [hazard({})])).toBe(false);
    expect(isOnOpenThinIce(REST, [hazard({ phase: 'crack', phaseRemainingMs: 900 })])).toBe(false);
    expect(
      isOnOpenThinIce(REST, [hazard({ kind: 'debris', phase: 'telegraph', phaseRemainingMs: 10 })]),
    ).toBe(false);
  });

  it('keeps normal movement outside an open patch (crack phase included)', () => {
    const normal = stepMovement(REST, RIGHT, 16, 150);
    expect(stepHazardMovement(REST, RIGHT, 16, 150, [], false)).toEqual(normal);
    expect(
      stepHazardMovement(
        REST,
        RIGHT,
        16,
        150,
        [hazard({ phase: 'crack', phaseRemainingMs: 900 })],
        false,
      ),
    ).toEqual(normal);
  });

  it('slides from rest more slowly on open ice and carries momentum with no input', () => {
    const normal = stepMovement(REST, RIGHT, 16, 150);
    const onIce = stepHazardMovement(REST, RIGHT, 16, 150, [hazard({})], false);
    expect(onIce.x).toBeGreaterThan(REST.x);
    expect(onIce.x - REST.x).toBeLessThan(normal.x - REST.x);

    const coasting = stepHazardMovement(
      { ...REST, vx: 150, vy: 0 },
      NONE,
      16,
      150,
      [hazard({})],
      false,
    );
    expect(coasting.x).toBeGreaterThan(REST.x);
    expect(NONE && coasting.vx).toBeGreaterThan(0);
  });

  it('scales movement by the debris slow factor', () => {
    expect(DEBRIS_SLOW_FACTOR).toBe(0.5);
    const slowed = stepHazardMovement(REST, RIGHT, 16, 150, [], true);
    const normal = stepMovement(REST, RIGHT, 16, 150);
    expect(slowed.x - REST.x).toBeCloseTo((normal.x - REST.x) * DEBRIS_SLOW_FACTOR, 6);
    expect(slowed.vx).toBeCloseTo(150 * DEBRIS_SLOW_FACTOR, 6);
  });
});

describe('hazard draw parameters', () => {
  it('shrinks the debris telegraph ring as the impact approaches', () => {
    const early = hazardDrawParams(
      hazard({ kind: 'debris', phase: 'telegraph', phaseRemainingMs: 1500 }),
    );
    const late = hazardDrawParams(
      hazard({ kind: 'debris', phase: 'telegraph', phaseRemainingMs: 0 }),
    );
    expect(early.ringRadiusPx).toBeCloseTo(64, 6);
    expect(late.ringRadiusPx).toBeLessThan(early.ringRadiusPx);
    expect(late.ringRadiusPx).toBeCloseTo(64 * 0.35, 6);
    expect(early.kind).toBe('debris');
    expect(early.phase).toBe('telegraph');
  });

  it('produces distinct descriptors for crack and open thin ice', () => {
    const crack = hazardDrawParams(hazard({ phase: 'crack', phaseRemainingMs: 1500 }));
    const crackLate = hazardDrawParams(hazard({ phase: 'crack', phaseRemainingMs: 375 }));
    const open = hazardDrawParams(hazard({ phase: 'open', phaseRemainingMs: 100 }));
    expect(crack.crackFraction).toBeCloseTo(0, 6);
    expect(crackLate.crackFraction).toBeGreaterThan(crack.crackFraction);
    expect(crack.crackLineCount).toBeLessThanOrEqual(crackLate.crackLineCount);
    expect(open.isOpen).toBe(true);
    expect(open.crackFraction).toBe(1);
    expect(crack.isOpen).toBe(false);
  });
});

describe('hazard sentinel contact radius', () => {
  /** A Game shell with only the fields the contact path reads (no Pixi/DOM boot). */
  function gameAt(x: number, y: number): Game {
    const game = Object.create(Game.prototype) as Game;
    game.ended = false;
    game.debugInvulnerable = false;
    game.health = { hp: 100, downed: false };
    game.localState = { x, y, vx: 0, vy: 0 };
    game.bleedoutMs = 0;
    game.damagedThisFrame = false;
    game.vfx = undefined;
    game.audio = undefined;
    game.arenaContent = CAMPSITE;
    return game;
  }

  it('resolves sentinel hazard contacts by plain centre distance', () => {
    // The server judges hazard hits by centre distance <= radius (24 px);
    // the client must not add the player radius a second time.
    const outside = gameAt(27, 0);
    outside.handleEnemyContact({
      type: 'enemyContact',
      enemyId: 0,
      x: 0,
      y: 0,
      radius: 24,
      damage: 20,
    });
    expect(outside.health.hp).toBe(100);

    const inside = gameAt(24, 0);
    inside.handleEnemyContact({
      type: 'enemyContact',
      enemyId: 0,
      x: 0,
      y: 0,
      radius: 24,
      damage: 20,
    });
    expect(inside.health.hp).toBe(80);
  });

  it('leaves real enemy contacts on radius-plus-player-radius reach', () => {
    const touching = gameAt(21, 0);
    touching.handleEnemyContact({
      type: 'enemyContact',
      enemyId: 7,
      x: 0,
      y: 0,
      radius: 16,
      damage: 10,
    });
    expect(touching.health.hp).toBe(90);

    const apart = gameAt(23, 0);
    apart.handleEnemyContact({
      type: 'enemyContact',
      enemyId: 7,
      x: 0,
      y: 0,
      radius: 16,
      damage: 10,
    });
    expect(apart.health.hp).toBe(100);
  });
});

describe('hazard visual redraw caching', () => {
  const debris = hazard({
    kind: 'debris',
    phase: 'telegraph',
    xPx: 400,
    yPx: 300,
    radiusPx: 24,
    phaseRemainingMs: 1500,
  });

  it('compares hazards by every drawn field', () => {
    expect(isSameHazard(null, null)).toBe(true);
    expect(isSameHazard(debris, null)).toBe(false);
    expect(isSameHazard(null, debris)).toBe(false);
    expect(isSameHazard(debris, { ...debris })).toBe(true);
    expect(isSameHazard(debris, { ...debris, phaseRemainingMs: 1400 })).toBe(false);
    expect(isSameHazard(debris, { ...debris, xPx: 401 })).toBe(false);
    expect(isSameHazard(debris, { ...debris, radiusPx: 32 })).toBe(false);
    expect(isSameHazard(debris, { ...debris, kind: 'thinIce' })).toBe(false);
  });

  it('does not redraw when the same snapshot hazard is set twice', () => {
    const visual = new HazardVisual();
    const graphics = (
      visual as unknown as { graphics: { clear: () => unknown } }
    ).graphics;
    const clear = vi.spyOn(graphics, 'clear');

    visual.setHazard(debris);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(visual.currentHazard).toEqual(debris);

    // The identical snapshot re-presented next frame reuses the drawing.
    visual.setHazard({ ...debris });
    expect(clear).toHaveBeenCalledTimes(1);

    // A stepped phaseRemainingMs is a new drawing.
    visual.setHazard({ ...debris, phaseRemainingMs: 1400 });
    expect(clear).toHaveBeenCalledTimes(2);

    // Hiding twice clears once.
    visual.setHazard(null);
    visual.setHazard(null);
    expect(clear).toHaveBeenCalledTimes(3);
    expect(visual.currentHazard).toBeNull();
  });
});

describe('lobby arena picker payload', () => {
  interface FakeEl {
    value: string;
    disabled: boolean;
    textContent: string | null;
    focus: () => void;
    setAttribute: (name: string, value: string) => void;
    addEventListener: (type: string, listener: () => void) => void;
    fire: (type: string) => void;
  }

  function element(value = ''): FakeEl {
    const listeners = new Map<string, () => void>();
    return {
      value,
      disabled: false,
      textContent: null,
      focus: vi.fn(),
      setAttribute: vi.fn(),
      addEventListener: (type, listener) => listeners.set(type, listener),
      fire: (type) => listeners.get(type)?.(),
    };
  }

  function setup(arenaValue: string, codeValue = '') {
    const requests: JoinRequest[] = [];
    const form = element();
    const createButton = element();
    const joinButton = element();
    const nameInput = element('Runner');
    const codeInput = element(codeValue);
    const elements = {
      form,
      nameInput,
      codeInput,
      error: element(),
      createButton,
      joinButton,
      presetSelect: element('blaze'),
      arenaSelect: element(arenaValue),
    };
    new LobbyForm(elements as unknown as ConstructorParameters<typeof LobbyForm>[0], (request) =>
      requests.push(request),
    );
    return { requests, createButton, joinButton, elements };
  }

  it('includes the picked arena on create and defaults invalid picks to campsite', () => {
    const pond = setup('pond');
    pond.createButton.fire('click');
    expect(pond.requests[0]?.arenaId).toBe('pond');

    const invalid = setup('volcano');
    invalid.createButton.fire('click');
    expect(invalid.requests[0]?.arenaId).toBe('campsite');

    const empty = setup('');
    empty.createButton.fire('click');
    expect(empty.requests[0]?.arenaId).toBe('campsite');
  });

  it('omits the arena entirely when joining by code', () => {
    const joined = setup('pond', 'EMBR');
    joined.joinButton.fire('click');
    expect(joined.requests[0]).toEqual({ displayName: 'Runner', roomCode: 'EMBR' });
    expect('arenaId' in (joined.requests[0] ?? {})).toBe(false);
  });

  it('disables the arena select while busy', () => {
    const { elements } = setup('pond');
    const form = new LobbyForm(
      elements as unknown as ConstructorParameters<typeof LobbyForm>[0],
      vi.fn(),
    );
    form.setBusy(true);
    expect(elements.arenaSelect.disabled).toBe(true);
    form.setBusy(false);
    expect(elements.arenaSelect.disabled).toBe(false);
  });
});
