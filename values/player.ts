// Player appearance and movement settings (all distances in world units).

export const PLAYER_DIAMETER = 1.0;
export const PLAYER_MAX_HP = 10;
export const PLAYER_REGEN_DELAY = 5.0;
export const PLAYER_REGEN_RATE = 0.5;
export const PLAYER_COLLISION_PUNCH_DISTANCE = 2.5;
export const PLAYER_HIT_FLASH_DURATION = 0.14;
export const PLAYER_BODY_COLOR = '#ffe763';
export const PLAYER_OUTLINE_COLOR = '#a68923';
export const PLAYER_OUTLINE_WIDTH = 0.086;

export const PLAYER_EYE_COLOR = '#1e1e1e';
export const PLAYER_EYE_RADIUS_X = 0.081;
export const PLAYER_EYE_RADIUS_Y = 0.119;
export const PLAYER_EYE_SPACING = 0.308;
export const PLAYER_EYE_REST_OFFSET_Y = -0.019;
export const PLAYER_EYE_MAX_SHIFT = 0.125;
export const PLAYER_EYE_FULL_SHIFT_DISTANCE = 1.75;

/** Cursor distance within which speed is 0 (touching the player). */
export const MOVEMENT_STOP_RADIUS = 0.5;
/** Cursor distance at which speed reaches MOVEMENT_MAX_SPEED. */
export const MOVEMENT_MAX_SPEED_DISTANCE = 3.75;
/** Maximum movement speed in world units per second. */
export const MOVEMENT_MAX_SPEED = 5.0;
/** Maximum frame delta time in seconds to prevent jumps after tab switches. */
export const MOVEMENT_MAX_DELTA_TIME = 0.05;
