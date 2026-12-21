import {
  ENEMY_DEFINITIONS,
  type EnemyDefinition,
  type EnemyTypeId,
} from './enemies';
import { ENEMY_SPAWN_WEIGHTS } from './map';
import { PETAL_DEFINITIONS, type PetalTypeId } from './petals';
import { RARITY_PROGRESSION, type Rarity } from './rarities';

export interface EnemyDropChanceEntry {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  /** Probability [0..1] of obtaining at least one of this drop when killing this mob. */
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
  /** Combined map drop probability: sum over spawnable mobs of (mobSpawnChance * mobDropChance). */
  readonly overallChance: number;
}

export interface MapSpawnAndDropStats {
  readonly mobs: readonly MapMobSpawnStat[];
  readonly drops: readonly MapOverallDropStat[];
}

function getRarityRank(rarity: Rarity): number {
  const idx = RARITY_PROGRESSION.indexOf(rarity);
  return idx === -1 ? -1 : idx;
}

/**
 * Computes exact per-kill drop probabilities for every (petalId, rarity) on an enemy.
 * Because each loot table rolls independently and selects 1 reward uniformly at random:
 *   P(drop item from table t) = table.chance * (matchingOptionsInTable / totalOptionsInTable)
 *   P(drop item on kill)      = 1 - product_t(1 - P(drop item from table t))
 */
export function computeEnemyDropChances(
  enemy: EnemyDefinition,
): EnemyDropChanceEntry[] {
  const missProbByKey = new Map<
    string,
    { petalId: PetalTypeId; rarity: Rarity; missProb: number }
  >();

  for (const table of enemy.lootTables) {
    if (table.chance <= 0 || table.rewards.length === 0) {
      continue;
    }

    const totalOptions = table.rewards.length;
    const matchCounts = new Map<
      string,
      { petalId: PetalTypeId; rarity: Rarity; count: number }
    >();

    for (const opt of table.rewards) {
      if (opt.quantity <= 0 || !PETAL_DEFINITIONS[opt.petalId]) {
        continue;
      }
      const key = `${opt.petalId}:${opt.rarity}`;
      const existing = matchCounts.get(key);
      if (existing) {
        existing.count++;
      } else {
        matchCounts.set(key, {
          petalId: opt.petalId,
          rarity: opt.rarity,
          count: 1,
        });
      }
    }

    for (const [key, entry] of matchCounts.entries()) {
      const tableDropProb = Math.min(1, table.chance * (entry.count / totalOptions));
      const acc = missProbByKey.get(key);
      if (acc) {
        acc.missProb *= 1 - tableDropProb;
      } else {
        missProbByKey.set(key, {
          petalId: entry.petalId,
          rarity: entry.rarity,
          missProb: 1 - tableDropProb,
        });
      }
    }
  }

  const results: EnemyDropChanceEntry[] = [];
  for (const entry of missProbByKey.values()) {
    const chance = Math.max(0, Math.min(1, 1 - entry.missProb));
    if (chance > 0) {
      results.push({
        petalId: entry.petalId,
        rarity: entry.rarity,
        chance,
      });
    }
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
 * Dynamically calculates every spawnable mob's spawn chance and every map drop's
 * overall combined probability from the live spawn weights and enemy loot tables.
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

    for (const drop of drops) {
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
      if (Math.abs(b.overallChance - a.overallChance) > 1e-9) {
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

/** Formats a probability in [0, 1] as a clean percentage string (e.g. "20%", "4.73%", "0.07%"). */
export function formatChancePercent(chance: number): string {
  const pct = Math.max(0, chance * 100);
  if (pct === 0) {
    return '0%';
  }
  if (pct < 0.01) {
    return `${Number(pct.toFixed(4))}%`;
  }
  return `${Number(pct.toFixed(2))}%`;
}
