// Enemy spawning, despawning, health bar styling, and enemy definitions.
// Loot tables are mathematically balanced against enemy HP, cascade segment kills,
// petal DPS (Sunflower 1.0, Rose 1.52, Daisy 0.20 homing), crafting conversion rates
// (Basic->Common 5.18x, Common->Uncommon 5.54x, Uncommon->Rare 6.22x, Rare->Epic 8.44x),
// and map spawn weights for a smooth middle-speed progression.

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
    // ~1.41 Basic-eq/kill (~0.28/HP) — reliable starter farm
    lootTables: [
      {
        chance: 0.72,
        rewards: [
          { petalId: 'daisy', rarity: 'basic', quantity: 1 },
          { petalId: 'sunflower', rarity: 'basic', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 1 },
        ],
      },
      {
        chance: 0.1,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.006,
        rewards: [
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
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
    // ~4.85 Basic-eq/kill (~0.32/HP) — steady early-Common step up from Baby Ant
    lootTables: [
      {
        chance: 0.65,
        rewards: [
          { petalId: 'daisy', rarity: 'basic', quantity: 2 },
          { petalId: 'sunflower', rarity: 'basic', quantity: 2 },
          { petalId: 'rose', rarity: 'basic', quantity: 2 },
        ],
      },
      {
        chance: 0.38,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.055,
        rewards: [
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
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
    // ~9.26 Basic-eq/kill (~0.37/HP) — core Common/Uncommon farm target with Rare chase
    lootTables: [
      {
        chance: 0.45,
        rewards: [
          { petalId: 'sunflower', rarity: 'basic', quantity: 2 },
          { petalId: 'rose', rarity: 'basic', quantity: 2 },
          { petalId: 'daisy', rarity: 'basic', quantity: 2 },
        ],
      },
      {
        chance: 0.55,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.13,
        rewards: [
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
        ],
      },
      {
        chance: 0.01,
        rewards: [
          { petalId: 'sunflower', rarity: 'rare', quantity: 1 },
          { petalId: 'rose', rarity: 'rare', quantity: 1 },
          { petalId: 'daisy', rarity: 'rare', quantity: 1 },
        ],
      },
    ],
  },
  worm: {
    name: 'Worm',
    rarity: 'common',
    maxHp: 18,
    radius: 0.52,
    bodyColor: '#d98a7c',
    outlineColor: '#a65d50',
    outlineWidth: 0.1,
    mandibleColor: '#1e1e1e',
    segments: {
      count: 6,
      offset: 0.96,
      size: 0.5,
      eyeSize: 0.11,
      segmentTypeId: 'worm_segment',
      firstSegmentTypeId: 'worm_collar',
    },
    wanderSpeedMin: 1.2,
    wanderSpeedMax: 1.9,
    wanderDurationMin: 1.8,
    wanderDurationMax: 3.8,
    idleDurationMin: 0.7,
    idleDurationMax: 1.8,
    // Head ~7.40 + Collar ~1.92 + 5x Segment ~3.57 = ~12.89 Basic-eq full chain
    lootTables: [
      {
        chance: 0.6,
        rewards: [
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.1,
        rewards: [
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
        ],
      },
      {
        chance: 0.008,
        rewards: [
          { petalId: 'daisy', rarity: 'rare', quantity: 1 },
          { petalId: 'sunflower', rarity: 'rare', quantity: 1 },
          { petalId: 'rose', rarity: 'rare', quantity: 1 },
        ],
      },
    ],
  },
  worm_collar: {
    name: 'Worm Collar',
    rarity: 'common',
    maxHp: 10,
    radius: 0.52,
    bodyColor: '#9c5246',
    outlineColor: '#70352b',
    outlineWidth: 0.1,
    mandibleColor: '#1e1e1e',
    isSegmentBody: true,
    wanderSpeedMin: 0,
    wanderSpeedMax: 0,
    wanderDurationMin: 1,
    wanderDurationMax: 2,
    idleDurationMin: 1,
    idleDurationMax: 2,
    // Darker segment right after Worm head (~1.92 Basic-eq)
    lootTables: [
      {
        chance: 0.45,
        rewards: [
          { petalId: 'daisy', rarity: 'basic', quantity: 1 },
          { petalId: 'sunflower', rarity: 'basic', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 1 },
        ],
      },
      {
        chance: 0.2,
        rewards: [
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.015,
        rewards: [
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
        ],
      },
    ],
  },
  worm_segment: {
    name: 'Worm Segment',
    rarity: 'common',
    maxHp: 8,
    radius: 0.5,
    bodyColor: '#d98a7c',
    outlineColor: '#a65d50',
    outlineWidth: 0.1,
    mandibleColor: '#1e1e1e',
    isSegmentBody: true,
    wanderSpeedMin: 0,
    wanderSpeedMax: 0,
    wanderDurationMin: 1,
    wanderDurationMax: 2,
    idleDurationMin: 1,
    idleDurationMax: 2,
    // Trailing Worm segment (~0.71 Basic-eq each x 5 = ~3.57)
    lootTables: [
      {
        chance: 0.3,
        rewards: [
          { petalId: 'daisy', rarity: 'basic', quantity: 1 },
          { petalId: 'sunflower', rarity: 'basic', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 1 },
        ],
      },
      {
        chance: 0.08,
        rewards: [
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
        ],
      },
    ],
  },
  caterpillar: {
    name: 'Caterpillar',
    rarity: 'uncommon',
    maxHp: 50,
    radius: 1,
    bodyColor: '#5ec94d',
    outlineColor: '#3f9132',
    outlineWidth: 0.12,
    mandibleColor: '#1e1e1e',
    segments: {
      count: 10,
      offset: 1.89,
      size: 1,
      eyeSize: 0.2,
      segmentTypeId: 'caterpillar_segment',
    },
    wanderSpeedMin: 2,
    wanderSpeedMax: 3,
    wanderDurationMin: 2,
    wanderDurationMax: 4.5,
    idleDurationMin: 0.6,
    idleDurationMax: 1.6,
    // Head ~35.58 + 10x Segment ~16.80 = ~52.4 Basic-eq full chain (~4x Worm)
    lootTables: [
      {
        chance: 0.8,
        rewards: [
          { petalId: 'daisy', rarity: 'common', quantity: 2 },
          { petalId: 'sunflower', rarity: 'common', quantity: 2 },
          { petalId: 'rose', rarity: 'common', quantity: 2 },
        ],
      },
      {
        chance: 0.4,
        rewards: [
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
        ],
      },
      {
        chance: 0.055,
        rewards: [
          { petalId: 'daisy', rarity: 'rare', quantity: 1 },
          { petalId: 'sunflower', rarity: 'rare', quantity: 1 },
          { petalId: 'rose', rarity: 'rare', quantity: 1 },
        ],
      },
      {
        chance: 0.004,
        rewards: [
          { petalId: 'daisy', rarity: 'epic', quantity: 1 },
          { petalId: 'sunflower', rarity: 'epic', quantity: 1 },
          { petalId: 'rose', rarity: 'epic', quantity: 1 },
        ],
      },
    ],
  },
  caterpillar_segment: {
    name: 'Caterpillar Segment',
    rarity: 'uncommon',
    maxHp: 20,
    radius: 0.97,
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
    // Trailing Caterpillar segment (~1.68 Basic-eq each x 10 = ~16.80)
    lootTables: [
      {
        chance: 0.28,
        rewards: [
          { petalId: 'daisy', rarity: 'basic', quantity: 1 },
          { petalId: 'sunflower', rarity: 'basic', quantity: 1 },
          { petalId: 'rose', rarity: 'basic', quantity: 1 },
        ],
      },
      {
        chance: 0.16,
        rewards: [
          { petalId: 'daisy', rarity: 'common', quantity: 1 },
          { petalId: 'sunflower', rarity: 'common', quantity: 1 },
          { petalId: 'rose', rarity: 'common', quantity: 1 },
        ],
      },
      {
        chance: 0.02,
        rewards: [
          { petalId: 'daisy', rarity: 'uncommon', quantity: 1 },
          { petalId: 'sunflower', rarity: 'uncommon', quantity: 1 },
          { petalId: 'rose', rarity: 'uncommon', quantity: 1 },
        ],
      },
    ],
  },
} as const;
