/**
 * Cross-package contract values. Both packages depend on these exact numbers, so
 * each is declared here exactly once; former declaration sites re-export them.
 */

/** Room code length: the `client` lobby validates what the `server` rooms module generates. */
export const ROOM_CODE_LENGTH = 4;

/** Display-name cap: the `client` lobby mirrors the `server` rooms validator. */
export const MAX_DISPLAY_NAME_LENGTH = 16;

/** Player collision radius: `client` movement and `server` sim resolve the same body. */
export const PLAYER_RADIUS_PX = 6;

/** Dev command cap: `client` frames refuse what the `server` dev channel rejects. */
export const DEV_COMMAND_MAX = 512;
