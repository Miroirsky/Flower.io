// Enemy spawning, despawning, health bar styling, and enemy definitions.

/** Seconds between each spawn attempt. */
export const ENEMY_SPAWN_ATTEMPT_INTERVAL = 1;

/** Probability (0 to 1) of spawning an enemy on each attempt. */
export const ENEMY_SPAWN_CHANCE = 0.2;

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

/** All enemy definitions and independent reward tables (each table rolls independently and picks 1 reward). */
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
    lootTables: [
      {
        chance: 0.85,
        rewards: [
          { petalId: 'sunflower', rarity: 'basic', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 1 },
        ],
      },
      {
        chance: 0.35,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.05,
        rewards: [
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
        ],
      },
    ],
  },
  worker_ant: {
    name: 'Worker Ant',
    rarity: 'common',
    maxHp: 25,
    radius: 0.56,
    bodyColor: '#575757',
    outlineColor: '#3b3b3b',
    outlineWidth: 0.16,
    mandibleColor: '#242424',
    abdomen: {
      offsetFactor: 0.66,
      radiusFactor: 0.76,
    },
    wanderSpeedMin: 0.5,
    wanderSpeedMax: 0.9,
    wanderDurationMin: 1.5,
    wanderDurationMax: 3.2,
    idleDurationMin: 0.9,
    idleDurationMax: 2.2,
    lootTables: [
      {
        chance: 0.8,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 2 },
          { petalId: 'rose', rarity: 'common', quantity: 2 },
        ],
      },
      {
        chance: 0.3,
        rewards: [
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
        ],
      },
      {
        chance: 0.05,
        rewards: [
          { petalId: 'sunflower', rarity: 'rare', quantity: 1 },
          { petalId: 'rose', rarity: 'rare', quantity: 1 },
        ],
      },
    ],
  },
} as const;
