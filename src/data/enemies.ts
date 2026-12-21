import { ENEMIES } from '../../values/enemies';
import { hexToNumber } from '../utils/color';
import type { PetalTypeId } from './petals';
import type { Rarity } from './rarities';

export type EnemyTypeId = keyof typeof ENEMIES;

export interface LootDropRule {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  /** Independent drop probability in [0, 1]. */
  readonly chance: number;
}

export interface EnemyAbdomenSpec {
  /** Center distance behind the main body as a multiple of enemy radius. */
  readonly offsetFactor: number;
  /** Abdomen radius as a multiple of enemy radius. */
  readonly radiusFactor: number;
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

export const ENEMY_DEFINITIONS: Record<EnemyTypeId, EnemyDefinition> = (
  Object.keys(ENEMIES) as EnemyTypeId[]
).reduce(
  (acc, key) => {
    const raw = ENEMIES[key];
    const abdomen =
      'abdomen' in raw && raw.abdomen
        ? {
            offsetFactor: raw.abdomen.offsetFactor,
            radiusFactor: raw.abdomen.radiusFactor,
          }
        : undefined;
    acc[key] = {
      id: key,
      name: raw.name,
      rarity: raw.rarity as Rarity,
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
        petalId: rule.petalId as PetalTypeId,
        rarity: rule.rarity as Rarity,
        chance: rule.chance,
      })),
    };
    return acc;
  },
  {} as Record<EnemyTypeId, EnemyDefinition>,
);
