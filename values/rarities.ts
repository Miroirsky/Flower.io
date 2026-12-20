// Rarity system: order, damage multipliers, and colors shared across the entire game.

export const DEFAULT_PETAL_RARITY = 'basic' as const;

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
    cardFill: '#f5f5f5',
    cardBorder: '#c4c4c4',
    textColor: '#ffffff',
  },
  common: {
    label: 'Common',
    damageMultiplier: 1.25,
    cardFill: '#c8cdd4',
    cardBorder: '#949ba4',
    textColor: '#d4d9e0',
  },
  uncommon: {
    label: 'Uncommon',
    damageMultiplier: 1.5,
    cardFill: '#7eef6d',
    cardBorder: '#5dc24e',
    textColor: '#7eef6d',
  },
  rare: {
    label: 'Rare',
    damageMultiplier: 1.75,
    cardFill: '#5468e6',
    cardBorder: '#3b4cb5',
    textColor: '#5e78ff',
  },
  epic: {
    label: 'Epic',
    damageMultiplier: 2,
    cardFill: '#a64de6',
    cardBorder: '#7b32b0',
    textColor: '#b966ff',
  },
  legendary: {
    label: 'Legendary',
    damageMultiplier: 2.5,
    cardFill: '#f5c542',
    cardBorder: '#c49622',
    textColor: '#ffd24d',
  },
  mythic: {
    label: 'Mythic',
    damageMultiplier: 3.25,
    cardFill: '#e64545',
    cardBorder: '#b02e2e',
    textColor: '#ff5252',
  },
  divine: {
    label: 'Divine',
    damageMultiplier: 5,
    cardFill: '#9e6238',
    cardBorder: '#734423',
    textColor: '#b87648',
  },
  secret: {
    label: 'Secret',
    damageMultiplier: 10,
    cardFill: '#4a4a4a',
    cardBorder: '#2c2c2c',
    textColor: '#5e5e5e',
  },
} as const;
