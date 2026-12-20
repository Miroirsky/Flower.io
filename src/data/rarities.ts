import {
  DEFAULT_PETAL_RARITY as DEFAULT_PETAL_RARITY_VALUE,
  RARITIES,
  RARITY_DISPLAY_ORDER,
} from '../../values/rarities';
import { hexToNumber } from '../utils/color';

export type Rarity = keyof typeof RARITIES;

export interface RarityMeta {
  readonly id: Rarity;
  readonly label: string;
  /** Multiplier applied to a petal's base damage. */
  readonly damageMultiplier: number;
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

/** Default rarity assigned to petals when no explicit rarity is specified. */
export const DEFAULT_PETAL_RARITY: Rarity = DEFAULT_PETAL_RARITY_VALUE;

/** Display order of rarity sections inside the inventory menu. */
export const INVENTORY_RARITY_ORDER: readonly Rarity[] = RARITY_DISPLAY_ORDER;

export const RARITY_META: Record<Rarity, RarityMeta> = (
  Object.keys(RARITIES) as Rarity[]
).reduce(
  (acc, key) => {
    const raw = RARITIES[key];
    acc[key] = {
      id: key,
      label: raw.label,
      damageMultiplier: raw.damageMultiplier,
      cardFill: raw.cardFill,
      cardBorder: raw.cardBorder,
      textColor: raw.textColor,
      cardFillHex: hexToNumber(raw.cardFill),
      cardBorderHex: hexToNumber(raw.cardBorder),
      textColorHex: hexToNumber(raw.textColor),
    };
    return acc;
  },
  {} as Record<Rarity, RarityMeta>,
);

export function isValidRarity(value: string): value is Rarity {
  return Object.prototype.hasOwnProperty.call(RARITY_META, value);
}

export function getRarityDamageMultiplier(rarity: Rarity): number {
  return RARITY_META[rarity].damageMultiplier;
}
