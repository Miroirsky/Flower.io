// Rarity system: order, spawn/drop odds weights (1 in W), damage multipliers,
// crafting progression/chances, enemy rarity scaling, and colors shared across the entire game.

export const DEFAULT_PETAL_RARITY = 'basic' as const;

/**
 * Per-rank divisor applied to drop rarity weights when killed enemy has rarity rank > 0.
 * Effective divisor = ENEMY_RARITY_DROP_WEIGHT_DIVISOR ^ enemyRarityRank (e.g. Common = 1.5, Uncommon = 1.5^2).
 */
export const ENEMY_RARITY_DROP_WEIGHT_DIVISOR = 1.5;

/** Cumulative enemy size (radius) multiplier per rarity rank above Basic (1.15^rank). */
export const ENEMY_RARITY_SIZE_MULTIPLIER = 1.15;

/** Cumulative enemy max HP multiplier per rarity rank above Basic (2^rank). */
export const ENEMY_RARITY_HP_MULTIPLIER = 2;

/** Ascending rarity progression used for crafting upgrades, enemy spawns, and drop pools. */
export const RARITY_PROGRESSION = [
  'basic',
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'mythic',
  'divine',
  'secret',
] as const;

export const RARITY_DISPLAY_ORDER = [
  'secret',
  'divine',
  'mythic',
  'legendary',
  'epic',
  'rare',
  'uncommon',
  'common',
  'basic',
] as const;

export const RARITIES = {
  basic: {
    label: 'Basic',
    weight: 1,
    damageMultiplier: 1,
    craftSuccessChance: 0.85,
    cardFill: '#f5f5f5',
    cardBorder: '#c4c4c4',
    textColor: '#ffffff',
  },
  common: {
    label: 'Common',
    weight: 4,
    damageMultiplier: 2,
    craftSuccessChance: 0.65,
    cardFill: '#c8cdd4',
    cardBorder: '#949ba4',
    textColor: '#d4d9e0',
  },
  uncommon: {
    label: 'Uncommon',
    weight: 15,
    damageMultiplier: 4,
    craftSuccessChance: 0.45,
    cardFill: '#7eef6d',
    cardBorder: '#5dc24e',
    textColor: '#7eef6d',
  },
  rare: {
    label: 'Rare',
    weight: 75,
    damageMultiplier: 8,
    craftSuccessChance: 0.225,
    cardFill: '#5468e6',
    cardBorder: '#3b4cb5',
    textColor: '#5e78ff',
  },
  epic: {
    label: 'Epic',
    weight: 425,
    damageMultiplier: 16,
    craftSuccessChance: 0.105,
    cardFill: '#a64de6',
    cardBorder: '#7b32b0',
    textColor: '#b966ff',
  },
  legendary: {
    label: 'Legendary',
    weight: 3000,
    damageMultiplier: 32,
    craftSuccessChance: 0.055,
    cardFill: '#f5c542',
    cardBorder: '#c49622',
    textColor: '#ffd24d',
  },
  mythic: {
    label: 'Mythic',
    weight: 125000,
    damageMultiplier: 64,
    craftSuccessChance: 0.022,
    cardFill: '#e64545',
    cardBorder: '#b02e2e',
    textColor: '#ff5252',
  },
  divine: {
    label: 'Divine',
    weight: 45000000,
    damageMultiplier: 128,
    craftSuccessChance: 0.0065,
    cardFill: '#9e6238',
    cardBorder: '#734423',
    textColor: '#b87648',
  },
  secret: {
    label: 'Secret',
    weight: 750000000,
    damageMultiplier: 256,
    craftSuccessChance: 0.0022,
    cardFill: '#4a4a4a',
    cardBorder: '#2c2c2c',
    textColor: '#5e5e5e',
  },
} as const;
