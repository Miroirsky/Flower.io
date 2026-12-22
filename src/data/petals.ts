import { PETAL_ORBIT_RADIUS, PETALS } from '../../values/petals';
import { hexToNumber } from '../utils/color';
import { getRarityDamageMultiplier, type Rarity } from './rarities';

export type PetalTypeId = string;

export interface EditablePetalConfig {
  name: string;
  damage: number;
  cooldown: number;
  radius: number;
  /** Visual sprite rotation angle in degrees (relative to outward radial orientation). */
  rotation: number;
  /** Distance from the player's center in world units. */
  offset: number;
  /** Rendered visual dimensions in world units. */
  size: number;
  fillColor: string;
  outlineColor: string;
  outlineWidth: number;
  tip: string;
  description: string;
}

export interface PetalDefinition {
  readonly id: PetalTypeId;
  readonly name: string;
  /** Base damage before rarity multiplier is applied. */
  readonly damage: number;
  /** Respawn cooldown in seconds after being destroyed. */
  readonly cooldown: number;
  /** Collision radius in world units. */
  readonly radius: number;
  /** Visual sprite rotation angle in degrees (relative to outward radial orientation). */
  readonly rotation: number;
  /** Distance from the player's center in world units. */
  readonly offset: number;
  /** Rendered visual dimensions in world units. */
  readonly size: number;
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

export const PETAL_DEFINITIONS: Record<PetalTypeId, PetalDefinition> = {};

function buildPetalDefinition(
  id: PetalTypeId,
  raw: EditablePetalConfig,
): PetalDefinition {
  return {
    id,
    name: raw.name,
    damage: raw.damage,
    cooldown: raw.cooldown,
    radius: raw.radius,
    rotation: Number.isFinite(raw.rotation) ? raw.rotation : 0,
    offset: Number.isFinite(raw.offset) ? raw.offset : PETAL_ORBIT_RADIUS,
    size: Number.isFinite(raw.size) && raw.size > 0 ? raw.size : raw.radius * 2,
    fillColor: hexToNumber(raw.fillColor),
    outlineColor: hexToNumber(raw.outlineColor),
    fillCss: raw.fillColor,
    outlineCss: raw.outlineColor,
    outlineWidth: raw.outlineWidth,
    tip: raw.tip,
    description: raw.description,
  };
}

/** Replaces the live petal registry in-place from a snapshot (used by configStore). */
export function applyPetalsConfig(
  petals: Readonly<Record<PetalTypeId, EditablePetalConfig>>,
): void {
  for (const key of Object.keys(PETAL_DEFINITIONS)) {
    delete PETAL_DEFINITIONS[key];
  }
  for (const [key, raw] of Object.entries(petals)) {
    PETAL_DEFINITIONS[key] = buildPetalDefinition(key, raw);
  }
}

// Initialize from built-in values/petals.ts defaults
applyPetalsConfig(PETALS as unknown as Record<PetalTypeId, EditablePetalConfig>);

export function isValidPetalId(value: string): value is PetalTypeId {
  return Object.prototype.hasOwnProperty.call(PETAL_DEFINITIONS, value);
}

/** Computes final petal damage = base petal damage * rarity damage multiplier. */
export function computePetalDamage(petalId: PetalTypeId, rarity: Rarity): number {
  const def = PETAL_DEFINITIONS[petalId];
  if (!def) {
    return 0;
  }
  return def.damage * getRarityDamageMultiplier(rarity);
}

/** Computes petal damage per second (damage / cooldown). */
export function computePetalDps(petalId: PetalTypeId, rarity: Rarity): number {
  const def = PETAL_DEFINITIONS[petalId];
  if (!def) {
    return 0;
  }
  const damage = computePetalDamage(petalId, rarity);
  const cooldown = def.cooldown;
  return cooldown > 0 ? damage / cooldown : damage;
}
