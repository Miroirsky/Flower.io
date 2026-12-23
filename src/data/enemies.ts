import { ENEMIES } from '../../values/enemies';
import { hexToNumber } from '../utils/color';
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

export interface EnemyAbdomenSpec {
  /** Center distance behind the main body as a multiple of enemy radius. */
  readonly offsetFactor: number;
  /** Abdomen radius as a multiple of enemy radius. */
  readonly radiusFactor: number;
}

export interface EnemySegmentsSpec {
  /** Number of trailing body balls behind the head. */
  readonly count: number;
  /** Center-to-center spacing between consecutive balls in world units. */
  readonly offset: number;
  /** Radius of each trailing segment ball in world units. */
  readonly size: number;
  /** Radius of each round black eye on the head in world units. */
  readonly eyeSize: number;
  /** Optional enemy type ID used for trailing body segments. */
  readonly segmentTypeId?: EnemyTypeId;
  /** Optional enemy type ID used specifically for the first segment right after the head (e.g. Worm darker collar). */
  readonly firstSegmentTypeId?: EnemyTypeId;
}

export interface EditableEnemyConfig {
  name: string;
  /** Base max HP at Basic rarity (scaled by 2^rarityRank on spawn). */
  maxHp: number;
  /** Base radius at Basic rarity (scaled by 1.15^rarityRank on spawn). */
  radius: number;
  bodyColor: string;
  outlineColor: string;
  outlineWidth: number;
  mandibleColor: string;
  abdomen?: {
    offsetFactor: number;
    radiusFactor: number;
  };
  segments?: {
    count: number;
    offset: number;
    size: number;
    eyeSize: number;
    segmentTypeId?: EnemyTypeId;
    firstSegmentTypeId?: EnemyTypeId;
  };
  /** When true, renders as a plain round segment ball without mandibles or eyes. */
  isSegmentBody?: boolean;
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
  /** Base body collision & visual radius in world units (multiplied by 1.15^rarityRank per spawned instance). */
  readonly radius: number;
  readonly bodyColor: number;
  readonly outlineColor: number;
  readonly outlineWidth: number;
  readonly mandibleColor: number;
  /** Optional rear abdomen segment (e.g. Worker Ant two-segment silhouette). */
  readonly abdomen?: EnemyAbdomenSpec;
  /** Optional multi-ball following chain body (e.g. Caterpillar, Worm). */
  readonly segments?: EnemySegmentsSpec;
  /** When true, renders as a plain round segment ball without mandibles or eyes. */
  readonly isSegmentBody?: boolean;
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

export const ENEMY_DEFINITIONS: Record<EnemyTypeId, EnemyDefinition> = {};

function buildEnemyDefinition(
  id: EnemyTypeId,
  raw: EditableEnemyConfig,
): EnemyDefinition {
  const abdomen = raw.abdomen
    ? {
        offsetFactor: raw.abdomen.offsetFactor,
        radiusFactor: raw.abdomen.radiusFactor,
      }
    : undefined;

  const segments = raw.segments
    ? {
        count: Math.max(1, Math.round(raw.segments.count)),
        offset: Math.max(0.05, raw.segments.offset),
        size: Math.max(0.05, raw.segments.size),
        eyeSize: Math.max(0.01, raw.segments.eyeSize),
        ...(raw.segments.segmentTypeId
          ? { segmentTypeId: raw.segments.segmentTypeId }
          : {}),
        ...(raw.segments.firstSegmentTypeId
          ? { firstSegmentTypeId: raw.segments.firstSegmentTypeId }
          : {}),
      }
    : undefined;

  return {
    id,
    name: raw.name,
    maxHp: raw.maxHp,
    radius: raw.radius,
    bodyColor: hexToNumber(raw.bodyColor),
    outlineColor: hexToNumber(raw.outlineColor),
    outlineWidth: raw.outlineWidth,
    mandibleColor: hexToNumber(raw.mandibleColor),
    ...(abdomen ? { abdomen } : {}),
    ...(segments ? { segments } : {}),
    ...(raw.isSegmentBody ? { isSegmentBody: true } : {}),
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
applyEnemiesConfig(ENEMIES as unknown as Record<EnemyTypeId, EditableEnemyConfig>);

export function isValidEnemyId(value: string): value is EnemyTypeId {
  return Object.prototype.hasOwnProperty.call(ENEMY_DEFINITIONS, value);
}
