import {
  ENEMY_DESPAWN_BUFFER_BEYOND_SCREEN,
  ENEMY_HIT_FLASH_DURATION,
  ENEMY_HP_BAR_BG_COLOR,
  ENEMY_HP_BAR_BORDER,
  ENEMY_HP_BAR_FILL_COLOR,
  ENEMY_HP_BAR_HEIGHT,
  ENEMY_HP_BAR_WIDTH,
  ENEMY_SPAWN_ATTEMPT_INTERVAL,
  ENEMY_SPAWN_CHANCE,
  ENEMY_SPAWN_MARGIN_MAX,
  ENEMY_SPAWN_MARGIN_MIN,
  ENEMY_TURN_SMOOTHING,
} from '../../values/enemies';
import {
  GRASS_COUNT_PER_TILE,
  GRASS_MAX_WORLD_SIZE,
  GRASS_MIN_WORLD_SIZE,
  GRASS_NON_GRASS_EDGE_PADDING,
  GRASS_OPACITY,
  GRASS_TINT_COLORS,
} from '../../values/grass';
import {
  LOOT_BOB_AMPLITUDE,
  LOOT_BOB_SPEED,
  LOOT_DESPAWN_BUFFER_BEYOND_SCREEN,
  LOOT_PICKUP_RADIUS,
  LOOT_POP_DURATION,
  LOOT_SCATTER_DAMPING,
  LOOT_SCATTER_SPEED_MAX,
  LOOT_SCATTER_SPEED_MIN,
  LOOT_TILE_HALF_SIZE,
} from '../../values/loot';
import {
  PETAL_BAR_SLOT_COUNT,
  PETAL_ORBIT_RADIUS,
  PETAL_RESPAWN_POP_DURATION,
  PETAL_ROTATION_SPEED_DEG_PER_SEC,
  STARTING_EQUIPPED_PETALS,
  STARTING_INVENTORY_PETALS,
} from '../../values/petals';
import {
  MOVEMENT_MAX_DELTA_TIME,
  MOVEMENT_MAX_SPEED,
  MOVEMENT_MAX_SPEED_DISTANCE,
  MOVEMENT_STOP_RADIUS,
  PLAYER_BODY_COLOR,
  PLAYER_COLLISION_PUNCH_DISTANCE,
  PLAYER_DIAMETER,
  PLAYER_EYE_COLOR,
  PLAYER_EYE_FULL_SHIFT_DISTANCE,
  PLAYER_EYE_MAX_SHIFT,
  PLAYER_EYE_RADIUS_X,
  PLAYER_EYE_RADIUS_Y,
  PLAYER_EYE_REST_OFFSET_Y,
  PLAYER_EYE_SPACING,
  PLAYER_HIT_FLASH_DURATION,
  PLAYER_MAX_HP,
  PLAYER_OUTLINE_COLOR,
  PLAYER_OUTLINE_WIDTH,
  PLAYER_REGEN_DELAY,
  PLAYER_REGEN_RATE,
  PLAYER_RESPAWN_COOLDOWN,
  PLAYER_REVIVE_DURATION,
  PLAYER_REVIVE_TOUCH_PADDING,
} from '../../values/player';
import {
  RARITY_STAR_LOOT_OPACITY,
  RARITY_STAR_LOOT_SIZE_MULTIPLIER,
  RARITY_STAR_PULSE_DURATION_SEC,
  RARITY_STAR_PULSE_MAX_SCALE,
  RARITY_STAR_PULSE_MIN_SCALE,
  RARITY_STAR_ROTATION_SPEED_DEG_PER_SEC,
  RARITY_STAR_WORLD_OPACITY,
  RARITY_STAR_WORLD_SIZE_MULTIPLIER,
} from '../../values/rarityStar';
import {
  EDITOR_SAVE_STORAGE_KEY,
  SAVE_ENABLED,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
} from '../../values/save';
import {
  ARROW_BODY_WIDTH,
  ARROW_COLOR,
  ARROW_HEAD_WING_ANGLE_DEG,
  ARROW_HEAD_WING_LENGTH,
  ARROW_MAX_ALPHA,
  ARROW_START_OFFSET,
  ARROW_WING_MIN_SCALE,
  ARROW_WING_SCALE_RANGE,
  BACKGROUND_BASE_COLOR,
  BACKGROUND_DARK_TONE,
  BACKGROUND_LIGHT_TONE,
  BASE_PIXELS_PER_WORLD_UNIT,
  VIEWPORT_MAX_SCALE,
  VIEWPORT_MIN_SCALE,
  VIEWPORT_REFERENCE_HEIGHT,
  VIEWPORT_REFERENCE_WIDTH,
} from '../../values/viewport';
import type { PetalTypeId } from '../data/petals';
import { hexToNormalizedRgb, hexToNumber } from '../utils/color';

export const GAME_CONFIG = {
  viewport: {
    referenceWidth: VIEWPORT_REFERENCE_WIDTH,
    referenceHeight: VIEWPORT_REFERENCE_HEIGHT,
    basePixelsPerWorldUnit: BASE_PIXELS_PER_WORLD_UNIT,
    minScale: VIEWPORT_MIN_SCALE,
    maxScale: VIEWPORT_MAX_SCALE,
  },
  background: {
    baseHex: BACKGROUND_BASE_COLOR,
    baseColorNumber: hexToNumber(BACKGROUND_BASE_COLOR),
    baseColor: hexToNormalizedRgb(BACKGROUND_BASE_COLOR),
    darkTone: hexToNormalizedRgb(BACKGROUND_DARK_TONE),
    lightTone: hexToNormalizedRgb(BACKGROUND_LIGHT_TONE),
  },
  player: {
    diameter: PLAYER_DIAMETER,
    radius: PLAYER_DIAMETER * 0.5,
    maxHp: PLAYER_MAX_HP,
    regenDelay: PLAYER_REGEN_DELAY,
    regenRate: PLAYER_REGEN_RATE,
    respawnCooldown: PLAYER_RESPAWN_COOLDOWN,
    reviveDuration: PLAYER_REVIVE_DURATION,
    reviveTouchPadding: PLAYER_REVIVE_TOUCH_PADDING,
    collisionPunchDistance: PLAYER_COLLISION_PUNCH_DISTANCE,
    hitFlashDuration: PLAYER_HIT_FLASH_DURATION,
    bodyColor: hexToNumber(PLAYER_BODY_COLOR),
    outlineColor: hexToNumber(PLAYER_OUTLINE_COLOR),
    outlineWidth: PLAYER_OUTLINE_WIDTH,
    eyeColor: hexToNumber(PLAYER_EYE_COLOR),
    eyeRadiusX: PLAYER_EYE_RADIUS_X,
    eyeRadiusY: PLAYER_EYE_RADIUS_Y,
    eyeSpacing: PLAYER_EYE_SPACING,
    eyeRestOffsetY: PLAYER_EYE_REST_OFFSET_Y,
    eyeMaxShift: PLAYER_EYE_MAX_SHIFT,
    eyeFullShiftDistance: PLAYER_EYE_FULL_SHIFT_DISTANCE,
  },
  arrow: {
    color: hexToNumber(ARROW_COLOR),
    maxAlpha: ARROW_MAX_ALPHA,
    bodyWidth: ARROW_BODY_WIDTH,
    startOffset: ARROW_START_OFFSET,
    headWingLength: ARROW_HEAD_WING_LENGTH,
    headWingAngle: (ARROW_HEAD_WING_ANGLE_DEG * Math.PI) / 180,
    wingMinScale: ARROW_WING_MIN_SCALE,
    wingScaleRange: ARROW_WING_SCALE_RANGE,
  },
  movement: {
    stopRadius: MOVEMENT_STOP_RADIUS,
    maxSpeedDistance: MOVEMENT_MAX_SPEED_DISTANCE,
    maxSpeed: MOVEMENT_MAX_SPEED,
    maxDeltaTime: MOVEMENT_MAX_DELTA_TIME,
  },
  petals: {
    slotCount: Math.max(1, Math.floor(PETAL_BAR_SLOT_COUNT)),
    orbitRadius: PETAL_ORBIT_RADIUS,
    rotationSpeedDegPerSec: PETAL_ROTATION_SPEED_DEG_PER_SEC,
    rotationSpeedRadPerSec: (PETAL_ROTATION_SPEED_DEG_PER_SEC * Math.PI) / 180,
    respawnPopDuration: PETAL_RESPAWN_POP_DURATION,
    startingEquipped: STARTING_EQUIPPED_PETALS as readonly (PetalTypeId | null)[],
    startingInventory: STARTING_INVENTORY_PETALS as readonly {
      readonly petalId: PetalTypeId;
      readonly count: number;
    }[],
  },
  enemies: {
    spawnAttemptInterval: ENEMY_SPAWN_ATTEMPT_INTERVAL as number,
    spawnChance: ENEMY_SPAWN_CHANCE as number,
    spawnMarginMin: ENEMY_SPAWN_MARGIN_MIN as number,
    spawnMarginMax: ENEMY_SPAWN_MARGIN_MAX as number,
    despawnBufferBeyondScreen: ENEMY_DESPAWN_BUFFER_BEYOND_SCREEN as number,
    hitFlashDuration: ENEMY_HIT_FLASH_DURATION as number,
    turnSmoothing: ENEMY_TURN_SMOOTHING as number,
    hpBarWidth: ENEMY_HP_BAR_WIDTH,
    hpBarHeight: ENEMY_HP_BAR_HEIGHT,
    hpBarBorder: ENEMY_HP_BAR_BORDER,
    hpBarFillColor: hexToNumber(ENEMY_HP_BAR_FILL_COLOR),
    hpBarBgColor: hexToNumber(ENEMY_HP_BAR_BG_COLOR),
  },
  loot: {
    tileHalfSize: LOOT_TILE_HALF_SIZE,
    pickupRadius: LOOT_PICKUP_RADIUS,
    despawnBufferBeyondScreen: LOOT_DESPAWN_BUFFER_BEYOND_SCREEN,
    scatterSpeedMin: LOOT_SCATTER_SPEED_MIN,
    scatterSpeedMax: LOOT_SCATTER_SPEED_MAX,
    scatterDamping: LOOT_SCATTER_DAMPING,
    bobAmplitude: LOOT_BOB_AMPLITUDE,
    bobSpeed: LOOT_BOB_SPEED,
    popDuration: LOOT_POP_DURATION,
  },
  save: {
    enabled: SAVE_ENABLED,
    storageKey: SAVE_STORAGE_KEY,
    editorStorageKey: EDITOR_SAVE_STORAGE_KEY,
    version: SAVE_VERSION,
  },
  rarityStar: {
    worldSizeMultiplier: RARITY_STAR_WORLD_SIZE_MULTIPLIER,
    lootSizeMultiplier: RARITY_STAR_LOOT_SIZE_MULTIPLIER,
    rotationSpeedDegPerSec: RARITY_STAR_ROTATION_SPEED_DEG_PER_SEC,
    rotationSpeedRadPerSec:
      (RARITY_STAR_ROTATION_SPEED_DEG_PER_SEC * Math.PI) / 180,
    pulseMinScale: RARITY_STAR_PULSE_MIN_SCALE,
    pulseMaxScale: RARITY_STAR_PULSE_MAX_SCALE,
    pulseDurationSec: RARITY_STAR_PULSE_DURATION_SEC,
    worldOpacity: RARITY_STAR_WORLD_OPACITY,
    lootOpacity: RARITY_STAR_LOOT_OPACITY,
  },
  grass: {
    countPerTile: Math.max(0, Math.floor(GRASS_COUNT_PER_TILE)),
    tintColors: GRASS_TINT_COLORS.map(hexToNumber),
    minWorldSize: GRASS_MIN_WORLD_SIZE,
    maxWorldSize: GRASS_MAX_WORLD_SIZE,
    opacity: GRASS_OPACITY,
    nonGrassEdgePadding: GRASS_NON_GRASS_EDGE_PADDING,
  },
};

export interface EditableEnemySpawnConfig {
  spawnAttemptInterval: number;
  spawnChance: number;
  spawnMarginMin: number;
  spawnMarginMax: number;
  despawnBufferBeyondScreen: number;
}

/** Updates live enemy spawning parameters in-place (used by configStore). */
export function applyEnemySpawnConfig(next: EditableEnemySpawnConfig): void {
  GAME_CONFIG.enemies.spawnAttemptInterval = Math.max(0.05, next.spawnAttemptInterval);
  GAME_CONFIG.enemies.spawnChance = Math.max(0, Math.min(1, next.spawnChance));
  GAME_CONFIG.enemies.spawnMarginMin = Math.max(0, next.spawnMarginMin);
  GAME_CONFIG.enemies.spawnMarginMax = Math.max(
    GAME_CONFIG.enemies.spawnMarginMin,
    next.spawnMarginMax,
  );
  GAME_CONFIG.enemies.despawnBufferBeyondScreen = Math.max(
    1,
    next.despawnBufferBeyondScreen,
  );
}
