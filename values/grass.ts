// Grass tuft decoration settings (50 random tufts per 64x64 map tile).
// Image assets live at: assets/Grass-0.png, assets/Grass-1.png, assets/Grass-2.png

/** Number of grass tufts spawned randomly per normal grass map tile (on the 64x64 map). */
export const GRASS_COUNT_PER_TILE = 50;

/**
 * Green multiplicative tint colors applied to the white-filled grass sprites.
 * In PixiJS, tint multiplies each pixel's RGB (keeping black outlines dark and tinting white blades green).
 */
export const GRASS_TINT_COLORS = [
  '#1b9c59',
  '#22ad64',
  '#2bb96e',
  '#32be74',
] as const;

/** Minimum and maximum sprite size in world units (1 world unit = 1 player diameter). */
export const GRASS_MIN_WORLD_SIZE = 0.55;
export const GRASS_MAX_WORLD_SIZE = 0.85;

/** Opacity (0 to 1) of grass tufts over the meadow background. */
export const GRASS_OPACITY = 0.85;

/**
 * Margin (world units) kept inside a grass tile along edges bordering Rock or Bush tiles
 * so tufts stay cleanly off Perlin-curved rock walls and bush dirt.
 */
export const GRASS_NON_GRASS_EDGE_PADDING = 0.65;
