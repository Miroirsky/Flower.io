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
  /** Equipped petal orbit & loadout parameters (world units / degrees). */
  petals: {
    /** Number of slots in the HUD petal bar. */
    slotCount: 5,
    /** Orbit radius from player center in world units. */
    orbitRadius: 1.15,
    /** Orbit rotation speed in degrees per second. */
    rotationSpeedDegPerSec: 30,
    /** Orbit rotation speed in radians per second. */
    rotationSpeedRadPerSec: (30 * Math.PI) / 180,
    /** Starting equipped loadout (5 slots; null = empty slot). */
    startingEquipped: [
      'sunflower',
      'sunflower',
      'sunflower',
      'rose',
      null,
    ] as readonly ('sunflower' | 'rose' | null)[],
    /** Starting unequipped petals in the inventory. */
    startingInventory: [
      { petalId: 'sunflower' as const, count: 3 },
      { petalId: 'rose' as const, count: 2 },
    ],
  },
  /** Enemy spawning and despawning parameters. */
  enemies: {
    /** Interval (seconds) between spawn attempts. */
    spawnAttemptInterval: 10,
    /** Probability [0, 1] of spawning a Baby Ant on each attempt. */
    spawnChance: 0.2,
    /** Minimum margin (world units) outside the visible screen edge for spawns. */
    spawnMarginMin: 1.8,
    /** Maximum margin (world units) outside the visible screen edge for spawns. */
    spawnMarginMax: 4.5,
    /** Extra distance (world units) beyond the visible screen radius before despawning. */
    despawnBufferBeyondScreen: 18,
  },
  /** Dropped loot item pickup & lifetime parameters. */
  loot: {
    /** Visual size (half-width) of dropped petal tile in world units. */
    tileHalfSize: 0.28,
    /** Distance from player center (added to player radius) to collect a drop. */
    pickupRadius: 0.55,
    /** Extra distance beyond visible screen radius before despawning drops. */
    despawnBufferBeyondScreen: 22,
  },
} as const;
