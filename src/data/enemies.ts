import { ENEMIES } from '../../values/enemies';
import { hexToNumber } from '../utils/color';
import type { PetalTypeId } from './petals';
import type { Rarity } from './rarities';

export type EnemyTypeId = string;

export interface EditableLootRewardOption {
  petalId: PetalTypeId;
  rarity: Rarity;
  /** Exact number of petals dropped when this reward option is selected. */
  quantity: number;
}

export interface EditableLootRewardTable {
  /** Independent roll probability in [0, 1]. */
  chance: number;
  /** Possible rewards; when this table succeeds, exactly one option is chosen at random. */
  rewards: EditableLootRewardOption[];
}

export interface LootRewardOption {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly quantity: number;
}

export interface LootRewardTable {
  /** Independent roll probability in [0, 1]. */
  readonly chance: number;
  /** Possible rewards; if this table succeeds, exactly one is selected uniformly at random. */
  readonly rewards: readonly LootRewardOption[];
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
  rarity: Rarity;
  maxHp: number;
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
  lootTables: EditableLootRewardTable[];
}

export interface EnemyDefinition {
  readonly id: EnemyTypeId;
  readonly name: string;
  readonly rarity: Rarity;
  readonly maxHp: number;
  /** Body collision & visual radius in world units. */
  readonly radius: number;
  readonly bodyColor: number;
  readonly outlineColor: number;
  readonly outlineWidth: number;
  readonly mandibleColor: number;
  /** Optional rear abdomen segment (e.g. Worker Ant two-segment silhouette). */
  readonly abdomen?: EnemyAbdomenSpec;
  /** Optional multi-ball following chain body (e.g. Caterpillar). */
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
  /** Independent reward tables rolled on death (multiple tables can succeed simultaneously). */
  readonly lootTables: readonly LootRewardTable[];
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
    rarity: raw.rarity,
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
    lootTables: (raw.lootTables ?? []).map((table) => ({
      chance: Math.max(0, Math.min(1, table.chance)),
      rewards: (table.rewards ?? []).map((opt) => ({
        petalId: opt.petalId,
        rarity: opt.rarity,
        quantity: Math.max(1, Math.floor(opt.quantity ?? 1)),
      })),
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
 * Rolls every reward table independently.
 * - Multiple tables may succeed on the same kill.
 * - Each succeeding table selects exactly ONE reward option uniformly at random.
 * - Failed tables drop nothing.
 */
export function rollEnemyLootTables(
  lootTables: readonly LootRewardTable[],
  rng: () => number = Math.random,
): LootRewardOption[] {
  const rolled: LootRewardOption[] = [];

  for (const table of lootTables) {
    if (table.chance <= 0 || table.rewards.length === 0) {
      continue;
    }
    if (rng() < table.chance) {
      const index = Math.min(
        table.rewards.length - 1,
        Math.max(0, Math.floor(rng() * table.rewards.length)),
      );
      const selected = table.rewards[index];
      if (selected && selected.quantity > 0) {
        rolled.push({
          petalId: selected.petalId,
          rarity: selected.rarity,
          quantity: Math.max(1, Math.floor(selected.quantity)),
        });
      }
    }
  }

  return rolled;
}

// Initialize from built-in values/enemies.ts defaults
applyEnemiesConfig(ENEMIES as unknown as Record<EnemyTypeId, EditableEnemyConfig>);

export function isValidEnemyId(value: string): value is EnemyTypeId {
  return Object.prototype.hasOwnProperty.call(ENEMY_DEFINITIONS, value);
}
