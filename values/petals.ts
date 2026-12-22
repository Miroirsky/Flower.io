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
    damage: 2,
    cooldown: 3.5,
    radius: 0.25,
    rotation: 180,
    offset: 0.7,
    size: 3,
    collisionBox: {
      offsetX: 0,
      offsetY: -0.07,
      width: 0.65,
      height: 1.42,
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
    cooldown: 0.75,
    radius: 0.17,
    rotation: 180,
    offset: 0.75,
    size: 2,
    collisionBox: {
      offsetX: 0,
      offsetY: -0.06,
      width: 0.48,
      height: 1.02,
    },
    fillColor: '#e64545',
    outlineColor: '#b92b2b',
    outlineWidth: 0.055,
    tip: 'Good for quick damaging but low damage per hit.',
    description: 'A classic flower known for its beauty and fragrance.',
  },
  custom_petal: {
    name: 'Daisy',
    damage: 0.05,
    cooldown: 0.05,
    radius: 0.125,
    rotation: 0,
    offset: 1.15,
    size: 0.44,
    collisionBox: {
      offsetX: 0,
      offsetY: 0,
      width: 0.44,
      height: 0.44,
    },
    fillColor: '#ffffff',
    outlineColor: '#dedede',
    outlineWidth: 0.035,
    tip: 'Really fast but weak (good for farming weak ennemies)',
    description: 'The petal of one of the most commond flower.',
  },
} as const;
