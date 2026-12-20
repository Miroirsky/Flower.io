import type { PetalTypeId } from './petals';
import type { Rarity } from './rarities';

export type EnemyTypeId = 'baby_ant';

export interface LootDropRule {
  readonly petalId: PetalTypeId;
  /** Independent drop probability in [0, 1]. */
  readonly chance: number;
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

export const ENEMY_DEFINITIONS: Record<EnemyTypeId, EnemyDefinition> = {
  baby_ant: {
    id: 'baby_ant',
    name: 'Baby Ant',
    rarity: 'common',
    maxHp: 5,
    radius: 0.42,
    bodyColor: 0x575757,
    outlineColor: 0x3b3b3b,
    outlineWidth: 0.14,
    mandibleColor: 0x242424,
    wanderSpeedMin: 0.45,
    wanderSpeedMax: 0.85,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3.0,
    idleDurationMin: 1.0,
    idleDurationMax: 2.6,
    lootTable: [
      { petalId: 'rose', chance: 0.2 },
      { petalId: 'sunflower', chance: 0.85 },
    ],
  },
};
