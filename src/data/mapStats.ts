import {
  ENEMY_DEFINITIONS,
  type EnemyDefinition,
  type EnemyTypeId,
} from './enemies';
import { ENEMY_SPAWN_WEIGHTS } from './map';
import { PETAL_DEFINITIONS, type PetalTypeId } from './petals';
import {
  computeRarityPoolProbabilities,
  DEFAULT_PETAL_RARITY,
  getRarityRank,
  RARITY_PROGRESSION,
  type Rarity,
} from './rarities';

export interface EnemyDropChanceEntry {
  readonly petalId: PetalTypeId;
  /** Minimum rarity this petal drops at (for mob tooltips). */
  readonly rarity: Rarity;
  /** Independent probability [0..1] of dropping this petal (at rarity >= minRarity) per kill. */
  readonly chance: number;
}

export interface MapMobSpawnStat {
  readonly enemyId: EnemyTypeId;
  readonly enemy: EnemyDefinition;
  readonly weight: number;
  /** Probability [0..1] that a spawned mob on this map is this mob type. */
  readonly spawnChance: number;
  readonly drops: readonly EnemyDropChanceEntry[];
}

export interface MapOverallDropStat {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  /** Combined map drop probability across all spawnable mobs & random enemy rarities. */
  readonly overallChance: number;
}

export interface MapSpawnAndDropStats {
  readonly mobs: readonly MapMobSpawnStat[];
  readonly drops: readonly MapOverallDropStat[];
}

/**
 * Returns each independent petal drop entry configured on an enemy, sorted by chance descending.
 */
export function computeEnemyDropChances(
  enemy: EnemyDefinition,
): EnemyDropChanceEntry[] {
  const results: EnemyDropChanceEntry[] = [];
  for (const drop of enemy.drops) {
    if (drop.chance <= 0 || !PETAL_DEFINITIONS[drop.petalId]) {
      continue;
    }
    results.push({
      petalId: drop.petalId,
      rarity: drop.minRarity,
      chance: Math.max(0, Math.min(1, drop.chance)),
    });
  }

  results.sort((a, b) => {
    if (Math.abs(b.chance - a.chance) > 1e-9) {
      return b.chance - a.chance;
    }
    const rarityDiff = getRarityRank(b.rarity) - getRarityRank(a.rarity);
    if (rarityDiff !== 0) {
      return rarityDiff;
    }
    const nameA = PETAL_DEFINITIONS[a.petalId]?.name ?? a.petalId;
    const nameB = PETAL_DEFINITIONS[b.petalId]?.name ?? b.petalId;
    return nameA.localeCompare(nameB);
  });

  return results;
}

/**
 * Computes exact per-(petalId, rarity) drop probabilities for an enemy integrated over
 * the random enemy spawn rarity distribution (including the 1.5^rank enemy rarity boost).
 */
export function computeEnemyMarginalRarityDrops(
  enemy: EnemyDefinition,
): { readonly petalId: PetalTypeId; readonly rarity: Rarity; readonly chance: number }[] {
  const baseRarity = RARITY_PROGRESSION[0] ?? DEFAULT_PETAL_RARITY;
  const enemyRarityPool = computeRarityPoolProbabilities(baseRarity);
  const missProbByKey = new Map<
    string,
    { petalId: PetalTypeId; rarity: Rarity; missProb: number }
  >();

  for (const drop of enemy.drops) {
    if (drop.chance <= 0 || !PETAL_DEFINITIONS[drop.petalId]) {
      continue;
    }
    const probByRarity = new Map<Rarity, number>();
    for (const enemyTier of enemyRarityPool) {
      if (enemyTier.probability <= 0) continue;
      const dropPool = computeRarityPoolProbabilities(drop.minRarity, enemyTier.rarity);
      for (const dropTier of dropPool) {
        if (dropTier.probability <= 0) continue;
        const p = enemyTier.probability * drop.chance * dropTier.probability;
        probByRarity.set(dropTier.rarity, (probByRarity.get(dropTier.rarity) ?? 0) + p);
      }
    }

    for (const [rarity, p] of probByRarity.entries()) {
      const key = `${drop.petalId}:${rarity}`;
      const existing = missProbByKey.get(key);
      if (existing) {
        existing.missProb *= 1 - Math.min(1, p);
      } else {
        missProbByKey.set(key, {
          petalId: drop.petalId,
          rarity,
          missProb: 1 - Math.min(1, p),
        });
      }
    }
  }

  const out: { petalId: PetalTypeId; rarity: Rarity; chance: number }[] = [];
  for (const entry of missProbByKey.values()) {
    const chance = Math.max(0, Math.min(1, 1 - entry.missProb));
    if (chance > 0) {
      out.push({ petalId: entry.petalId, rarity: entry.rarity, chance });
    }
  }
  return out;
}

/**
 * Dynamically calculates every spawnable mob's spawn chance and every map drop's
 * overall combined probability across random enemy rarities.
 */
export function computeMapSpawnAndDropStats(): MapSpawnAndDropStats {
  const spawnEntries: { enemyId: EnemyTypeId; enemy: EnemyDefinition; weight: number }[] = [];
  let totalWeight = 0;

  for (const [enemyId, rawWeight] of Object.entries(ENEMY_SPAWN_WEIGHTS)) {
    const enemy = ENEMY_DEFINITIONS[enemyId];
    if (
      !enemy ||
      typeof rawWeight !== 'number' ||
      !Number.isFinite(rawWeight) ||
      rawWeight <= 0
    ) {
      continue;
    }
    spawnEntries.push({ enemyId, enemy, weight: rawWeight });
    totalWeight += rawWeight;
  }

  if (totalWeight <= 0) {
    return { mobs: [], drops: [] };
  }

  const mobs: MapMobSpawnStat[] = [];
  const overallDropsByKey = new Map<
    string,
    { petalId: PetalTypeId; rarity: Rarity; overallChance: number }
  >();

  for (const entry of spawnEntries) {
    const spawnChance = entry.weight / totalWeight;
    const drops = computeEnemyDropChances(entry.enemy);
    mobs.push({
      enemyId: entry.enemyId,
      enemy: entry.enemy,
      weight: entry.weight,
      spawnChance,
      drops,
    });

    const marginalDrops = computeEnemyMarginalRarityDrops(entry.enemy);
    for (const drop of marginalDrops) {
      const contribution = spawnChance * drop.chance;
      if (contribution <= 0) {
        continue;
      }
      const key = `${drop.petalId}:${drop.rarity}`;
      const existing = overallDropsByKey.get(key);
      if (existing) {
        existing.overallChance += contribution;
      } else {
        overallDropsByKey.set(key, {
          petalId: drop.petalId,
          rarity: drop.rarity,
          overallChance: contribution,
        });
      }
    }
  }

  mobs.sort((a, b) => {
    if (Math.abs(b.spawnChance - a.spawnChance) > 1e-9) {
      return b.spawnChance - a.spawnChance;
    }
    return a.enemy.name.localeCompare(b.enemy.name);
  });

  const drops: MapOverallDropStat[] = Array.from(overallDropsByKey.values()).sort(
    (a, b) => {
      if (Math.abs(b.overallChance - a.overallChance) > 1e-12) {
        return b.overallChance - a.overallChance;
      }
      const rarityDiff = getRarityRank(b.rarity) - getRarityRank(a.rarity);
      if (rarityDiff !== 0) {
        return rarityDiff;
      }
      const nameA = PETAL_DEFINITIONS[a.petalId]?.name ?? a.petalId;
      const nameB = PETAL_DEFINITIONS[b.petalId]?.name ?? b.petalId;
      return nameA.localeCompare(nameB);
    },
  );

  return { mobs, drops };
}

/** Formats a probability in [0, 1] as a clean percentage or "1 in N" odds for ultra-rare tiers. */
export function formatChancePercent(chance: number): string {
  const pct = Math.max(0, chance * 100);
  if (pct === 0) {
    return '0%';
  }
  if (pct < 0.0001) {
    const oneIn = Math.round(1 / chance);
    if (oneIn >= 1_000_000) {
      return `1/${Number((oneIn / 1_000_000).toFixed(1))}M`;
    }
    if (oneIn >= 1_000) {
      return `1/${Number((oneIn / 1_000).toFixed(1))}k`;
    }
    return `1/${oneIn}`;
  }
  if (pct < 0.01) {
    return `${Number(pct.toFixed(4))}%`;
  }
  return `${Number(pct.toFixed(2))}%`;
}
