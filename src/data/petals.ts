import { PETAL_ORBIT_RADIUS, PETALS } from '../../values/petals';
import { hexToNumber } from '../utils/color';
import { getRarityDamageMultiplier, type Rarity } from './rarities';

export type PetalTypeId = string;

export interface PetalCollisionBox {
  /** Horizontal offset of the box center from the petal center (world units). */
  offsetX: number;
  /** Vertical offset of the box center from the petal center (world units). */
  offsetY: number;
  /** Width of the collision box (world units). */
  width: number;
  /** Height of the collision box (world units). */
  height: number;
}

export interface PetalIconTransform {
  /** Relative scale multiplier for the petal icon inside cards and loot tiles. */
  size: number;
  /** Horizontal offset as a fraction of the icon slot size (-1..1). */
  offsetX: number;
  /** Vertical offset as a fraction of the icon slot size (-1..1). */
  offsetY: number;
  /** Rotation angle in degrees for the petal icon. */
  rotation: number;
}

export interface PetalSpecialConfig {
  /** Max distance (world units) from the player within which the petal detects enemies. */
  detectionRange?: number;
  /** Max distance (world units) the petal can travel away from the player while chasing. */
  maxRange?: number;
  /** Homing speed (world units/sec) when chasing a targeted enemy. */
  chaseSpeed?: number;
  /** Pull-back wind-up animation duration (seconds) before launching toward an enemy. */
  launchTime?: number;
  /** Pull-back retreat distance (world units) during the wind-up before launching. */
  launchSize?: number;
}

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
  /** Rectangular collision box in petal-local world units (rotates with the petal). */
  collisionBox: PetalCollisionBox;
  /** Visual transform for inventory/UI/drop icons. */
  icon: PetalIconTransform;
  /** Optional petal-specific special behavior settings (e.g. Daisy homing & launch). */
  special?: PetalSpecialConfig;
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
  /** Legacy/reference radius in world units. */
  readonly radius: number;
  /** Visual sprite rotation angle in degrees (relative to outward radial orientation). */
  readonly rotation: number;
  /** Distance from the player's center in world units. */
  readonly offset: number;
  /** Rendered visual dimensions in world units. */
  readonly size: number;
  /** Rectangular collision box in petal-local world units (rotates with the petal). */
  readonly collisionBox: Readonly<PetalCollisionBox>;
  /** Visual transform for inventory/UI/drop icons. */
  readonly icon: Readonly<PetalIconTransform>;
  /** Optional petal-specific special behavior settings (e.g. Daisy homing & launch). */
  readonly special?: Readonly<PetalSpecialConfig>;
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
  const defaultBoxSize = Math.max(0.05, raw.radius * 2);
  const rawBox = raw.collisionBox;
  const collisionBox: PetalCollisionBox = {
    offsetX: Number.isFinite(rawBox?.offsetX) ? rawBox.offsetX : 0,
    offsetY: Number.isFinite(rawBox?.offsetY) ? rawBox.offsetY : 0,
    width:
      Number.isFinite(rawBox?.width) && rawBox.width > 0
        ? rawBox.width
        : defaultBoxSize,
    height:
      Number.isFinite(rawBox?.height) && rawBox.height > 0
        ? rawBox.height
        : defaultBoxSize,
  };

  const rawIcon = raw.icon;
  const icon: PetalIconTransform = {
    size: Number.isFinite(rawIcon?.size) && rawIcon.size > 0 ? rawIcon.size : 1.55,
    offsetX: Number.isFinite(rawIcon?.offsetX) ? rawIcon.offsetX : 0,
    offsetY: Number.isFinite(rawIcon?.offsetY) ? rawIcon.offsetY : 0,
    rotation: Number.isFinite(rawIcon?.rotation) ? rawIcon.rotation : 0,
  };

  const rawSpecial = raw.special;
  let special: PetalSpecialConfig | undefined;
  if (rawSpecial) {
    special = {
      ...(Number.isFinite(rawSpecial.detectionRange)
        ? { detectionRange: rawSpecial.detectionRange }
        : {}),
      ...(Number.isFinite(rawSpecial.maxRange)
        ? { maxRange: rawSpecial.maxRange }
        : {}),
      ...(Number.isFinite(rawSpecial.chaseSpeed)
        ? { chaseSpeed: rawSpecial.chaseSpeed }
        : {}),
      ...(Number.isFinite(rawSpecial.launchTime)
        ? { launchTime: rawSpecial.launchTime }
        : {}),
      ...(Number.isFinite(rawSpecial.launchSize)
        ? { launchSize: rawSpecial.launchSize }
        : {}),
    };
  }

  return {
    id,
    name: raw.name,
    damage: raw.damage,
    cooldown: raw.cooldown,
    radius: raw.radius,
    rotation: Number.isFinite(raw.rotation) ? raw.rotation : 0,
    offset: Number.isFinite(raw.offset) ? raw.offset : PETAL_ORBIT_RADIUS,
    size: Number.isFinite(raw.size) && raw.size > 0 ? raw.size : raw.radius * 2,
    collisionBox,
    icon,
    ...(special ? { special } : {}),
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
