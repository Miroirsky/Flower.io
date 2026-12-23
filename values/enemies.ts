// Enemy spawning, despawning, health bar styling, and enemy definitions.

/** Seconds between each spawn attempt. */
export const ENEMY_SPAWN_ATTEMPT_INTERVAL = 0.25;

/** Probability (0 to 1) of spawning an enemy on each attempt. */
export const ENEMY_SPAWN_CHANCE = 0.05;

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
    outlineWidth: 0.15,
    mandibleColor: '#242424',
    wanderSpeedMin: 0.45,
    wanderSpeedMax: 0.85,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3,
    idleDurationMin: 1,
    idleDurationMax: 2.6,
    lootTables: [
      {
        chance: 0.85,
        rewards: [
          { petalId: 'daisy', rarity: 'basic', quantity: 1 },
          { petalId: 'daisy', rarity: 'basic', quantity: 2 },
          { petalId: 'sunflower', rarity: 'basic', quantity: 1 },
        ],
      },
      {
        chance: 0.5,
        rewards: [
          { petalId: 'sunflower', rarity: 'basic', quantity: 1 },
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 1 },
        ],
      },
      {
        chance: 0.1,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 2 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.02,
        rewards: [
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
          { petalId: 'daisy', rarity: 'common', quantity: 2 },
        ],
      },
    ],
  },
  worker_ant: {
    name: 'Worker Ant',
    rarity: 'common',
    maxHp: 25,
    radius: 0.5,
    bodyColor: '#575757',
    outlineColor: '#3b3b3b',
    outlineWidth: 0.15,
    mandibleColor: '#242424',
    abdomen: {
      offsetFactor: 1,
      radiusFactor: 0.76,
    },
    wanderSpeedMin: 0.5,
    wanderSpeedMax: 1,
    wanderDurationMin: 1.5,
    wanderDurationMax: 3.2,
    idleDurationMin: 0.9,
    idleDurationMax: 2.2,
    lootTables: [
      {
        chance: 0.65,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 2 },
        ],
      },
      {
        chance: 0.35,
        rewards: [
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
        ],
      },
      {
        chance: 0.12,
        rewards: [
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 2 },
          { petalId: 'sunflower', rarity: 'rare', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
        ],
      },
      {
        chance: 0.03,
        rewards: [
          { petalId: 'rose', rarity: 'epic', quantity: 1 },
          { petalId: 'daisy', rarity: 'rare', quantity: 5 },
          { petalId: 'daisy', rarity: 'epic', quantity: 1 },
          { petalId: 'sunflower', rarity: 'epic', quantity: 1 },
        ],
      },
    ],
  },
  custom_ant: {
    name: 'Mite',
    rarity: 'common',
    maxHp: 15,
    radius: 0.25,
    bodyColor: '#dd8c69',
    outlineColor: '#c27756',
    outlineWidth: 0.15,
    mandibleColor: '#9b4622',
    abdomen: {
      offsetFactor: 1.2,
      radiusFactor: 1.4,
    },
    wanderSpeedMin: 0.1,
    wanderSpeedMax: 0.25,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3,
    idleDurationMin: 1,
    idleDurationMax: 2.6,
    lootTables: [
      {
        chance: 0.5,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 1 },
          { petalId: 'daisy', rarity: 'common', quantity: 2 },
          { petalId: 'sunflower', rarity: 'basic', quantity: 2 },
        ],
      },
      {
        chance: 0.01,
        rewards: [
          { petalId: 'rose', rarity: 'rare', quantity: 1 },
          { petalId: 'daisy', rarity: 'epic', quantity: 1 },
        ],
      },
      {
        chance: 0.1,
        rewards: [
          { petalId: 'sunflower', rarity: 'basic', quantity: 10 },
          { petalId: 'rose', rarity: 'basic', quantity: 10 },
          { petalId: 'daisy', rarity: 'basic', quantity: 10 },
        ],
      },
    ],
  },
  caterpillar: {
    name: 'Caterpillar',
    rarity: 'uncommon',
    maxHp: 20,
    radius: 0.48,
    bodyColor: '#5ec94d',
    outlineColor: '#3f9132',
    outlineWidth: 0.12,
    mandibleColor: '#1e1e1e',
    segments: {
      count: 10,
      offset: 0.62,
      size: 0.46,
      eyeSize: 0.09,
    },
    wanderSpeedMin: 0.65,
    wanderSpeedMax: 1.15,
    wanderDurationMin: 2,
    wanderDurationMax: 4.5,
    idleDurationMin: 0.6,
    idleDurationMax: 1.6,
    lootTables: [
      {
        chance: 0.75,
        rewards: [
          { petalId: 'daisy', rarity: 'common', quantity: 2 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.3,
        rewards: [
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
        ],
      },
      {
        chance: 0.08,
        rewards: [
          { petalId: 'daisy', rarity: 'rare', quantity: 1 },
          { petalId: 'rose', rarity: 'rare', quantity: 1 },
          { petalId: 'sunflower', rarity: 'rare', quantity: 1 },
        ],
      },
    ],
  },
  caterpillar_segment: {
    name: 'Caterpillar Segment',
    rarity: 'uncommon',
    maxHp: 7,
    radius: 0.46,
    bodyColor: '#5ec94d',
    outlineColor: '#3f9132',
    outlineWidth: 0.12,
    mandibleColor: '#1e1e1e',
    isSegmentBody: true,
    wanderSpeedMin: 0,
    wanderSpeedMax: 0,
    wanderDurationMin: 1,
    wanderDurationMax: 2,
    idleDurationMin: 1,
    idleDurationMax: 2,
    lootTables: [
      {
        chance: 0.35,
        rewards: [
          { petalId: 'daisy', rarity: 'basic', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 1 },
          { petalId: 'sunflower', rarity: 'basic', quantity: 1 },
        ],
      },
      {
        chance: 0.1,
        rewards: [
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
        ],
      },
    ],
  },
} as const;
