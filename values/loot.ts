// Dropped loot item appearance, scatter physics, pickup radius, and despawn settings.

/** Half-width of a dropped petal tile in world units. */
export const LOOT_TILE_HALF_SIZE = 0.28;

/** Extra pickup distance added to player radius (world units). */
export const LOOT_PICKUP_RADIUS = 0.55;

/** Extra distance (world units) beyond the visible screen radius before despawning drops. */
export const LOOT_DESPAWN_BUFFER_BEYOND_SCREEN = 22;

/** Initial scatter speed range (world units/second) when an enemy drops loot. */
export const LOOT_SCATTER_SPEED_MIN = 1.4;
export const LOOT_SCATTER_SPEED_MAX = 2.2;

/** Exponential damping factor that slows scattered drops onto the ground. */
export const LOOT_SCATTER_DAMPING = 6.5;

/** Idle bobbing animation amplitude (world units) and speed (rad/s). */
export const LOOT_BOB_AMPLITUDE = 0.04;
export const LOOT_BOB_SPEED = 4.2;

/** Pop-in scale animation duration in seconds. */
export const LOOT_POP_DURATION = 0.14;
