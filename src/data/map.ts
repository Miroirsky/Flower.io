import {
  MAP_ENEMY_SPAWN_WEIGHTS,
  MAP_GRID_SIZE,
  MAP_TILES_DATA,
  MAP_TILE_SIZE,
} from '../../values/map';
import type { Vec2 } from '../utils/math';
import { ENEMY_DEFINITIONS, type EnemyTypeId } from './enemies';

export { MAP_GRID_SIZE, MAP_TILE_SIZE };

export const MAP_WORLD_SIZE = MAP_GRID_SIZE * MAP_TILE_SIZE;
export const MAP_HALF_WORLD_SIZE = MAP_WORLD_SIZE * 0.5;

export const TILE_GRASS = 0 as const;
export const TILE_ROCK = 1 as const;
export const TILE_BUSH = 2 as const;

export type MapTileType = typeof TILE_GRASS | typeof TILE_ROCK | typeof TILE_BUSH;

export function charToTileType(ch: string): MapTileType {
  if (ch === 'R') return TILE_ROCK;
  if (ch === 'B') return TILE_BUSH;
  return TILE_GRASS;
}

export function tileTypeToChar(tile: MapTileType): string {
  if (tile === TILE_ROCK) return 'R';
  if (tile === TILE_BUSH) return 'B';
  return '.';
}

/**
 * Live 64x64 map tile buffer (row-major: index = ty * MAP_GRID_SIZE + tx).
 * Updated in-place by configStore and live editor painting.
 */
export const MAP_TILES = new Uint8Array(MAP_GRID_SIZE * MAP_GRID_SIZE);

let mapTilesVersion = 1;

export function getMapTilesVersion(): number {
  return mapTilesVersion;
}

export function bumpMapTilesVersion(): void {
  mapTilesVersion++;
}

/** Encodes a 64x64 Uint8Array into 64 strings of 64 characters ('.' | 'R' | 'B'). */
export function encodeMapTilesRows(tiles: Uint8Array = MAP_TILES): string[] {
  const rows: string[] = new Array(MAP_GRID_SIZE);
  for (let y = 0; y < MAP_GRID_SIZE; y++) {
    let row = '';
    const rowOffset = y * MAP_GRID_SIZE;
    for (let x = 0; x < MAP_GRID_SIZE; x++) {
      row += tileTypeToChar(tiles[rowOffset + x] as MapTileType);
    }
    rows[y] = row;
  }
  return rows;
}

/** Normalizes any untrusted row array into a valid 64x64 array of 64-char strings. */
export function sanitizeMapTilesRows(raw: unknown): string[] {
  const rows: string[] = new Array(MAP_GRID_SIZE);
  const src = Array.isArray(raw) ? raw : [];
  for (let y = 0; y < MAP_GRID_SIZE; y++) {
    const rawRow = typeof src[y] === 'string' ? src[y] : '';
    let clean = '';
    for (let x = 0; x < MAP_GRID_SIZE; x++) {
      clean += tileTypeToChar(charToTileType(rawRow[x] ?? '.'));
    }
    rows[y] = clean;
  }
  return rows;
}

/** Replaces live MAP_TILES in-place from encoded string rows (used by configStore). */
export function applyMapTilesConfig(rows: readonly string[]): void {
  let changed = false;
  for (let y = 0; y < MAP_GRID_SIZE; y++) {
    const row = typeof rows[y] === 'string' ? rows[y] : '';
    const rowOffset = y * MAP_GRID_SIZE;
    for (let x = 0; x < MAP_GRID_SIZE; x++) {
      const next = charToTileType(row[x] ?? '.');
      if (MAP_TILES[rowOffset + x] !== next) {
        MAP_TILES[rowOffset + x] = next;
        changed = true;
      }
    }
  }
  if (changed) {
    mapTilesVersion++;
  }
}

/** Sets a single tile directly in the live buffer (for responsive real-time painting). */
export function setLiveMapTile(tx: number, ty: number, tile: MapTileType): boolean {
  if (tx < 0 || tx >= MAP_GRID_SIZE || ty < 0 || ty >= MAP_GRID_SIZE) {
    return false;
  }
  const idx = ty * MAP_GRID_SIZE + tx;
  if (MAP_TILES[idx] === tile) {
    return false;
  }
  MAP_TILES[idx] = tile;
  mapTilesVersion++;
  return true;
}

// Initialize live tiles from values/map.ts
applyMapTilesConfig(MAP_TILES_DATA);

export function worldToTileX(worldX: number): number {
  return Math.floor((worldX + MAP_HALF_WORLD_SIZE) / MAP_TILE_SIZE);
}

export function worldToTileY(worldY: number): number {
  return Math.floor((worldY + MAP_HALF_WORLD_SIZE) / MAP_TILE_SIZE);
}

export function tileToWorldCenterX(tx: number): number {
  return (tx + 0.5) * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
}

export function tileToWorldCenterY(ty: number): number {
  return (ty + 0.5) * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
}

/** Returns tile type at grid coordinate (out-of-bounds is treated as solid Rock). */
export function getTileAt(tx: number, ty: number): MapTileType {
  if (tx < 0 || tx >= MAP_GRID_SIZE || ty < 0 || ty >= MAP_GRID_SIZE) {
    return TILE_ROCK;
  }
  return MAP_TILES[ty * MAP_GRID_SIZE + tx] as MapTileType;
}

/** Returns tile type at world position (out-of-bounds is treated as solid Rock). */
export function getTileAtWorld(worldX: number, worldY: number): MapTileType {
  return getTileAt(worldToTileX(worldX), worldToTileY(worldY));
}

/** Returns true if a circle at (worldX, worldY) with given radius overlaps any Bush tile. */
export function isCircleOverlappingBush(
  worldX: number,
  worldY: number,
  radius: number,
): boolean {
  const minTx = Math.max(0, worldToTileX(worldX - radius));
  const maxTx = Math.min(MAP_GRID_SIZE - 1, worldToTileX(worldX + radius));
  const minTy = Math.max(0, worldToTileY(worldY - radius));
  const maxTy = Math.min(MAP_GRID_SIZE - 1, worldToTileY(worldY + radius));
  const rSq = radius * radius;

  for (let ty = minTy; ty <= maxTy; ty++) {
    const tileMinY = ty * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
    const tileMaxY = tileMinY + MAP_TILE_SIZE;
    const clampedY = Math.max(tileMinY, Math.min(worldY, tileMaxY));
    const dy = worldY - clampedY;
    const dySq = dy * dy;

    for (let tx = minTx; tx <= maxTx; tx++) {
      if (MAP_TILES[ty * MAP_GRID_SIZE + tx] !== TILE_BUSH) {
        continue;
      }
      const tileMinX = tx * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
      const tileMaxX = tileMinX + MAP_TILE_SIZE;
      const clampedX = Math.max(tileMinX, Math.min(worldX, tileMaxX));
      const dx = worldX - clampedX;
      if (dx * dx + dySq <= rSq) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns true if the entire circle lies inside the 640x640 map and only overlaps
 * normal grass tiles (not rock, not bush). Used for enemy spawning.
 */
export function isCircleOnNormalTile(
  worldX: number,
  worldY: number,
  radius: number,
): boolean {
  const bound = MAP_HALF_WORLD_SIZE - radius;
  if (worldX < -bound || worldX > bound || worldY < -bound || worldY > bound) {
    return false;
  }

  const minTx = worldToTileX(worldX - radius);
  const maxTx = worldToTileX(worldX + radius);
  const minTy = worldToTileY(worldY - radius);
  const maxTy = worldToTileY(worldY + radius);
  const rSq = radius * radius;

  for (let ty = minTy; ty <= maxTy; ty++) {
    const tileMinY = ty * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
    const tileMaxY = tileMinY + MAP_TILE_SIZE;
    const clampedY = Math.max(tileMinY, Math.min(worldY, tileMaxY));
    const dy = worldY - clampedY;
    const dySq = dy * dy;

    for (let tx = minTx; tx <= maxTx; tx++) {
      if (getTileAt(tx, ty) === TILE_GRASS) {
        continue;
      }
      const tileMinX = tx * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
      const tileMaxX = tileMinX + MAP_TILE_SIZE;
      const clampedX = Math.max(tileMinX, Math.min(worldX, tileMaxX));
      const dx = worldX - clampedX;
      if (dx * dx + dySq < rSq) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Resolves circle-vs-rock-tile and circle-vs-map-boundary collisions in-place.
 * Returns true if `pos` was adjusted.
 */
export function resolveCircleMapCollision(pos: Vec2, radius: number): boolean {
  let collided = false;
  const bound = MAP_HALF_WORLD_SIZE - radius;

  if (pos.x < -bound) {
    pos.x = -bound;
    collided = true;
  } else if (pos.x > bound) {
    pos.x = bound;
    collided = true;
  }

  if (pos.y < -bound) {
    pos.y = -bound;
    collided = true;
  } else if (pos.y > bound) {
    pos.y = bound;
    collided = true;
  }

  const rSq = radius * radius;

  // Two passes cleanly resolve corner contacts between adjacent rock tiles
  for (let pass = 0; pass < 2; pass++) {
    const minTx = Math.max(0, worldToTileX(pos.x - radius));
    const maxTx = Math.min(MAP_GRID_SIZE - 1, worldToTileX(pos.x + radius));
    const minTy = Math.max(0, worldToTileY(pos.y - radius));
    const maxTy = Math.min(MAP_GRID_SIZE - 1, worldToTileY(pos.y + radius));

    for (let ty = minTy; ty <= maxTy; ty++) {
      const tileMinY = ty * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
      const tileMaxY = tileMinY + MAP_TILE_SIZE;

      for (let tx = minTx; tx <= maxTx; tx++) {
        if (MAP_TILES[ty * MAP_GRID_SIZE + tx] !== TILE_ROCK) {
          continue;
        }

        const tileMinX = tx * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
        const tileMaxX = tileMinX + MAP_TILE_SIZE;

        const closestX = Math.max(tileMinX, Math.min(pos.x, tileMaxX));
        const closestY = Math.max(tileMinY, Math.min(pos.y, tileMaxY));

        const dx = pos.x - closestX;
        const dy = pos.y - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq > 0) {
          if (distSq < rSq) {
            const dist = Math.sqrt(distSq);
            const overlap = radius - dist;
            pos.x += (dx / dist) * overlap;
            pos.y += (dy / dist) * overlap;
            collided = true;
          }
        } else {
          // Circle center is inside the rock tile (e.g. painted directly under the entity)
          const leftPen = pos.x - tileMinX;
          const rightPen = tileMaxX - pos.x;
          const topPen = pos.y - tileMinY;
          const bottomPen = tileMaxY - pos.y;
          const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);

          if (minPen === leftPen) {
            pos.x = tileMinX - radius;
          } else if (minPen === rightPen) {
            pos.x = tileMaxX + radius;
          } else if (minPen === topPen) {
            pos.y = tileMinY - radius;
          } else {
            pos.y = tileMaxY + radius;
          }
          collided = true;
        }
      }
    }
  }

  if (pos.x < -bound) {
    pos.x = -bound;
    collided = true;
  } else if (pos.x > bound) {
    pos.x = bound;
    collided = true;
  }

  if (pos.y < -bound) {
    pos.y = -bound;
    collided = true;
  } else if (pos.y > bound) {
    pos.y = bound;
    collided = true;
  }

  return collided;
}

export interface EnemySpawnWeightEntry {
  readonly enemyId: EnemyTypeId;
  readonly weight: number;
}

/**
 * Live spawn weights for enemies defined in values/enemies.ts.
 * Updated in-place by configStore when Creative Mode drafts or saved configs apply.
 */
export const ENEMY_SPAWN_WEIGHTS: Record<EnemyTypeId, number> = {
  ...MAP_ENEMY_SPAWN_WEIGHTS,
};

/** Replaces live enemy spawn weights in-place (used by configStore). */
export function applyMapWeightsConfig(
  weights: Readonly<Record<EnemyTypeId, number>>,
): void {
  for (const key of Object.keys(ENEMY_SPAWN_WEIGHTS)) {
    delete ENEMY_SPAWN_WEIGHTS[key];
  }
  for (const [key, value] of Object.entries(weights)) {
    ENEMY_SPAWN_WEIGHTS[key] =
      typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
  }
}

/**
 * Selects an enemy type using cumulative weighted random selection over [0, totalWeight).
 * Returns null if no enemy has a positive finite weight.
 */
export function pickWeightedEnemy(
  weights: Readonly<Partial<Record<EnemyTypeId, number>>>,
  rng: () => number = Math.random,
): EnemyTypeId | null {
  const entries: EnemySpawnWeightEntry[] = [];
  let totalWeight = 0;

  for (const [enemyId, rawWeight] of Object.entries(weights)) {
    if (
      !Object.prototype.hasOwnProperty.call(ENEMY_DEFINITIONS, enemyId) ||
      typeof rawWeight !== 'number' ||
      !Number.isFinite(rawWeight) ||
      rawWeight <= 0
    ) {
      continue;
    }
    entries.push({ enemyId: enemyId as EnemyTypeId, weight: rawWeight });
    totalWeight += rawWeight;
  }

  if (entries.length === 0 || totalWeight <= 0) {
    return null;
  }

  const roll = Math.max(0, Math.min(0.9999999999999999, rng())) * totalWeight;
  let cumulative = 0;

  for (const entry of entries) {
    cumulative += entry.weight;
    if (roll < cumulative) {
      return entry.enemyId;
    }
  }

  return entries[entries.length - 1].enemyId;
}

/** Selects the next enemy to spawn according to live spawn weights. */
export function selectWeightedEnemyType(
  rng: () => number = Math.random,
): EnemyTypeId | null {
  return pickWeightedEnemy(ENEMY_SPAWN_WEIGHTS, rng);
}
