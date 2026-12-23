// Enemy spawning, despawning, health bar styling, and enemy definitions.
// Enemy rarity is rolled randomly at spawn using RARITIES weights (Basic 1 -> Secret 750M),
// scaling radius by 1.15^rank, maxHp by 2^rank, and dividing drop rarity weights by 1.5^rank.
// Each enemy defines an independent list of `drops`: each petal rolls independently at `chance`,
// and its dropped rarity is rolled from `minRarity` upward (weights divided by minRarity weight * 1.5^enemyRank).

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

/** All enemy definitions (base stats at Basic rarity; actual rarity is rolled randomly on spawn). */
export const ENEMIES = {
  baby_ant: {
    name: 'Baby Ant',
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
    drops: [
      { petalId: 'daisy', chance: 0.35, minRarity: 'basic' },
      { petalId: 'sunflower', chance: 0.28, minRarity: 'basic' },
      { petalId: 'rose', chance: 0.22, minRarity: 'basic' },
    ],
  },
  custom_ant: {
    name: 'Mite',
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
    drops: [
      { petalId: 'daisy', chance: 0.5, minRarity: 'basic' },
      { petalId: 'sunflower', chance: 0.45, minRarity: 'basic' },
      { petalId: 'rose', chance: 0.4, minRarity: 'basic' },
    ],
  },
  worker_ant: {
    name: 'Worker Ant',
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
    drops: [
      { petalId: 'sunflower', chance: 0.45, minRarity: 'common' },
      { petalId: 'rose', chance: 0.4, minRarity: 'common' },
      { petalId: 'daisy', chance: 0.55, minRarity: 'basic' },
    ],
  },
  worm: {
    name: 'Worm',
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
    drops: [
      { petalId: 'daisy', chance: 0.5, minRarity: 'common' },
      { petalId: 'sunflower', chance: 0.4, minRarity: 'common' },
      { petalId: 'rose', chance: 0.35, minRarity: 'common' },
    ],
  },
  worm_collar: {
    name: 'Worm Collar',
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
    drops: [
      { petalId: 'daisy', chance: 0.35, minRarity: 'basic' },
      { petalId: 'sunflower', chance: 0.35, minRarity: 'basic' },
      { petalId: 'rose', chance: 0.3, minRarity: 'basic' },
    ],
  },
  worm_segment: {
    name: 'Worm Segment',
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
    drops: [
      { petalId: 'daisy', chance: 0.18, minRarity: 'basic' },
      { petalId: 'sunflower', chance: 0.14, minRarity: 'basic' },
      { petalId: 'rose', chance: 0.12, minRarity: 'basic' },
    ],
  },
  caterpillar: {
    name: 'Caterpillar',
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
    drops: [
      { petalId: 'daisy', chance: 0.55, minRarity: 'uncommon' },
      { petalId: 'sunflower', chance: 0.5, minRarity: 'uncommon' },
      { petalId: 'rose', chance: 0.45, minRarity: 'uncommon' },
    ],
  },
  caterpillar_segment: {
    name: 'Caterpillar Segment',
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
    drops: [
      { petalId: 'daisy', chance: 0.22, minRarity: 'basic' },
      { petalId: 'sunflower', chance: 0.2, minRarity: 'basic' },
      { petalId: 'rose', chance: 0.18, minRarity: 'basic' },
    ],
  },
} as const;
