export const GAME_CONFIG = {
  viewport: {
    /** Reference viewport dimensions where viewport scale equals 1.0. */
    referenceWidth: 1280,
    referenceHeight: 720,
    /** Screen pixels per 1 world unit (1 player diameter) at the reference viewport. */
    basePixelsPerWorldUnit: 52,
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
  /** All player geometry is expressed in world units (player diameter = 1.0). */
  player: {
    diameter: 1.0,
    radius: 0.5,
    bodyColor: 0xffe763,
    outlineColor: 0xa68923,
    outlineWidth: 0.086,
    eyeColor: 0x1e1e1e,
    eyeRadiusX: 0.081,
    eyeRadiusY: 0.119,
    eyeSpacing: 0.308,
    eyeRestOffsetY: -0.019,
    /** Maximum eye shift toward the cursor in world units. */
    eyeMaxShift: 0.125,
    /** Cursor distance (in world units) where eye shift reaches its maximum. */
    eyeFullShiftDistance: 1.75,
  },
  /** Direction arrow expressed in world units (1 world unit = 1 player diameter). */
  arrow: {
    color: 0x000000,
    /** Opacity at maximum speed (5 world units/s); 0 when stationary. */
    maxAlpha: 0.5,
    /** Exact stroke thickness of the arrow body and head in world units. */
    bodyWidth: 0.5,
    /** Distance from player center where the arrow tail starts (world units). */
    startOffset: 0.7,
    /** Length of each arrowhead wing in world units. */
    headWingLength: 0.85,
    /** Angle (radians) of each arrowhead wing relative to the shaft. */
    headWingAngle: (48 * Math.PI) / 180,
  },
  /** All movement parameters are expressed in world units and world units/second. */
  movement: {
    /** Cursor distance (world units) within which speed is 0 (touching the player). */
    stopRadius: 0.5,
    /** Cursor distance (world units) at which movement reaches maxSpeed. */
    maxSpeedDistance: 10.0,
    /** Maximum movement speed in world units per second. */
    maxSpeed: 5.0,
    /** Clamp delta time (seconds) to avoid jumps after tab switches. */
    maxDeltaTime: 0.05,
  },
} as const;
