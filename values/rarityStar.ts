// Rarity star visual settings (size, rotation, pulsing, and opacity) behind petals in the world.
// Image asset lives at: assets/Rarity-Star.png

/** Size of the rarity star behind orbiting petals in the world (multiplier of petal diameter). */
export const RARITY_STAR_WORLD_SIZE_MULTIPLIER = 2.4;

/** Size of the rarity star behind the petal inside dropped loot tiles in the world (multiplier of petal orb diameter). */
export const RARITY_STAR_LOOT_SIZE_MULTIPLIER = 1.65;

/** Rotation speed of the rarity star in degrees per second (negative = counter-clockwise). */
export const RARITY_STAR_ROTATION_SPEED_DEG_PER_SEC = 45;

/** Minimum and maximum scale multipliers for the star's pulsing size animation. */
export const RARITY_STAR_PULSE_MIN_SCALE = 0.86;
export const RARITY_STAR_PULSE_MAX_SCALE = 1.14;

/** Full grow-and-shrink pulse cycle duration in seconds. */
export const RARITY_STAR_PULSE_DURATION_SEC = 2.2;

/** Opacity (0 to 1) of the rarity star behind orbiting world petals. */
export const RARITY_STAR_WORLD_OPACITY = 0.5;

/** Opacity (0 to 1) of the rarity star inside dropped loot tiles in the world. */
export const RARITY_STAR_LOOT_OPACITY = 0.85;
