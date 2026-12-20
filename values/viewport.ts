// Viewport, camera scaling, background palette, and direction arrow settings.

export const VIEWPORT_REFERENCE_WIDTH = 1280;
export const VIEWPORT_REFERENCE_HEIGHT = 720;

/** Screen pixels per 1 world unit (1 player diameter) at the reference viewport. */
export const BASE_PIXELS_PER_WORLD_UNIT = 52;
export const VIEWPORT_MIN_SCALE = 0.35;
export const VIEWPORT_MAX_SCALE = 3.0;

/** Background meadow colors (hex strings). */
export const BACKGROUND_BASE_COLOR = '#1ea761';
export const BACKGROUND_DARK_TONE = '#158b4e';
export const BACKGROUND_LIGHT_TONE = '#32be74';

/** Movement direction arrow geometry (world units / degrees). */
export const ARROW_COLOR = '#000000';
export const ARROW_MAX_ALPHA = 0.5;
export const ARROW_BODY_WIDTH = 0.5;
export const ARROW_START_OFFSET = 0.7;
export const ARROW_HEAD_WING_LENGTH = 0.85;
export const ARROW_HEAD_WING_ANGLE_DEG = 48;
export const ARROW_WING_MIN_SCALE = 0.25;
export const ARROW_WING_SCALE_RANGE = 0.8;
