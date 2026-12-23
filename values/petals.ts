// Petal orbit settings, HUD slot count, starting loadout, and individual petal base stats.

/** Number of slots in the bottom HUD petal bar. */
export const PETAL_BAR_SLOT_COUNT = 5;

/** Distance from player center to orbiting petals (world units). */
export const PETAL_ORBIT_RADIUS = 1.15;

/** Orbit rotation speed in degrees per second. */
export const PETAL_ROTATION_SPEED_DEG_PER_SEC = 30;

/** Duration (seconds) of the pop-in scale animation when a petal respawns. */
export const PETAL_RESPAWN_POP_DURATION = 0.24;

/** Starting equipped petals used only when no saved inventory exists (null = empty slot). */
export const STARTING_EQUIPPED_PETALS = [
  'sunflower',
  'sunflower',
  'sunflower',
  'rose',
  null,
] as const;

/** Starting unequipped petals in the inventory used only when no saved inventory exists. */
export const STARTING_INVENTORY_PETALS = [
  { petalId: 'rose', count: 1 },
] as const;

/** Base petal definitions. Final damage = base damage * rarity damageMultiplier. */
export const PETALS = {
  sunflower: {
    name: 'Sunflower',
    damage: 1,
    cooldown: 1,
    radius: 0.25,
    rotation: 180,
    offset: 0.7,
    size: 3,
    collisionBox: {
      offsetX: 0,
      offsetY: -0.172,
      width: 0.266,
      height: 0.523,
    },
    icon: {
      size: 2.5,
      offsetX: 0,
      offsetY: 0.02,
      rotation: -150,
    },
    fillColor: '#ffdf3b',
    outlineColor: '#cbb12d',
    outlineWidth: 0.055,
    tip: 'A balanced flower with moderate damage and cooldown.',
    description: 'A cheerful flower that radiates warmth and positivity.',
  },
  rose: {
    name: 'Rose',
    damage: 0.5,
    cooldown: 0.33,
    radius: 0.17,
    rotation: 180,
    offset: 0.75,
    size: 2,
    collisionBox: {
      offsetX: 0,
      offsetY: -0.19,
      width: 0.214,
      height: 0.448,
    },
    icon: {
      size: 2.35,
      offsetX: 0,
      offsetY: 0.06,
      rotation: -150,
    },
    fillColor: '#e64545',
    outlineColor: '#b92b2b',
    outlineWidth: 0.055,
    tip: 'Good for quick damaging but low damage per hit.',
    description: 'A classic flower known for its beauty and fragrance.',
  },
  custom_petal: {
    name: 'Daisy',
    damage: 0.2,
    cooldown: 1,
    radius: 0.125,
    rotation: 180,
    offset: 0.7,
    size: 1.5,
    collisionBox: {
      offsetX: 0,
      offsetY: 0.087,
      width: 0.203,
      height: 0.207,
    },
    icon: {
      size: 2.4,
      offsetX: 0,
      offsetY: 0,
      rotation: -150,
    },
    special: {
      detectionRange: 6,
      maxRange: 8,
      chaseSpeed: 12,
      launchTime: 0.17,
      launchSize: 0.5,
    },
    fillColor: '#ffffff',
    outlineColor: '#e6e6e6',
    outlineWidth: 0.5,
    tip: 'Really fast but weak (good for farming weak ennemies)',
    description: 'The petal of one of the most commond flower.',
  },
} as const;
