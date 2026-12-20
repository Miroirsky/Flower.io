// Enemy spawning, despawning, health bar styling, and enemy definitions.

/** Seconds between each spawn attempt. */
export const ENEMY_SPAWN_ATTEMPT_INTERVAL = 1;

/** Probability (0 to 1) of spawning an enemy on each attempt. */
export const ENEMY_SPAWN_CHANCE = 0.2;

/** Enemy ID spawned by the periodic spawner. */
export const ENEMY_DEFAULT_SPAWN_TYPE = 'baby_ant' as const;

/** Min/max distance (world units) outside the visible screen edge for spawns. */
export const ENEMY_SPAWN_MARGIN_MIN = 1.8;
export const ENEMY_SPAWN_MARGIN_MAX = 4.5;

/** Extra distance (world units) beyond the visible screen radius before despawning. */
export const ENEMY_DESPAWN_BUFFER_BEYOND_SCREEN = 18;

/** Hit flash duration in seconds when an enemy takes damage. */
export const ENEMY_HIT_FLASH_DURATION = 0.1;

/** Turn smoothing factor when wandering toward a new heading. */
export const ENEMY_TURN_SMOOTHING = 5;

/** Enemy health bar dimensions (world units) and colors. */
export const ENEMY_HP_BAR_WIDTH = 1.85;
export const ENEMY_HP_BAR_HEIGHT = 0.2;
export const ENEMY_HP_BAR_BORDER = 0.036;
export const ENEMY_HP_BAR_FILL_COLOR = '#8be04e';
export const ENEMY_HP_BAR_BG_COLOR = '#262626';

/** All enemy definitions and independent loot drop tables (petalId + rarity + chance). */
export const ENEMIES = {
  baby_ant: {
    name: 'Baby Ant',
    rarity: 'basic',
    maxHp: 5,
    radius: 0.42,
    bodyColor: '#575757',
    outlineColor: '#3b3b3b',
    outlineWidth: 0.14,
    mandibleColor: '#242424',
    wanderSpeedMin: 0.45,
    wanderSpeedMax: 0.85,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3.0,
    idleDurationMin: 1.0,
    idleDurationMax: 2.6,
    lootTable: [
      { petalId: 'sunflower', rarity: 'basic', chance: 0.85 },
      { petalId: 'rose', rarity: 'basic', chance: 0.2 },
      { petalId: 'sunflower', rarity: 'common', chance: 0.35 },
      { petalId: 'rose', rarity: 'common', chance: 0.1 },
      { petalId: 'sunflower', rarity: 'uncommon', chance: 0.05 },
    ],
  },
  adult_ant: {
    name: 'Adult Ant',
    rarity: 'basic',
    maxHp: 10,
    radius: 0.6,
    bodyColor: '#575757',
    outlineColor: '#3b3b3b',
    outlineWidth: 0.14,
    mandibleColor: '#242424',
    wanderSpeedMin: 0.45,
    wanderSpeedMax: 0.85,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3.0,
    idleDurationMin: 1.0,
    idleDurationMax: 2.6,
    lootTable: [
      { petalId: 'sunflower', rarity: 'basic', chance: 0.45 },
      { petalId: 'rose', rarity: 'basic', chance: 0.1 },
      { petalId: 'sunflower', rarity: 'common', chance: 0.4 },
      { petalId: 'rose', rarity: 'common', chance: 0.15 },
      { petalId: 'sunflower', rarity: 'uncommon', chance: 0.07 },
      { petalId: 'rose', rarity: 'uncommon', chance: 0.02 },
    ],
  },
} as const;
