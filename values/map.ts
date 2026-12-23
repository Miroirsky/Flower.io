// Map dimensions, terrain layout (64x64 tiles, each 10x10 world units = 640x640 world units),
// and enemy spawn weights for weighted random enemy selection.
// Spawn probability for each enemy = weight / (sum of all positive weights).
// Set a weight to 0 to keep an enemy defined without spawning it.

export const MAP_GRID_SIZE = 64;
export const MAP_TILE_SIZE = 10;

export const MAP_ENEMY_SPAWN_WEIGHTS = {
  baby_ant: 36,
  custom_ant: 10,
  worker_ant: 10,
  worm: 6,
  caterpillar: 2,
  worm_collar: 0,
  worm_segment: 0,
  caterpillar_segment: 0,
} as const;

/**
 * 64x64 map layout encoded as 64 rows of 64 characters:
 *   '.' = Normal grass (walkable, mobs spawn here)
 *   'R' = Rock (solid obstacle with collisions)
 *   'B' = Bush (walkable by player with dirt underneath; mobs do not spawn here)
 */
export const MAP_TILES_DATA: readonly string[] = [
  'RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR',
  'RRRRRRRRRRRRRRRRRRRRRRR...............RRRRRRRRRRRRRRRRRRRRRRRRRR',
  'RRRRR........RRRRRR........................RRRRRRRRRRRRRRRRRRRRR',
  'RRRR.....................RRRRRRRRRRRR........RRRR.......RRRRRRRR',
  'RRR.................RRRRRRRRRRRRRRRRRRRRR................RRRRRRR',
  'RRR............RRRRRRRRRRRRRRRRRRRRRRRRRRRR..............RRRRRRR',
  'RRR............RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR...........RRRRRRR',
  'RRR............RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR...........RRRRRRR',
  'RRR............RRRRRRRRRRRR....RRRRRRRRRRRRRRR...........RRRRRRR',
  'RRR...........RRRRRRRRR............RRRRRRRRRRR...........RRRRRRR',
  'RRR...........RRRRRRR...............RRRRRRRRRR...........RRRRRRR',
  'RRR...........RRRRR..................RRRRRRRRR...........RRRRRRR',
  'RRRR.........RRRRR....................RRRRRRRRR..........RRRRRRR',
  'RRRRRRR.....RRRRR......................RRRRRRRR..........RRRRRRR',
  'RRRRRRRRRRRRRRRR........................RRRRRRR..........RRRRRRR',
  'RRRRRRRRRRRRRRR.........RRRRRRRRR.......RRRRRRRR.........RRRRRRR',
  'RRRRRRRRRRRRRR.........RRRRRRRRRRRR......RRRRRRRRRRRBBBRRRRRRRRR',
  'RRRRRRRRRRRRRR........RRRRRRRRRRRRRR.....RRRRRRRRRRRBBBRRRRRRRRR',
  'RRRRRRRRRRRRRR.......RRRR.......RRRR......RRRRRRRRRRBBBRRRRRRRRR',
  'RRRRRRRRRRRRR.......RRRRR........RRR......RRRRRRRRRRBBBRRRRRRRRR',
  'RRRRRRRRRRRRR.......RRRR...RRR...RRR......RRRRRRRRRRBBBRRRRRRRRR',
  'RRRRRRRRRRRRR......RRRRR.BBRRR...RRR......RRRRRRRRRRBBBRRRRRRRRR',
  'RRRRRRRRRRRR......RRRR...BBBRR...RRR......RRRRRRRRRRBBBRRRRRRRRR',
  'RRRRRRRRRRRR......RRRR..RRBBBR...RRR......RRRRRRRRR......RRRRRRR',
  'RRRRRRRRRRRR......RRRR..RRBBB....RRR.....RRRRRR.............RRRR',
  'RRRRRRRRRRRR......RRRR..RRRBB...RRRR.....BBBBBR.............RRRR',
  'RRRRRRRRRRR.......RRR...RRRR...RRRRR.....BBBBB..............RRRR',
  'RRRRRRRRRRR..RR...RRR...RRR...RRRRRR.....BBBBB...............RRR',
  'RRRRRRRRRRR..RR...RRR........RRRR.......RRRBBB...............RRR',
  'RRRRRRRRRRR..RR...RRR.......RRRR........RRRRR................RRR',
  'RRRRRRRRRRR..RR...RRR......RRRR........RRRRRR................RRR',
  'RRRRRRRRRRR..RR...RRR.....RRRR.........RRRRRR................RRR',
  'RRRRRRRRRRR..RR....RR.....RRRR.......RRRRRRRR................RRR',
  'RRRRRRRRRRR..RR....RRR....RRR.......RRRRRRRRR................RRR',
  'RRRRRRRRRRR..RRR...RRR....RR.......RRRRRRRRRR................RRR',
  'RRRRRRRRRRR..RRR...RRR....RRR....RRRRRRRRRRRR................RRR',
  'RRRRRRRRRRR..RR....RRRR....RRRRRRRRRR...RRRRRR...............RRR',
  'RRRRRRRRRRR........RRRR.....RRRRRRRR....RRRRRRR..............RRR',
  'RRRRRRRRRRR.........RRR................RRRRRRRRR............RRRR',
  'RRRRRRRRRRR.........RRRR..............RRRRRRRRRRR...........RRRR',
  'RRRRRRRRRRRR.........RRRRR.......RRRRRRRRRRRRRRRRRRRRRR....RRRRR',
  'RRRRRRRRRRRR..........RRRRRRRRRRRRRRRR.....RRRRRRRRRRRRR...RRRRR',
  'RRRRRRRRRRRR...........RRRRRRRRRRRR.........RRRRRRRRRRRR...RRRRR',
  'RRRRRRRRRRRRR................................RRRRRRRRRRRR..RRRRR',
  'RRRRRRRRRRRRRR........................RRR.....RRRRRRRRRRR..RRRRR',
  'RRRRRRRRRRRRRR......................RRRRRR.....RRRRRRRRRR..RRRRR',
  'RRRRRRRRRRRRRRR............RR.....BBBRRRRRR....RRRRRRRRRR..RRRRR',
  'RRRRRRRRRRRRRRRR...........RRRRRRRBBBRRRRRR....RRRRRRRRRR..RRRRR',
  'RRRRRRRRRRRRRRRRBB..........RRRRRRRBBBRRRRR.....RRRRRRRRR..RRRRR',
  'RRRRRRRRRRRRRRRRBBR..........RRRRRRBBBRRRR.....RRRRRRRRRR..RRRRR',
  'RRRRRRRRRRRRRRRBBBRRR..........RRRRRBBRRRR....RRRRRRRRRRR..RRRRR',
  'RRRRRBBBBBBBBRBBBRRRRR..........RRRRBBRR.....RRRRRRRRRRRR..RRRRR',
  'RRRRBBBBBBBBBBBBRRRRRRRR...................RRRRRRRR........RRRRR',
  'RRRRBBBBBBBBBBBRRRRRRRRRRR...............RRRRRRRR..........RRRRR',
  'RRRRBBBBBBBBBBBRRRRRRRRRRRRR.........RRRRRRRRRRR...........RRRRR',
  'RRRRBBBBBBBBBBBRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR...........RRRRR',
  'RRRRBBBBBBBBBBBRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR...........RRRRR',
  'RRRRBBBBBBBBBBBRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR...........RRRRR',
  'RRRRRBBBBBBBBBRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR...........RRRRR',
  'RRRRRRBBBBBBRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR...........RRRRR',
  'RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR..........RRRRRR',
  'RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR......RRRRRRRRR',
  'RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR',
  'RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR',
];
