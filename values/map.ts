// Map enemy spawn weights for weighted random enemy selection.
// Spawn probability for each enemy = weight / (sum of all positive weights).
// Set a weight to 0 to keep an enemy defined without spawning it.

export const MAP_ENEMY_SPAWN_WEIGHTS = {
  baby_ant: 10,
  worker_ant: 3,
  custom_ant: 1,
} as const;
