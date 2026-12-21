import {
  DEFAULT_PETAL_RARITY as DEFAULT_PETAL_RARITY_VALUE,
  RARITIES,
  RARITY_DISPLAY_ORDER,
  RARITY_PROGRESSION as RARITY_PROGRESSION_VALUE,
} from '../../values/rarities';
import { hexToNumber } from '../utils/color';

export type Rarity = keyof typeof RARITIES;

export interface RarityMeta {
  readonly id: Rarity;
  readonly label: string;
  /** Multiplier applied to a petal's base damage. */
  readonly damageMultiplier: number;
  /** Craft success probability in [0, 1] when crafting 5 petals of this rarity. */
  readonly craftSuccessChance: number;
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

/** Ascending rarity progression used for crafting upgrades. */
export const RARITY_PROGRESSION: readonly Rarity[] = RARITY_PROGRESSION_VALUE;

/** Display order of rarity sections inside the inventory & craft menus. */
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
      craftSuccessChance: raw.craftSuccessChance,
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

/** Returns the next rarity tier in RARITY_PROGRESSION, or null if already at the highest tier. */
export function getNextRarity(rarity: Rarity): Rarity | null {
  const index = RARITY_PROGRESSION.indexOf(rarity);
  if (index === -1 || index + 1 >= RARITY_PROGRESSION.length) {
    return null;
  }
  return RARITY_PROGRESSION[index + 1];
}

/** Returns the configured crafting success probability (0..1) for the given input rarity. */
export function getCraftSuccessChance(rarity: Rarity): number {
  const chance = RARITY_META[rarity].craftSuccessChance;
  return Number.isFinite(chance) ? Math.max(0, Math.min(1, chance)) : 0;
}

/** Returns true if petals of this rarity can be crafted into a higher tier. */
export function canCraftRarity(rarity: Rarity): boolean {
  return getNextRarity(rarity) !== null;
}

/** Formats a craft success probability (0..1) into a clean percentage string (e.g. "22.5%", "0.65%"). */
export function formatCraftSuccessChance(chance: number): string {
  const pct = Math.round(chance * 100 * 10000) / 10000;
  return `${pct}%`;
}
