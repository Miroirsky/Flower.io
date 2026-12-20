export type Rarity = 'common' | 'unusual' | 'rare';

export interface RarityMeta {
  readonly id: Rarity;
  readonly label: string;
  /** Fill color for inventory / petal bar cards (CSS hex). */
  readonly cardFill: string;
  /** Thick border color for inventory / petal bar cards (CSS hex). */
  readonly cardBorder: string;
  /** Section header & label text color (CSS hex). */
  readonly textColor: string;
  /** Numeric colors for PixiJS rendering. */
  readonly cardFillHex: number;
  readonly cardBorderHex: number;
  readonly textColorHex: number;
}

/** Display order of rarity sections inside the inventory menu. */
export const INVENTORY_RARITY_ORDER: readonly Rarity[] = [
  'rare',
  'unusual',
  'common',
];

export const RARITY_META: Record<Rarity, RarityMeta> = {
  rare: {
    id: 'rare',
    label: 'Rare',
    cardFill: '#545ce3',
    cardBorder: '#4147b8',
    textColor: '#5660f0',
    cardFillHex: 0x545ce3,
    cardBorderHex: 0x4147b8,
    textColorHex: 0x5660f0,
  },
  unusual: {
    id: 'unusual',
    label: 'Unusual',
    cardFill: '#f2e066',
    cardBorder: '#c4b44b',
    textColor: '#ffe65d',
    cardFillHex: 0xf2e066,
    cardBorderHex: 0xc4b44b,
    textColorHex: 0xffe65d,
  },
  common: {
    id: 'common',
    label: 'Common',
    cardFill: '#7eef6d',
    cardBorder: '#63c255',
    textColor: '#7eef6d',
    cardFillHex: 0x7eef6d,
    cardBorderHex: 0x63c255,
    textColorHex: 0x7eef6d,
  },
};
