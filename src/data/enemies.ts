import { ENEMIES } from '../../values/enemies';
import { hexToNumber } from '../utils/color';
import type { PetalTypeId } from './petals';
import type { Rarity } from './rarities';

export type EnemyTypeId = string;

export interface EditableLootDropRule {
  petalId: PetalTypeId;
  rarity: Rarity;
  /** Independent drop probability in [0, 1]. */
  chance: number;
  /** Number of drops spawned when this roll succeeds (defaults to 1). */
  quantity?: number;
}

export interface LootDropRule {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  /** Independent drop probability in [0, 1]. */
  readonly chance: number;
  /** Number of drops spawned when this roll succeeds. */
  readonly quantity: number;
}

export interface EnemyAbdomenSpec {
  /** Center distance behind the main body as a multiple of enemy radius. */
  readonly offsetFactor: number;
  /** Abdomen radius as a multiple of enemy radius. */
  readonly radiusFactor: number;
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
  wanderSpeedMin: number;
  wanderSpeedMax: number;
  wanderDurationMin: number;
  wanderDurationMax: number;
  idleDurationMin: number;
  idleDurationMax: number;
  lootTable: EditableLootDropRule[];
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
  /** Wandering speed range in world units per second. */
  readonly wanderSpeedMin: number;
  readonly wanderSpeedMax: number;
  /** Duration range (seconds) for a wandering movement phase. */
  readonly wanderDurationMin: number;
  readonly wanderDurationMax: number;
  /** Duration range (seconds) for an idle pause phase. */
  readonly idleDurationMin: number;
  readonly idleDurationMax: number;
  /** Independent loot drop chances rolled on death. */
  readonly lootTable: readonly LootDropRule[];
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
    wanderSpeedMin: raw.wanderSpeedMin,
    wanderSpeedMax: raw.wanderSpeedMax,
    wanderDurationMin: raw.wanderDurationMin,
    wanderDurationMax: raw.wanderDurationMax,
    idleDurationMin: raw.idleDurationMin,
    idleDurationMax: raw.idleDurationMax,
    lootTable: raw.lootTable.map((rule) => ({
      petalId: rule.petalId,
      rarity: rule.rarity,
      chance: rule.chance,
      quantity: Math.max(1, Math.floor(rule.quantity ?? 1)),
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

// Initialize from built-in values/enemies.ts defaults
applyEnemiesConfig(ENEMIES as unknown as Record<EnemyTypeId, EditableEnemyConfig>);

export function isValidEnemyId(value: string): value is EnemyTypeId {
  return Object.prototype.hasOwnProperty.call(ENEMY_DEFINITIONS, value);
}
