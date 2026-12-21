import {
  DEFAULT_PETAL_RARITY as DEFAULT_PETAL_RARITY_VALUE,
  RARITIES,
  RARITY_DISPLAY_ORDER,
  RARITY_PROGRESSION as RARITY_PROGRESSION_VALUE,
} from '../../values/rarities';
import { hexToNumber } from '../utils/color';

export type Rarity = string;

export interface EditableRarityConfig {
  label: string;
  damageMultiplier: number;
  craftSuccessChance: number;
  cardFill: string;
  cardBorder: string;
  textColor: string;
}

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
export let DEFAULT_PETAL_RARITY: Rarity = DEFAULT_PETAL_RARITY_VALUE;

/** Ascending rarity progression used for crafting upgrades. */
export const RARITY_PROGRESSION: Rarity[] = [...RARITY_PROGRESSION_VALUE];

/** Display order of rarity sections inside the inventory & craft menus (highest to lowest). */
export const INVENTORY_RARITY_ORDER: Rarity[] = [...RARITY_DISPLAY_ORDER];

export const RARITY_META: Record<Rarity, RarityMeta> = {};

function buildRarityMeta(id: Rarity, raw: EditableRarityConfig): RarityMeta {
  return {
    id,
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
}

/** Replaces the live rarity registry in-place from a snapshot (used by configStore). */
export function applyRaritiesConfig(config: {
  readonly defaultRarity: Rarity;
  readonly progression: readonly Rarity[];
  readonly items: Readonly<Record<Rarity, EditableRarityConfig>>;
}): void {
  for (const key of Object.keys(RARITY_META)) {
    delete RARITY_META[key];
  }

  for (const [key, raw] of Object.entries(config.items)) {
    RARITY_META[key] = buildRarityMeta(key, raw);
  }

  const validProgression = config.progression.filter((id) =>
    Object.prototype.hasOwnProperty.call(RARITY_META, id),
  );
  for (const key of Object.keys(RARITY_META)) {
    if (!validProgression.includes(key)) {
      validProgression.push(key);
    }
  }

  RARITY_PROGRESSION.length = 0;
  RARITY_PROGRESSION.push(...validProgression);

  INVENTORY_RARITY_ORDER.length = 0;
  INVENTORY_RARITY_ORDER.push(...[...validProgression].reverse());

  DEFAULT_PETAL_RARITY = Object.prototype.hasOwnProperty.call(
    RARITY_META,
    config.defaultRarity,
  )
    ? config.defaultRarity
    : (RARITY_PROGRESSION[0] ?? DEFAULT_PETAL_RARITY_VALUE);
}

// Initialize from built-in values/rarities.ts defaults
applyRaritiesConfig({
  defaultRarity: DEFAULT_PETAL_RARITY_VALUE,
  progression: [...RARITY_PROGRESSION_VALUE],
  items: RARITIES as unknown as Record<Rarity, EditableRarityConfig>,
});

export function isValidRarity(value: string): value is Rarity {
  return Object.prototype.hasOwnProperty.call(RARITY_META, value);
}

export function getRarityDamageMultiplier(rarity: Rarity): number {
  return RARITY_META[rarity]?.damageMultiplier ?? 1;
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
  const chance = RARITY_META[rarity]?.craftSuccessChance ?? 0;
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
