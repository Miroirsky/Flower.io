import {
  ENEMIES,
  ENEMY_DESPAWN_BUFFER_BEYOND_SCREEN,
  ENEMY_SPAWN_ATTEMPT_INTERVAL,
  ENEMY_SPAWN_CHANCE,
  ENEMY_SPAWN_MARGIN_MAX,
  ENEMY_SPAWN_MARGIN_MIN,
} from '../../values/enemies';
import { MAP_ENEMY_SPAWN_WEIGHTS, MAP_TILES_DATA } from '../../values/map';
import { PETALS } from '../../values/petals';
import {
  DEFAULT_PETAL_RARITY as DEFAULT_RARITY_VALUE,
  RARITIES,
  RARITY_PROGRESSION as RARITY_PROGRESSION_VALUE,
} from '../../values/rarities';
import {
  applyEnemySpawnConfig,
  type EditableEnemySpawnConfig,
} from '../game/config';
import {
  applyEnemiesConfig,
  type EditableEnemyConfig,
  type EditableEnemyDropEntry,
} from './enemies';
import {
  applyMapTilesConfig,
  applyMapWeightsConfig,
  sanitizeMapTilesRows,
} from './map';
import { applyPetalsConfig, type EditablePetalConfig } from './petals';
import {
  applyRaritiesConfig,
  type EditableRarityConfig,
} from './rarities';

export const SAVED_CONFIG_STORAGE_KEY = 'flower_io_saved_config_v1';
export const EDITOR_DRAFT_STORAGE_KEY = 'flower_io_editor_draft_v1';

export type GameMode = 'normal' | 'creative';

export interface GameConfigSnapshot {
  version: number;
  rarities: {
    defaultRarity: string;
    progression: string[];
    items: Record<string, EditableRarityConfig>;
  };
  petals: Record<string, EditablePetalConfig>;
  enemies: Record<string, EditableEnemyConfig>;
  spawning: EditableEnemySpawnConfig & {
    weights: Record<string, number>;
  };
  map: {
    tiles: string[];
  };
}

export type ConfigChangeListener = () => void;

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toFiniteNumber(value: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

function toColorHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

function toNonEmptyString(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/** Builds a clean snapshot from the compiled values/*.ts source files. */
export function buildRepoDefaultSnapshot(): GameConfigSnapshot {
  const raritiesItems: Record<string, EditableRarityConfig> = {};
  for (const [id, raw] of Object.entries(RARITIES)) {
    raritiesItems[id] = {
      label: raw.label,
      weight: raw.weight,
      damageMultiplier: raw.damageMultiplier,
      craftSuccessChance: raw.craftSuccessChance,
      cardFill: raw.cardFill,
      cardBorder: raw.cardBorder,
      textColor: raw.textColor,
    };
  }

  const petals: Record<string, EditablePetalConfig> = {};
  for (const [id, raw] of Object.entries(PETALS)) {
    const rawWithSpecial = raw as typeof raw & {
      special?: {
        detectionRange?: number;
        maxRange?: number;
        chaseSpeed?: number;
        launchTime?: number;
        launchSize?: number;
      };
    };
    petals[id] = {
      name: raw.name,
      damage: raw.damage,
      cooldown: raw.cooldown,
      radius: raw.radius,
      rotation: raw.rotation,
      offset: raw.offset,
      size: raw.size,
      collisionBox: {
        offsetX: raw.collisionBox.offsetX,
        offsetY: raw.collisionBox.offsetY,
        width: raw.collisionBox.width,
        height: raw.collisionBox.height,
      },
      icon: {
        size: raw.icon.size,
        offsetX: raw.icon.offsetX,
        offsetY: raw.icon.offsetY,
        rotation: raw.icon.rotation,
      },
      ...(rawWithSpecial.special
        ? {
            special: {
              ...rawWithSpecial.special,
            },
          }
        : {}),
      fillColor: raw.fillColor,
      outlineColor: raw.outlineColor,
      outlineWidth: raw.outlineWidth,
      tip: raw.tip,
      description: raw.description,
    };
  }

  const enemies: Record<string, EditableEnemyConfig> = {};
  for (const [id, raw] of Object.entries(ENEMIES)) {
    const rawExtended = raw as typeof raw & {
      abdomen?: { offsetFactor: number; radiusFactor: number };
      segments?: {
        count: number;
        offset: number;
        size: number;
        eyeSize: number;
        segmentTypeId?: string;
        firstSegmentTypeId?: string;
      };
      isSegmentBody?: boolean;
    };
    enemies[id] = {
      name: raw.name,
      maxHp: raw.maxHp,
      radius: raw.radius,
      bodyColor: raw.bodyColor,
      outlineColor: raw.outlineColor,
      outlineWidth: raw.outlineWidth,
      mandibleColor: raw.mandibleColor,
      ...(rawExtended.abdomen
        ? {
            abdomen: {
              offsetFactor: rawExtended.abdomen.offsetFactor,
              radiusFactor: rawExtended.abdomen.radiusFactor,
            },
          }
        : {}),
      ...(rawExtended.segments
        ? {
            segments: {
              count: rawExtended.segments.count,
              offset: rawExtended.segments.offset,
              size: rawExtended.segments.size,
              eyeSize: rawExtended.segments.eyeSize,
              ...(rawExtended.segments.segmentTypeId
                ? { segmentTypeId: rawExtended.segments.segmentTypeId }
                : {}),
              ...(rawExtended.segments.firstSegmentTypeId
                ? { firstSegmentTypeId: rawExtended.segments.firstSegmentTypeId }
                : {}),
            },
          }
        : {}),
      ...(rawExtended.isSegmentBody ? { isSegmentBody: true } : {}),
      wanderSpeedMin: raw.wanderSpeedMin,
      wanderSpeedMax: raw.wanderSpeedMax,
      wanderDurationMin: raw.wanderDurationMin,
      wanderDurationMax: raw.wanderDurationMax,
      idleDurationMin: raw.idleDurationMin,
      idleDurationMax: raw.idleDurationMax,
      drops: raw.drops.map((d) => ({
        petalId: d.petalId,
        chance: d.chance,
        minRarity: d.minRarity,
      })),
    };
  }

  const weights: Record<string, number> = {};
  for (const [id, w] of Object.entries(MAP_ENEMY_SPAWN_WEIGHTS)) {
    weights[id] = w;
  }
  for (const id of Object.keys(enemies)) {
    if (!Object.prototype.hasOwnProperty.call(weights, id)) {
      weights[id] = 0;
    }
  }

  return {
    version: 1,
    rarities: {
      defaultRarity: DEFAULT_RARITY_VALUE,
      progression: [...RARITY_PROGRESSION_VALUE],
      items: raritiesItems,
    },
    petals,
    enemies,
    spawning: {
      spawnAttemptInterval: ENEMY_SPAWN_ATTEMPT_INTERVAL,
      spawnChance: ENEMY_SPAWN_CHANCE,
      spawnMarginMin: ENEMY_SPAWN_MARGIN_MIN,
      spawnMarginMax: ENEMY_SPAWN_MARGIN_MAX,
      despawnBufferBeyondScreen: ENEMY_DESPAWN_BUFFER_BEYOND_SCREEN,
      weights,
    },
    map: {
      tiles: sanitizeMapTilesRows(MAP_TILES_DATA),
    },
  };
}

/** Validates and normalizes an untrusted JSON object into a complete GameConfigSnapshot. */
export function sanitizeConfigSnapshot(
  raw: unknown,
  fallback: GameConfigSnapshot = buildRepoDefaultSnapshot(),
): GameConfigSnapshot | null {
  if (!isPlainObject(raw)) {
    return null;
  }

  const base = deepClone(fallback);

  // 1. Rarities
  const rawRarities = isPlainObject(raw.rarities) ? raw.rarities : null;
  const rawRarityItems =
    rawRarities && isPlainObject(rawRarities.items) ? rawRarities.items : null;

  const items: Record<string, EditableRarityConfig> = {};
  if (rawRarityItems && Object.keys(rawRarityItems).length > 0) {
    for (const [id, entry] of Object.entries(rawRarityItems)) {
      if (!isPlainObject(entry)) continue;
      const safeId = id.trim();
      if (!safeId) continue;
      const def = base.rarities.items[safeId] ?? {
        label: safeId,
        weight: 1,
        damageMultiplier: 1,
        craftSuccessChance: 0.5,
        cardFill: '#cccccc',
        cardBorder: '#888888',
        textColor: '#ffffff',
      };
      items[safeId] = {
        label: toNonEmptyString(entry.label, def.label),
        weight: toFiniteNumber(entry.weight, def.weight, 1, 1_000_000_000_000),
        damageMultiplier: toFiniteNumber(entry.damageMultiplier, def.damageMultiplier, 0.01, 10000),
        craftSuccessChance: toFiniteNumber(entry.craftSuccessChance, def.craftSuccessChance, 0, 1),
        cardFill: toColorHex(entry.cardFill, def.cardFill),
        cardBorder: toColorHex(entry.cardBorder, def.cardBorder),
        textColor: toColorHex(entry.textColor, def.textColor),
      };
    }
  }
  const finalRarityItems =
    Object.keys(items).length > 0 ? items : base.rarities.items;

  const rawProg =
    rawRarities && Array.isArray(rawRarities.progression)
      ? rawRarities.progression.filter(
          (id): id is string =>
            typeof id === 'string' &&
            Object.prototype.hasOwnProperty.call(finalRarityItems, id),
        )
      : [];
  const progression: string[] = [];
  for (const id of rawProg) {
    if (!progression.includes(id)) progression.push(id);
  }
  for (const id of Object.keys(finalRarityItems)) {
    if (!progression.includes(id)) progression.push(id);
  }

  const rawDefaultRarity =
    rawRarities && typeof rawRarities.defaultRarity === 'string'
      ? rawRarities.defaultRarity
      : base.rarities.defaultRarity;
  const defaultRarity = Object.prototype.hasOwnProperty.call(
    finalRarityItems,
    rawDefaultRarity,
  )
    ? rawDefaultRarity
    : (progression[0] ?? 'basic');

  // 2. Petals
  const rawPetals = isPlainObject(raw.petals) ? raw.petals : null;
  const petals: Record<string, EditablePetalConfig> = {};
  let migratedCustomPetalToDaisy = false;
  if (rawPetals && Object.keys(rawPetals).length > 0) {
    const hasExplicitDaisy = Object.prototype.hasOwnProperty.call(rawPetals, 'daisy');
    for (const [id, entry] of Object.entries(rawPetals)) {
      if (!isPlainObject(entry)) continue;
      let safeId = id.trim();
      if (!safeId) continue;
      if (
        safeId === 'custom_petal' &&
        !hasExplicitDaisy &&
        typeof entry.name === 'string' &&
        entry.name.trim().toLowerCase() === 'daisy'
      ) {
        safeId = 'daisy';
        migratedCustomPetalToDaisy = true;
      }
      const def = base.petals[safeId] ?? {
        name: safeId,
        damage: 1,
        cooldown: 1,
        radius: 0.22,
        rotation: 0,
        offset: 1.15,
        size: 0.44,
        collisionBox: {
          offsetX: 0,
          offsetY: 0,
          width: 0.44,
          height: 0.44,
        },
        icon: {
          size: 1.55,
          offsetX: 0,
          offsetY: 0,
          rotation: 0,
        },
        fillColor: '#ffdf3b',
        outlineColor: '#cbb12d',
        outlineWidth: 0.055,
        tip: 'A custom flower petal.',
        description: 'A newly discovered flower petal.',
      };
      const rawBox = isPlainObject(entry.collisionBox) ? entry.collisionBox : null;
      const rawIcon = isPlainObject(entry.icon) ? entry.icon : null;
      const rawSpecial = isPlainObject(entry.special) ? entry.special : null;
      const defSpecial = def.special;
      const special =
        rawSpecial || defSpecial
          ? {
              ...(rawSpecial?.detectionRange !== undefined ||
              defSpecial?.detectionRange !== undefined
                ? {
                    detectionRange: toFiniteNumber(
                      rawSpecial?.detectionRange,
                      defSpecial?.detectionRange ?? 6,
                      0,
                      50,
                    ),
                  }
                : {}),
              ...(rawSpecial?.maxRange !== undefined ||
              defSpecial?.maxRange !== undefined
                ? {
                    maxRange: toFiniteNumber(
                      rawSpecial?.maxRange,
                      defSpecial?.maxRange ?? 8,
                      0,
                      60,
                    ),
                  }
                : {}),
              ...(rawSpecial?.chaseSpeed !== undefined ||
              defSpecial?.chaseSpeed !== undefined
                ? {
                    chaseSpeed: toFiniteNumber(
                      rawSpecial?.chaseSpeed,
                      defSpecial?.chaseSpeed ?? 12,
                      0.1,
                      100,
                    ),
                  }
                : {}),
              ...(rawSpecial?.launchTime !== undefined ||
              defSpecial?.launchTime !== undefined
                ? {
                    launchTime: toFiniteNumber(
                      rawSpecial?.launchTime,
                      defSpecial?.launchTime ?? 0.18,
                      0,
                      10,
                    ),
                  }
                : {}),
              ...(rawSpecial?.launchSize !== undefined ||
              defSpecial?.launchSize !== undefined
                ? {
                    launchSize: toFiniteNumber(
                      rawSpecial?.launchSize,
                      defSpecial?.launchSize ?? 0.45,
                      0,
                      10,
                    ),
                  }
                : {}),
            }
          : undefined;
      petals[safeId] = {
        name: toNonEmptyString(entry.name, def.name),
        damage: toFiniteNumber(entry.damage, def.damage, 0, 100000),
        cooldown: toFiniteNumber(entry.cooldown, def.cooldown, 0.05, 120),
        radius: toFiniteNumber(entry.radius, def.radius, 0.05, 2.5),
        rotation: toFiniteNumber(entry.rotation, def.rotation, -360, 360),
        offset: toFiniteNumber(entry.offset, def.offset, 0, 10),
        size: toFiniteNumber(entry.size, def.size, 0.05, 6),
        collisionBox: {
          offsetX: toFiniteNumber(rawBox?.offsetX, def.collisionBox.offsetX, -5, 5),
          offsetY: toFiniteNumber(rawBox?.offsetY, def.collisionBox.offsetY, -5, 5),
          width: toFiniteNumber(rawBox?.width, def.collisionBox.width, 0.04, 6),
          height: toFiniteNumber(rawBox?.height, def.collisionBox.height, 0.04, 6),
        },
        icon: {
          size: toFiniteNumber(rawIcon?.size, def.icon.size, 0.1, 5),
          offsetX: toFiniteNumber(rawIcon?.offsetX, def.icon.offsetX, -1, 1),
          offsetY: toFiniteNumber(rawIcon?.offsetY, def.icon.offsetY, -1, 1),
          rotation: toFiniteNumber(rawIcon?.rotation, def.icon.rotation, -360, 360),
        },
        ...(special && Object.keys(special).length > 0 ? { special } : {}),
        fillColor: toColorHex(entry.fillColor, def.fillColor),
        outlineColor: toColorHex(entry.outlineColor, def.outlineColor),
        outlineWidth: toFiniteNumber(entry.outlineWidth, def.outlineWidth, 0.005, 1),
        tip: typeof entry.tip === 'string' ? entry.tip : def.tip,
        description:
          typeof entry.description === 'string' ? entry.description : def.description,
      };
    }
  }
  const finalPetals = Object.keys(petals).length > 0 ? petals : base.petals;
  const firstPetalId = Object.keys(finalPetals)[0] ?? 'sunflower';

  // 3. Enemies
  const rawEnemies = isPlainObject(raw.enemies) ? raw.enemies : null;
  const enemies: Record<string, EditableEnemyConfig> = {};
  if (rawEnemies && Object.keys(rawEnemies).length > 0) {
    for (const [id, entry] of Object.entries(rawEnemies)) {
      if (!isPlainObject(entry)) continue;
      const safeId = id.trim();
      if (!safeId) continue;
      const def = base.enemies[safeId] ?? {
        name: safeId,
        maxHp: 10,
        radius: 0.45,
        bodyColor: '#575757',
        outlineColor: '#3b3b3b',
        outlineWidth: 0.14,
        mandibleColor: '#242424',
        wanderSpeedMin: 0.45,
        wanderSpeedMax: 0.85,
        wanderDurationMin: 1.4,
        wanderDurationMax: 3.0,
        idleDurationMin: 1.0,
        idleDurationMax: 2.6,
        drops: [],
      };

      const rawAbdomen = isPlainObject(entry.abdomen) ? entry.abdomen : null;
      const abdomen = rawAbdomen
        ? {
            offsetFactor: toFiniteNumber(rawAbdomen.offsetFactor, 0.66, 0.1, 2.5),
            radiusFactor: toFiniteNumber(rawAbdomen.radiusFactor, 0.76, 0.2, 2.0),
          }
        : undefined;

      const rawSegments = isPlainObject(entry.segments) ? entry.segments : null;
      const segments = rawSegments
        ? {
            count: Math.round(toFiniteNumber(rawSegments.count, 10, 1, 40)),
            offset: toFiniteNumber(rawSegments.offset, 0.62, 0.05, 5),
            size: toFiniteNumber(rawSegments.size, 0.46, 0.05, 4),
            eyeSize: toFiniteNumber(rawSegments.eyeSize, 0.09, 0.01, 1),
            ...(typeof rawSegments.segmentTypeId === 'string' && rawSegments.segmentTypeId
              ? { segmentTypeId: rawSegments.segmentTypeId }
              : {}),
            ...(typeof rawSegments.firstSegmentTypeId === 'string' &&
            rawSegments.firstSegmentTypeId
              ? { firstSegmentTypeId: rawSegments.firstSegmentTypeId }
              : {}),
          }
        : undefined;

      const drops: EditableEnemyDropEntry[] = [];
      if (Array.isArray(entry.drops)) {
        for (const rawDrop of entry.drops) {
          if (!isPlainObject(rawDrop)) continue;
          const rawPetalId =
            migratedCustomPetalToDaisy && rawDrop.petalId === 'custom_petal'
              ? 'daisy'
              : rawDrop.petalId;
          const petalId =
            typeof rawPetalId === 'string' &&
            Object.prototype.hasOwnProperty.call(finalPetals, rawPetalId)
              ? rawPetalId
              : firstPetalId;
          const minRarity =
            typeof rawDrop.minRarity === 'string' &&
            Object.prototype.hasOwnProperty.call(finalRarityItems, rawDrop.minRarity)
              ? rawDrop.minRarity
              : defaultRarity;
          drops.push({
            petalId,
            chance: toFiniteNumber(rawDrop.chance, 0.25, 0, 1),
            minRarity,
          });
        }
      } else if (Array.isArray(entry.lootTables) || Array.isArray(entry.lootTable)) {
        // Backwards-compatible migration from legacy lootTables / lootTable drafts
        const byPetal = new Map<string, { missProb: number; minRank: number; minRarity: string }>();
        const addLegacyOption = (petalId: string, rarity: string, prob: number): void => {
          const rank = Math.max(0, progression.indexOf(rarity));
          const prev = byPetal.get(petalId);
          if (prev) {
            prev.missProb *= 1 - Math.max(0, Math.min(1, prob));
            if (rank < prev.minRank) {
              prev.minRank = rank;
              prev.minRarity = rarity;
            }
          } else {
            byPetal.set(petalId, {
              missProb: 1 - Math.max(0, Math.min(1, prob)),
              minRank: rank,
              minRarity: rarity,
            });
          }
        };

        if (Array.isArray(entry.lootTables)) {
          for (const rawTable of entry.lootTables) {
            if (!isPlainObject(rawTable) || !Array.isArray(rawTable.rewards)) continue;
            const tableChance = toFiniteNumber(rawTable.chance, 0.25, 0, 1);
            const totalOpts = Math.max(1, rawTable.rewards.length);
            for (const rawOpt of rawTable.rewards) {
              if (!isPlainObject(rawOpt)) continue;
              const rawPid =
                migratedCustomPetalToDaisy && rawOpt.petalId === 'custom_petal'
                  ? 'daisy'
                  : rawOpt.petalId;
              const petalId =
                typeof rawPid === 'string' &&
                Object.prototype.hasOwnProperty.call(finalPetals, rawPid)
                  ? rawPid
                  : firstPetalId;
              const rarity =
                typeof rawOpt.rarity === 'string' &&
                Object.prototype.hasOwnProperty.call(finalRarityItems, rawOpt.rarity)
                  ? rawOpt.rarity
                  : defaultRarity;
              addLegacyOption(petalId, rarity, tableChance / totalOpts);
            }
          }
        } else if (Array.isArray(entry.lootTable)) {
          for (const rawRule of entry.lootTable) {
            if (!isPlainObject(rawRule)) continue;
            const petalId =
              typeof rawRule.petalId === 'string' &&
              Object.prototype.hasOwnProperty.call(finalPetals, rawRule.petalId)
                ? rawRule.petalId
                : firstPetalId;
            const rarity =
              typeof rawRule.rarity === 'string' &&
              Object.prototype.hasOwnProperty.call(finalRarityItems, rawRule.rarity)
                ? rawRule.rarity
                : defaultRarity;
            addLegacyOption(petalId, rarity, toFiniteNumber(rawRule.chance, 0.25, 0, 1));
          }
        }

        for (const [petalId, info] of byPetal.entries()) {
          const chance = Math.max(0, Math.min(1, 1 - info.missProb));
          if (chance > 0) {
            drops.push({
              petalId,
              chance: Math.round(chance * 10000) / 10000,
              minRarity: info.minRarity,
            });
          }
        }
      }

      const wanderSpeedMin = toFiniteNumber(entry.wanderSpeedMin, def.wanderSpeedMin, 0, 30);
      const wanderSpeedMax = Math.max(
        wanderSpeedMin,
        toFiniteNumber(entry.wanderSpeedMax, def.wanderSpeedMax, 0, 30),
      );
      const wanderDurationMin = toFiniteNumber(
        entry.wanderDurationMin,
        def.wanderDurationMin,
        0.1,
        30,
      );
      const wanderDurationMax = Math.max(
        wanderDurationMin,
        toFiniteNumber(entry.wanderDurationMax, def.wanderDurationMax, 0.1, 30),
      );
      const idleDurationMin = toFiniteNumber(entry.idleDurationMin, def.idleDurationMin, 0, 30);
      const idleDurationMax = Math.max(
        idleDurationMin,
        toFiniteNumber(entry.idleDurationMax, def.idleDurationMax, 0, 30),
      );

      const isSegmentBody =
        typeof entry.isSegmentBody === 'boolean'
          ? entry.isSegmentBody
          : Boolean(def.isSegmentBody);

      enemies[safeId] = {
        name: toNonEmptyString(entry.name, def.name),
        maxHp: toFiniteNumber(entry.maxHp, def.maxHp, 0.5, 1000000),
        radius: toFiniteNumber(entry.radius, def.radius, 0.12, 4),
        bodyColor: toColorHex(entry.bodyColor, def.bodyColor),
        outlineColor: toColorHex(entry.outlineColor, def.outlineColor),
        outlineWidth: toFiniteNumber(entry.outlineWidth, def.outlineWidth, 0.01, 1.5),
        mandibleColor: toColorHex(entry.mandibleColor, def.mandibleColor),
        ...(abdomen ? { abdomen } : {}),
        ...(segments ? { segments } : {}),
        ...(isSegmentBody ? { isSegmentBody: true } : {}),
        wanderSpeedMin,
        wanderSpeedMax,
        wanderDurationMin,
        wanderDurationMax,
        idleDurationMin,
        idleDurationMax,
        drops,
      };
    }
  }
  const finalEnemies = Object.keys(enemies).length > 0 ? enemies : base.enemies;

  // 4. Spawning & Weights
  const rawSpawning = isPlainObject(raw.spawning) ? raw.spawning : null;
  const rawWeights =
    rawSpawning && isPlainObject(rawSpawning.weights) ? rawSpawning.weights : {};
  const weights: Record<string, number> = {};
  for (const enemyId of Object.keys(finalEnemies)) {
    const fallbackWeight = base.spawning.weights[enemyId] ?? 0;
    weights[enemyId] = toFiniteNumber(rawWeights[enemyId], fallbackWeight, 0, 100000);
  }

  const spawnMarginMin = toFiniteNumber(
    rawSpawning?.spawnMarginMin,
    base.spawning.spawnMarginMin,
    0,
    50,
  );
  const spawnMarginMax = Math.max(
    spawnMarginMin,
    toFiniteNumber(rawSpawning?.spawnMarginMax, base.spawning.spawnMarginMax, 0, 80),
  );

  // 5. Map tiles (64x64)
  const rawMap = isPlainObject(raw.map) ? raw.map : null;
  const mapTiles =
    rawMap && Array.isArray(rawMap.tiles)
      ? sanitizeMapTilesRows(rawMap.tiles)
      : sanitizeMapTilesRows(base.map.tiles);

  return {
    version: 1,
    rarities: {
      defaultRarity,
      progression,
      items: finalRarityItems,
    },
    petals: finalPetals,
    enemies: finalEnemies,
    spawning: {
      spawnAttemptInterval: toFiniteNumber(
        rawSpawning?.spawnAttemptInterval,
        base.spawning.spawnAttemptInterval,
        0.05,
        60,
      ),
      spawnChance: toFiniteNumber(
        rawSpawning?.spawnChance,
        base.spawning.spawnChance,
        0,
        1,
      ),
      spawnMarginMin,
      spawnMarginMax,
      despawnBufferBeyondScreen: toFiniteNumber(
        rawSpawning?.despawnBufferBeyondScreen,
        base.spawning.despawnBufferBeyondScreen,
        2,
        200,
      ),
      weights,
    },
    map: {
      tiles: mapTiles,
    },
  };
}

function readStorageJson(key: string): unknown {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorageJson(key: string, value: unknown): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return false;
    }
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeStorageKey(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

function applySnapshotToGameRegistries(snapshot: GameConfigSnapshot): void {
  applyRaritiesConfig(snapshot.rarities);
  applyPetalsConfig(snapshot.petals);
  applyEnemiesConfig(snapshot.enemies);
  applyMapWeightsConfig(snapshot.spawning.weights);
  applyEnemySpawnConfig(snapshot.spawning);
  applyMapTilesConfig(snapshot.map.tiles);
}

class ConfigStore {
  private readonly repoDefaults: GameConfigSnapshot;
  private savedSnapshot: GameConfigSnapshot;
  private draftSnapshot: GameConfigSnapshot;
  private mode: GameMode = 'normal';
  private initialized = false;
  private readonly listeners = new Set<ConfigChangeListener>();

  constructor() {
    this.repoDefaults = buildRepoDefaultSnapshot();
    this.savedSnapshot = deepClone(this.repoDefaults);
    this.draftSnapshot = deepClone(this.repoDefaults);
  }

  /**
   * Initializes runtime configuration for either 'normal' (index.html) or 'creative' (editor.html).
   * - Normal mode ONLY reads saved configuration (never editor drafts).
   * - Creative mode loads saved configuration as baseline + separate draft if present,
   *   applying the draft immediately to the live Creative Mode game.
   */
  public init(mode: GameMode): void {
    this.mode = mode;

    const storedSaved = sanitizeConfigSnapshot(
      readStorageJson(SAVED_CONFIG_STORAGE_KEY),
      this.repoDefaults,
    );
    this.savedSnapshot = storedSaved ?? deepClone(this.repoDefaults);

    if (mode === 'creative') {
      const storedDraft = sanitizeConfigSnapshot(
        readStorageJson(EDITOR_DRAFT_STORAGE_KEY),
        this.savedSnapshot,
      );
      this.draftSnapshot = storedDraft ?? deepClone(this.savedSnapshot);
      applySnapshotToGameRegistries(this.draftSnapshot);
    } else {
      this.draftSnapshot = deepClone(this.savedSnapshot);
      applySnapshotToGameRegistries(this.savedSnapshot);
    }

    this.initialized = true;
    this.notify();
  }

  public isInitialized(): boolean {
    return this.initialized;
  }

  public getMode(): GameMode {
    return this.mode;
  }

  public getRepoDefaults(): GameConfigSnapshot {
    return deepClone(this.repoDefaults);
  }

  public getSavedSnapshot(): GameConfigSnapshot {
    return deepClone(this.savedSnapshot);
  }

  public getDraftSnapshot(): GameConfigSnapshot {
    return deepClone(this.draftSnapshot);
  }

  public hasUnsavedChanges(): boolean {
    return JSON.stringify(this.draftSnapshot) !== JSON.stringify(this.savedSnapshot);
  }

  public subscribe(listener: ConfigChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Modifies ONLY the Creative Mode draft and applies it immediately to the live Creative Mode game.
   * Saved configuration (used by the normal game) is never touched until commitDraftToSaved() is called.
   */
  public updateDraft(mutator: (draft: GameConfigSnapshot) => void): void {
    const next = deepClone(this.draftSnapshot);
    mutator(next);
    const sanitized = sanitizeConfigSnapshot(next, this.savedSnapshot);
    if (!sanitized) {
      return;
    }

    this.draftSnapshot = sanitized;
    writeStorageJson(EDITOR_DRAFT_STORAGE_KEY, this.draftSnapshot);

    if (this.mode === 'creative') {
      applySnapshotToGameRegistries(this.draftSnapshot);
    }

    this.notify();
  }

  /**
   * Commits the current draft to the Saved Configuration so the normal game uses it.
   * Returns a clean clone of the saved snapshot (ready to write/export to values/*.ts).
   */
  public commitDraftToSaved(): GameConfigSnapshot {
    this.savedSnapshot = deepClone(this.draftSnapshot);
    writeStorageJson(SAVED_CONFIG_STORAGE_KEY, this.savedSnapshot);
    removeStorageKey(EDITOR_DRAFT_STORAGE_KEY);
    applySnapshotToGameRegistries(this.savedSnapshot);
    this.notify();
    return deepClone(this.savedSnapshot);
  }

  /** Reverts all unsaved draft changes back to the last saved configuration. */
  public discardDraft(): void {
    this.draftSnapshot = deepClone(this.savedSnapshot);
    removeStorageKey(EDITOR_DRAFT_STORAGE_KEY);
    applySnapshotToGameRegistries(this.draftSnapshot);
    this.notify();
  }

  /** Loads built-in repository defaults into the draft (does not overwrite saved until Save is clicked). */
  public resetDraftToRepoDefaults(): void {
    this.draftSnapshot = deepClone(this.repoDefaults);
    writeStorageJson(EDITOR_DRAFT_STORAGE_KEY, this.draftSnapshot);
    if (this.mode === 'creative') {
      applySnapshotToGameRegistries(this.draftSnapshot);
    }
    this.notify();
  }

  /** Imports a JSON configuration into the Creative Mode draft (never overwrites saved until Save). */
  public importDraftFromJson(
    rawJson: string,
  ): { ok: true } | { ok: false; error: string } {
    try {
      const parsed: unknown = JSON.parse(rawJson);
      const sanitized = sanitizeConfigSnapshot(parsed, this.repoDefaults);
      if (!sanitized) {
        return { ok: false, error: 'Invalid configuration JSON structure.' };
      }
      this.draftSnapshot = sanitized;
      writeStorageJson(EDITOR_DRAFT_STORAGE_KEY, this.draftSnapshot);
      if (this.mode === 'creative') {
        applySnapshotToGameRegistries(this.draftSnapshot);
      }
      this.notify();
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to parse JSON.',
      };
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const configStore = new ConfigStore();
