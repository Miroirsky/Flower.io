import { PETALS } from '../../values/petals';
import { hexToNumber } from '../utils/color';
import { getRarityDamageMultiplier, type Rarity } from './rarities';

export type PetalTypeId = keyof typeof PETALS;

export interface PetalDefinition {
  readonly id: PetalTypeId;
  readonly name: string;
  /** Base damage before rarity multiplier is applied. */
  readonly damage: number;
  /** Respawn cooldown in seconds after being destroyed. */
  readonly cooldown: number;
  /** Collision and visual radius in world units. */
  readonly radius: number;
  /** Fill color of the petal orb (PixiJS hex). */
  readonly fillColor: number;
  /** Outline color of the petal orb (PixiJS hex). */
  readonly outlineColor: number;
  /** Fill color of the petal orb (CSS hex). */
  readonly fillCss: string;
  /** Outline color of the petal orb (CSS hex). */
  readonly outlineCss: string;
  /** Outline stroke width in world units. */
  readonly outlineWidth: number;
  /** Gameplay tip shown in tooltips. */
  readonly tip: string;
  /** Flavor description shown in tooltips. */
  readonly description: string;
}

export const PETAL_DEFINITIONS: Record<PetalTypeId, PetalDefinition> = (
  Object.keys(PETALS) as PetalTypeId[]
).reduce(
  (acc, key) => {
    const raw = PETALS[key];
    acc[key] = {
      id: key,
      name: raw.name,
      damage: raw.damage,
      cooldown: raw.cooldown,
      radius: raw.radius,
      fillColor: hexToNumber(raw.fillColor),
      outlineColor: hexToNumber(raw.outlineColor),
      fillCss: raw.fillColor,
      outlineCss: raw.outlineColor,
      outlineWidth: raw.outlineWidth,
      tip: raw.tip,
      description: raw.description,
    };
    return acc;
  },
  {} as Record<PetalTypeId, PetalDefinition>,
);

export function isValidPetalId(value: string): value is PetalTypeId {
  return Object.prototype.hasOwnProperty.call(PETAL_DEFINITIONS, value);
}

/** Computes final petal damage = base petal damage * rarity damage multiplier. */
export function computePetalDamage(petalId: PetalTypeId, rarity: Rarity): number {
  return PETAL_DEFINITIONS[petalId].damage * getRarityDamageMultiplier(rarity);
}

/** Computes petal damage per second (damage / cooldown). */
export function computePetalDps(petalId: PetalTypeId, rarity: Rarity): number {
  const damage = computePetalDamage(petalId, rarity);
  const cooldown = PETAL_DEFINITIONS[petalId].cooldown;
  return cooldown > 0 ? damage / cooldown : damage;
}
