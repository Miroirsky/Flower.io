import {
  DEFAULT_PETAL_RARITY as DEFAULT_PETAL_RARITY_VALUE,
  ENEMY_RARITY_DROP_WEIGHT_DIVISOR,
  ENEMY_RARITY_HP_MULTIPLIER,
  ENEMY_RARITY_SIZE_MULTIPLIER,
  RARITIES,
  RARITY_DISPLAY_ORDER,
  RARITY_PROGRESSION as RARITY_PROGRESSION_VALUE,
} from '../../values/rarities';
import { hexToNumber } from '../utils/color';

export {
  ENEMY_RARITY_DROP_WEIGHT_DIVISOR,
  ENEMY_RARITY_HP_MULTIPLIER,
  ENEMY_RARITY_SIZE_MULTIPLIER,
};

export type Rarity = string;

export interface EditableRarityConfig {
  label: string;
  /** Spawn & drop odds weight ("1 in weight", e.g. Basic = 1, Common = 4, Uncommon = 15, Secret = 750000000). */
  weight: number;
  damageMultiplier: number;
  craftSuccessChance: number;
  cardFill: string;
  cardBorder: string;
  textColor: string;
}

export interface RarityMeta {
  readonly id: Rarity;
  readonly label: string;
  /** Configurable spawn & drop rarity weight ("1 in weight"). */
  readonly weight: number;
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

export interface RarityPoolEntry {
  readonly rarity: Rarity;
  /** Divided weight (rawWeight / (minRarityWeight * 1.5^enemyRank)). */
  readonly effectiveWeight: number;
  /** Exact probability [0..1] of rolling this rarity from the pool. */
  readonly probability: number;
}

/** Default rarity assigned to petals when no explicit rarity is specified. */
export let DEFAULT_PETAL_RARITY: Rarity = DEFAULT_PETAL_RARITY_VALUE;

/** Ascending rarity progression used for crafting upgrades, enemy spawns, and drop pools. */
export const RARITY_PROGRESSION: Rarity[] = [...RARITY_PROGRESSION_VALUE];

/** Display order of rarity sections inside the inventory & craft menus (highest to lowest). */
export const INVENTORY_RARITY_ORDER: Rarity[] = [...RARITY_DISPLAY_ORDER];

export const RARITY_META: Record<Rarity, RarityMeta> = {};

function buildRarityMeta(id: Rarity, raw: EditableRarityConfig): RarityMeta {
  const safeWeight =
    typeof raw.weight === 'number' && Number.isFinite(raw.weight) && raw.weight > 0
      ? raw.weight
      : 1;
  return {
    id,
    label: raw.label,
    weight: safeWeight,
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

/** Returns 0-based rarity rank (Basic = 0, Common = 1, Uncommon = 2, ...). */
export function getRarityRank(rarity: Rarity): number {
  const idx = RARITY_PROGRESSION.indexOf(rarity);
  return idx >= 0 ? idx : 0;
}

/** Returns the configurable "1 in W" weight for a rarity (default 1). */
export function getRarityWeight(rarity: Rarity): number {
  const w = RARITY_META[rarity]?.weight;
  return typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 1;
}

export function getRarityDamageMultiplier(rarity: Rarity): number {
  return RARITY_META[rarity]?.damageMultiplier ?? 1;
}

/** Cumulative enemy size (radius) multiplier: 1.15 ^ rank. */
export function getEnemyRaritySizeMultiplier(rarity: Rarity): number {
  return Math.pow(ENEMY_RARITY_SIZE_MULTIPLIER, getRarityRank(rarity));
}

/** Cumulative enemy max HP multiplier: 2 ^ rank. */
export function getEnemyRarityHpMultiplier(rarity: Rarity): number {
  return Math.pow(ENEMY_RARITY_HP_MULTIPLIER, getRarityRank(rarity));
}

/**
 * Computes the rarity probability distribution for a pool starting at `minRarity`,
 * optionally boosted by the slain enemy's rarity (`÷ 1.5^enemyRank`).
 *
 * - Rarities strictly below `minRarity` are excluded.
 * - Remaining weights are divided by `weight(minRarity) * (1.5 ^ enemyRank)`.
 * - Resolved top-down (rarest → minRarity) using `1 / effectiveWeight` odds,
 *   guaranteeing a floor at `minRarity` (or any higher rarity whose effective weight <= 1).
 */
export function computeRarityPoolProbabilities(
  minRarity: Rarity = DEFAULT_PETAL_RARITY,
  enemyRarity?: Rarity,
): RarityPoolEntry[] {
  if (RARITY_PROGRESSION.length === 0) {
    return [];
  }

  const minIdx = Math.max(0, RARITY_PROGRESSION.indexOf(minRarity));
  const resolvedMinRarity = RARITY_PROGRESSION[minIdx];
  const minWeight = getRarityWeight(resolvedMinRarity);
  const enemyRank = enemyRarity ? getRarityRank(enemyRarity) : 0;
  const enemyDivisor = Math.pow(ENEMY_RARITY_DROP_WEIGHT_DIVISOR, enemyRank);
  const totalDivisor = Math.max(1e-12, minWeight * enemyDivisor);

  const eligible = RARITY_PROGRESSION.slice(minIdx);
  const probs = new Array<number>(eligible.length).fill(0);
  const effWeights = new Array<number>(eligible.length);

  for (let i = 0; i < eligible.length; i++) {
    effWeights[i] = getRarityWeight(eligible[i]) / totalDivisor;
  }

  // Cascade from rarest down to minRarity: each tier has chance 1 / effectiveWeight
  let remaining = 1;
  for (let i = eligible.length - 1; i >= 0; i--) {
    if (remaining <= 0) {
      probs[i] = 0;
      continue;
    }
    const ew = effWeights[i];
    if (i === 0 || ew <= 1) {
      probs[i] = remaining;
      remaining = 0;
    } else {
      const stepP = 1 / ew;
      probs[i] = remaining * stepP;
      remaining *= 1 - stepP;
    }
  }

  const out: RarityPoolEntry[] = new Array(eligible.length);
  for (let i = 0; i < eligible.length; i++) {
    out[i] = {
      rarity: eligible[i],
      effectiveWeight: effWeights[i],
      probability: probs[i],
    };
  }
  return out;
}

/**
 * Rolls a random rarity from the pool starting at `minRarity`,
 * boosted by `enemyRarity` (`÷ 1.5^enemyRank`).
 */
export function rollRarityFromPool(
  minRarity: Rarity = DEFAULT_PETAL_RARITY,
  enemyRarity?: Rarity,
  rng: () => number = Math.random,
): Rarity {
  const pool = computeRarityPoolProbabilities(minRarity, enemyRarity);
  if (pool.length === 0) {
    return DEFAULT_PETAL_RARITY;
  }

  // Evaluate from rarest down to minRarity for maximum floating-point precision on ultra-rare tiers (e.g. 1 / 750M)
  for (let i = pool.length - 1; i >= 0; i--) {
    const entry = pool[i];
    if (i === 0 || entry.effectiveWeight <= 1) {
      return entry.rarity;
    }
    if (rng() < 1 / entry.effectiveWeight) {
      return entry.rarity;
    }
  }
  return pool[0].rarity;
}

/**
 * Rolls a random spawn rarity for an enemy using the configured rarity weights
 * (Basic 1, Common 4, Uncommon 15, Rare 75, Epic 425, Legendary 3000, Mythic 125000, Divine 45M, Secret 750M).
 */
export function rollEnemySpawnRarity(rng: () => number = Math.random): Rarity {
  const baseRarity = RARITY_PROGRESSION[0] ?? DEFAULT_PETAL_RARITY;
  return rollRarityFromPool(baseRarity, undefined, rng);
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

/** Formats a rarity "1 in W" weight cleanly (e.g. "1", "5", "28.3", "3k", "45M"). */
export function formatRarityWeight(weight: number): string {
  if (!Number.isFinite(weight) || weight <= 1) {
    return '1';
  }
  if (weight >= 1_000_000) {
    const m = weight / 1_000_000;
    return `${Number(m.toFixed(m >= 100 ? 0 : 2))}M`;
  }
  if (weight >= 10_000) {
    const k = weight / 1_000;
    return `${Number(k.toFixed(k >= 100 ? 0 : 1))}k`;
  }
  return String(Number(weight.toFixed(weight < 100 ? 1 : 0)));
}
