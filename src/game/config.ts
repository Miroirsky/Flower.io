export const GAME_CONFIG = {
  viewport: {
    /** Reference viewport dimensions where worldScale equals 1.0. */
    referenceWidth: 1280,
    referenceHeight: 720,
    minScale: 0.35,
    maxScale: 3.0,
  },
  background: {
    /** Base uniform meadow green in normalized RGB (approx #1ea761). */
    baseColor: [0.118, 0.655, 0.38] as const,
    /** Slightly darker green tone for organic shapes. */
    darkTone: [0.082, 0.545, 0.305] as const,
    /** Slightly lighter green tone for organic shapes. */
    lightTone: [0.195, 0.745, 0.455] as const,
  },
  player: {
    radius: 26,
    bodyColor: 0xffe763,
    outlineColor: 0xa68923,
    outlineWidth: 4.5,
    eyeColor: 0x1e1e1e,
    eyeRadiusX: 4.2,
    eyeRadiusY: 6.2,
    eyeSpacing: 16,
    eyeRestOffsetY: -1,
    /** Maximum pixel offset the eyes shift toward the cursor. */
    eyeMaxShift: 6.5,
    /** Distance (in px) at which eye shift reaches its maximum. */
    eyeFullShiftDistance: 90,
  },
  movement: {
    /** Distance (in px) below which the player considers itself at the cursor. */
    stopThreshold: 1.0,
    /** Proportional speed multiplier (px/s per px of distance). */
    speedPerPixel: 3.2,
    /** Maximum movement speed (px/s). */
    maxSpeed: 420,
    /** Clamp delta time (seconds) to avoid jumps after tab switches. */
    maxDeltaTime: 0.05,
  },
} as const;
