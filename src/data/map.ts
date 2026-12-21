import { MAP_ENEMY_SPAWN_WEIGHTS } from '../../values/map';
import { ENEMY_DEFINITIONS, type EnemyTypeId } from './enemies';

export interface EnemySpawnWeightEntry {
  readonly enemyId: EnemyTypeId;
  readonly weight: number;
}

/**
 * Live spawn weights for enemies defined in values/enemies.ts.
 * Updated in-place by configStore when Creative Mode drafts or saved configs apply.
 */
export const ENEMY_SPAWN_WEIGHTS: Record<EnemyTypeId, number> = {
  ...MAP_ENEMY_SPAWN_WEIGHTS,
};

/** Replaces live enemy spawn weights in-place (used by configStore). */
export function applyMapWeightsConfig(
  weights: Readonly<Record<EnemyTypeId, number>>,
): void {
  for (const key of Object.keys(ENEMY_SPAWN_WEIGHTS)) {
    delete ENEMY_SPAWN_WEIGHTS[key];
  }
  for (const [key, value] of Object.entries(weights)) {
    ENEMY_SPAWN_WEIGHTS[key] =
      typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
  }
}

/**
 * Selects an enemy type using cumulative weighted random selection over [0, totalWeight).
 * Returns null if no enemy has a positive finite weight.
 */
export function pickWeightedEnemy(
  weights: Readonly<Partial<Record<EnemyTypeId, number>>>,
  rng: () => number = Math.random,
): EnemyTypeId | null {
  const entries: EnemySpawnWeightEntry[] = [];
  let totalWeight = 0;

  for (const [enemyId, rawWeight] of Object.entries(weights)) {
    if (
      !Object.prototype.hasOwnProperty.call(ENEMY_DEFINITIONS, enemyId) ||
      typeof rawWeight !== 'number' ||
      !Number.isFinite(rawWeight) ||
      rawWeight <= 0
    ) {
      continue;
    }
    entries.push({ enemyId: enemyId as EnemyTypeId, weight: rawWeight });
    totalWeight += rawWeight;
  }

  if (entries.length === 0 || totalWeight <= 0) {
    return null;
  }

  const roll = Math.max(0, Math.min(0.9999999999999999, rng())) * totalWeight;
  let cumulative = 0;

  for (const entry of entries) {
    cumulative += entry.weight;
    if (roll < cumulative) {
      return entry.enemyId;
    }
  }

  return entries[entries.length - 1].enemyId;
}

/** Selects the next enemy to spawn according to live spawn weights. */
export function selectWeightedEnemyType(
  rng: () => number = Math.random,
): EnemyTypeId | null {
  return pickWeightedEnemy(ENEMY_SPAWN_WEIGHTS, rng);
}
