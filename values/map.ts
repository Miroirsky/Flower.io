// Map dimensions, terrain layout (64x64 tiles, each 10x10 world units = 640x640 world units),
// and enemy spawn weights for weighted random enemy selection.
// Spawn probability for each enemy = weight / (sum of all positive weights).
// Set a weight to 0 to keep an enemy defined without spawning it.

export const MAP_GRID_SIZE = 64;
export const MAP_TILE_SIZE = 10;

export const MAP_ENEMY_SPAWN_WEIGHTS = {
  baby_ant: 10,
  worker_ant: 3,
  custom_ant: 1,
} as const;

/**
 * 64x64 map layout encoded as 64 rows of 64 characters:
 *   '.' = Normal grass (walkable, mobs spawn here)
 *   'R' = Rock (solid obstacle with collisions)
 *   'B' = Bush (walkable by player with dirt underneath; mobs do not spawn here)
 */
export const MAP_TILES_DATA: readonly string[] = Array.from(
  { length: MAP_GRID_SIZE },
  () => '.'.repeat(MAP_GRID_SIZE),
);
