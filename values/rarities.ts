// Rarity system: order, damage multipliers, crafting progression/chances, and colors shared across the entire game.

export const DEFAULT_PETAL_RARITY = 'basic' as const;

/** Ascending rarity progression used when crafting petals into the next tier. */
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
    damageMultiplier: 1,
    craftSuccessChance: 0.85,
    cardFill: '#f5f5f5',
    cardBorder: '#c4c4c4',
    textColor: '#ffffff',
  },
  common: {
    label: 'Common',
    damageMultiplier: 1.5,
    craftSuccessChance: 0.65,
    cardFill: '#c8cdd4',
    cardBorder: '#949ba4',
    textColor: '#d4d9e0',
  },
  uncommon: {
    label: 'Uncommon',
    damageMultiplier: 2.25,
    craftSuccessChance: 0.45,
    cardFill: '#7eef6d',
    cardBorder: '#5dc24e',
    textColor: '#7eef6d',
  },
  rare: {
    label: 'Rare',
    damageMultiplier: 4.5,
    craftSuccessChance: 0.225,
    cardFill: '#5468e6',
    cardBorder: '#3b4cb5',
    textColor: '#5e78ff',
  },
  epic: {
    label: 'Epic',
    damageMultiplier: 7,
    craftSuccessChance: 0.085,
    cardFill: '#a64de6',
    cardBorder: '#7b32b0',
    textColor: '#b966ff',
  },
  legendary: {
    label: 'Legendary',
    damageMultiplier: 10,
    craftSuccessChance: 0.04,
    cardFill: '#f5c542',
    cardBorder: '#c49622',
    textColor: '#ffd24d',
  },
  mythic: {
    label: 'Mythic',
    damageMultiplier: 15,
    craftSuccessChance: 0.015,
    cardFill: '#e64545',
    cardBorder: '#b02e2e',
    textColor: '#ff5252',
  },
  divine: {
    label: 'Divine',
    damageMultiplier: 35,
    craftSuccessChance: 0.0065,
    cardFill: '#9e6238',
    cardBorder: '#734423',
    textColor: '#b87648',
  },
  secret: {
    label: 'Secret',
    damageMultiplier: 100,
    craftSuccessChance: 0.0022,
    cardFill: '#4a4a4a',
    cardBorder: '#2c2c2c',
    textColor: '#5e5e5e',
  },
} as const;
