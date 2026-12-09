/**
 * Resolves the snapshot/welcome arena id to the content arena the client
 * plays on (FR-6). The server locks the arena at room creation and reports
 * it on the welcome and every snapshot; an absent or unknown id (older
 * fixtures) falls back to the campsite so those runs still render.
 */
import { arenaById, type Arena } from '@emberfall/content';
import { DEFAULT_ARENA_ID, isArenaId, type ArenaId } from '@emberfall/shared';

/** Normalizes any wire value to a known arena id, defaulting to campsite. */
export function normalizeArenaId(value: unknown): ArenaId {
  return isArenaId(value) ? value : DEFAULT_ARENA_ID;
}

/** The content arena for a wire arena id; unknown/absent means campsite. */
export function resolveArena(value: unknown): Arena {
  return arenaById(normalizeArenaId(value));
}
