/**
 * Client constants. Positions are playfield pixels and times are milliseconds;
 * the unit lives in every name (GDD §5.2, §16, §18).
 *
 * Keep this module DOM-free: the pure movement and interpolation modules import
 * it so Vitest can run them on Node.
 */

/** Design-space playfield; the follow camera scrolls within these bounds (GDD §5.4). */
export const PLAYFIELD_WIDTH_PX = 1280;
export const PLAYFIELD_HEIGHT_PX = 720;

/**
 * Players are 12×12, so the collision and movement radius is 6 px (GDD §5.2).
 * The drawn body is larger; see `PLAYER_VISUAL_RADIUS_PX`.
 */
export { PLAYER_RADIUS_PX } from '@emberfall/shared';

/** The avatar body renders at ~1.7x the collision radius (FR-3, AC-1). */
export const PLAYER_VISUAL_RADIUS_PX = 10;

/** Local positions stay this far inside the arena edge, beyond the radius. */
export const EDGE_INSET_PX = 12;

/** 150 px/s with normalized diagonals (GDD §5.2, FR-6). */
export const MOVE_SPEED_PX_PER_SEC = 150;

/** A long frame must not teleport an avatar; clamp each step at 50 ms. */
export const MAX_STEP_MS = 50;

/** Remote avatars render 100 ms in the past (NFR-1). */
export const INTERPOLATION_DELAY_MS = 100;

/** Past the newest snapshot, extrapolate for at most 250 ms (FR-6). */
export const MAX_EXTRAPOLATION_MS = 250;

/** Grid spacing and frame for the empty playfield (GDD §18). */
export const GRID_SPACING_PX = 80;

/** The aim indicator is an 18 px line from the player (GDD §17.2). */
export const AIM_LINE_LENGTH_PX = 18;

/** Client → server cadence: 20 Hz state upload and a 2 s ping probe. */
export const STATE_SEND_INTERVAL_MS = 50;
export const PING_INTERVAL_MS = 2000;

/** Room codes are four characters; the server owns the alphabet. */
export { ROOM_CODE_LENGTH } from '@emberfall/shared';

/** The lobby trims names and caps them at the server's limit. */
export { MAX_DISPLAY_NAME_LENGTH } from '@emberfall/shared';

/** The four player colors; each id hashes to one stable color (GDD §17.6, D66). */
export const PLAYER_COLORS = ['#3dd6c4', '#f26d85', '#a98bff', '#b8e36e'] as const;

export const PISTOL_MUZZLE_OFFSET_PX = 8;
export const SHOT_TRAIL_LENGTH_PX = 64;
export const SHOT_TRAIL_FADE_MS = 120;
export const ENEMY_HIT_FLASH_MS = 80;

/** AC-10 caps flashes at 3 Hz, so consecutive onsets stay 340 ms apart. */
export const ENEMY_HIT_FLASH_MIN_INTERVAL_MS = 340;
export const KILL_HIT_STOP_MS = 40;
export const SHAKE_DURATION_MS = 120;
export const SHAKE_AMPLITUDE_PX = 2;

/** Palette tokens drawn on the canvas (GDD §18). */
export const COLOR_NIGHT = '#0b0a14';
export const COLOR_DEEP_SHADOW = '#151327';
export const COLOR_COOL_MID = '#2a2740';
export const COLOR_MUTED_STONE = '#4a4560';
export const COLOR_COLD_HIGHLIGHT = '#8e86a8';
export const COLOR_FIRE_CORE = '#ffe9b0';
export const COLOR_FIRE_MID = '#ffb347';
export const COLOR_FIRE_DEEP = '#e8622c';
export const COLOR_AMBER = '#ffb347';
export const COLOR_TEXT = '#ffe9b0';
/** GDD §18 calls for a 1 px white outline on players. */
export const COLOR_PLAYER_OUTLINE = '#f4f0ff';
