import { ENEMIES, ENEMY_DESIGNS as DEFAULT_ENEMY_DESIGNS } from '../../values/enemies';
import {
  cloneEditableEnemyDesign,
  computeDesignBoundingRadius,
  computeDesignHeadRadius,
  createStarterEnemyDesign,
  type EditableEnemyDesign,
  type EnemyDesign,
  type EnemyDesignId,
} from './enemyDesign';
import type { PetalTypeId } from './petals';
import {
  DEFAULT_PETAL_RARITY,
  rollRarityFromPool,
  type Rarity,
} from './rarities';

export type EnemyTypeId = string;

export interface EditableEnemyDropEntry {
  petalId: PetalTypeId;
  /** Independent drop probability in [0, 1]. */
  chance: number;
  /** Minimum rarity this petal can drop at (rarities below this are excluded). */
  minRarity: Rarity;
}

export interface EnemyDropEntry {
  readonly petalId: PetalTypeId;
  /** Independent drop probability in [0, 1]. */
  readonly chance: number;
  /** Minimum rarity this petal can drop at (rarities below this are excluded). */
  readonly minRarity: Rarity;
}

export interface RolledLootDrop {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly quantity: number;
}

export interface EditableEnemyConfig {
  name: string;
  /** Base max HP at Basic rarity (scaled by 2^rarityRank on spawn). */
  maxHp: number;
  /** Reusable design IDs assigned to this enemy (one is chosen on spawn). */
  designIds: EnemyDesignId[];
  wanderSpeedMin: number;
  wanderSpeedMax: number;
  wanderDurationMin: number;
  wanderDurationMax: number;
  idleDurationMin: number;
  idleDurationMax: number;
  /** Independent per-petal drops rolled on death. */
  drops: EditableEnemyDropEntry[];
}

export interface EnemyDefinition {
  readonly id: EnemyTypeId;
  readonly name: string;
  /** Base max HP at Basic rarity (multiplied by 2^rarityRank per spawned instance). */
  readonly maxHp: number;
  /** Computed base head radius in world units from primary design (for spawning/UI stats). */
  readonly radius: number;
  /** Computed base bounding radius in world units covering all balls of the primary design. */
  readonly boundingRadius: number;
  /** Reusable design IDs attached to this enemy. */
  readonly designIds: readonly EnemyDesignId[];
  /** Wandering speed range in world units per second. */
  readonly wanderSpeedMin: number;
  readonly wanderSpeedMax: number;
  /** Duration range (seconds) for a wandering movement phase. */
  readonly wanderDurationMin: number;
  readonly wanderDurationMax: number;
  /** Duration range (seconds) for an idle pause phase. */
  readonly idleDurationMin: number;
  readonly idleDurationMax: number;
  /** Independent per-petal drops rolled on death. */
  readonly drops: readonly EnemyDropEntry[];
}

/** Live reusable design registry updated in-place by configStore. */
export const ENEMY_DESIGNS: Record<EnemyDesignId, EnemyDesign> = {};

/** Live enemy definitions registry updated in-place by configStore. */
export const ENEMY_DEFINITIONS: Record<EnemyTypeId, EnemyDefinition> = {};

const FALLBACK_DESIGN: EnemyDesign = {
  id: '__fallback__',
  ...createStarterEnemyDesign('Default'),
};

export function getEnemyDesign(designId: EnemyDesignId | null | undefined): EnemyDesign | null {
  if (!designId) return null;
  return ENEMY_DESIGNS[designId] ?? null;
}

export function getPrimaryDesignForEnemy(def: EnemyDefinition | null | undefined): EnemyDesign {
  if (def) {
    for (let i = 0; i < def.designIds.length; i++) {
      const found = ENEMY_DESIGNS[def.designIds[i]];
      if (found) {
        return found;
      }
    }
  }
  return FALLBACK_DESIGN;
}

export function pickDesignIdForEnemy(
  def: EnemyDefinition,
  rng: () => number = Math.random,
): EnemyDesignId | null {
  const valid: EnemyDesignId[] = [];
  for (let i = 0; i < def.designIds.length; i++) {
    const did = def.designIds[i];
    if (ENEMY_DESIGNS[did]) {
      valid.push(did);
    }
  }
  if (valid.length === 0) {
    return null;
  }
  if (valid.length === 1) {
    return valid[0];
  }
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * valid.length);
  return valid[idx];
}

function buildEnemyDefinition(
  id: EnemyTypeId,
  raw: EditableEnemyConfig,
): EnemyDefinition {
  const designIds = Array.isArray(raw.designIds)
    ? raw.designIds.filter((did) => typeof did === 'string' && did.trim().length > 0)
    : [];

  let primaryDesign: EditableEnemyDesign | null = null;
  for (const did of designIds) {
    if (ENEMY_DESIGNS[did]) {
      primaryDesign = ENEMY_DESIGNS[did];
      break;
    }
  }

  const radius = computeDesignHeadRadius(primaryDesign);
  const boundingRadius = primaryDesign
    ? computeDesignBoundingRadius(primaryDesign)
    : radius;

  return {
    id,
    name: raw.name,
    maxHp: raw.maxHp,
    radius,
    boundingRadius,
    designIds,
    wanderSpeedMin: raw.wanderSpeedMin,
    wanderSpeedMax: raw.wanderSpeedMax,
    wanderDurationMin: raw.wanderDurationMin,
    wanderDurationMax: raw.wanderDurationMax,
    idleDurationMin: raw.idleDurationMin,
    idleDurationMax: raw.idleDurationMax,
    drops: (raw.drops ?? []).map((entry) => ({
      petalId: entry.petalId,
      chance: Math.max(0, Math.min(1, entry.chance)),
      minRarity: entry.minRarity || DEFAULT_PETAL_RARITY,
    })),
  };
}

/** Replaces the live reusable design registry in-place (used by configStore). */
export function applyEnemyDesignsConfig(
  designs: Readonly<Record<EnemyDesignId, EditableEnemyDesign>>,
): void {
  for (const key of Object.keys(ENEMY_DESIGNS)) {
    delete ENEMY_DESIGNS[key];
  }
  for (const [id, raw] of Object.entries(designs)) {
    ENEMY_DESIGNS[id] = {
      id,
      ...cloneEditableEnemyDesign(raw),
    };
  }
}

/** Replaces the live enemy registry in-place from a snapshot (used by configStore). */
export function applyEnemiesConfig(
  enemies: Readonly<Record<EnemyTypeId, EditableEnemyConfig>>,
): void {
  for (const key of Object.keys(ENEMY_DEFINITIONS)) {
    delete ENEMY_DEFINITIONS[key];
  }
  for (const [key, raw] of Object.entries(enemies)) {
    ENEMY_DEFINITIONS[key] = buildEnemyDefinition(key, raw);
  }
}

/**
 * Rolls every drop entry independently.
 * - Each petal rolls against its own `chance`.
 * - When it drops, its rarity is rolled from `minRarity` upward using the configurable
 *   rarity weights divided by `weight(minRarity) * (1.5 ^ enemyRarityRank)`.
 */
export function rollEnemyDrops(
  drops: readonly EnemyDropEntry[],
  enemyRarity: Rarity = DEFAULT_PETAL_RARITY,
  rng: () => number = Math.random,
): RolledLootDrop[] {
  const rolled: RolledLootDrop[] = [];

  for (let i = 0; i < drops.length; i++) {
    const entry = drops[i];
    if (entry.chance <= 0) {
      continue;
    }
    if (rng() < entry.chance) {
      const rarity = rollRarityFromPool(entry.minRarity, enemyRarity, rng);
      rolled.push({
        petalId: entry.petalId,
        rarity,
        quantity: 1,
      });
    }
  }

  return rolled;
}

// Initialize from built-in values/enemies.ts defaults
applyEnemyDesignsConfig(DEFAULT_ENEMY_DESIGNS);
applyEnemiesConfig(ENEMIES);

export function isValidEnemyId(value: string): value is EnemyTypeId {
  return Object.prototype.hasOwnProperty.call(ENEMY_DEFINITIONS, value);
}
