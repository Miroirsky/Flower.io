import { Container } from 'pixi.js';
import {
  ENEMY_DEFINITIONS,
  rollEnemyLootTables,
  type EnemyTypeId,
} from '../data/enemies';
import {
  isCircleOnNormalTile,
  MAP_GRID_SIZE,
  MAP_HALF_WORLD_SIZE,
  MAP_TILES,
  MAP_TILE_SIZE,
  resolveCircleMapCollision,
  selectWeightedEnemyType,
  TILE_GRASS,
  tileToWorldCenterX,
  tileToWorldCenterY,
  worldToTileX,
  worldToTileY,
} from '../data/map';
import { Enemy } from '../entities/Enemy';
import { LootDrop } from '../entities/LootDrop';
import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import { clamp, distance } from '../utils/math';
import type { InventoryManager } from './InventoryManager';

/** Maximum distance (in tiles) an enemy is allowed to wander from its home tile. */
const MAX_HOME_TILE_DISTANCE_TILES = 3;
const MAX_HOME_TILE_DISTANCE_WORLD = MAX_HOME_TILE_DISTANCE_TILES * MAP_TILE_SIZE;
/** Extra margin (world units) beyond the viewport for attaching/detaching enemy PixiJS views. */
const VIEW_ATTACH_MARGIN_WORLD = 4;
const VIEW_DETACH_MARGIN_WORLD = 8;

export class EnemySystem {
  public readonly enemyLayer: Container;
  public readonly lootLayer: Container;

  private readonly inventory: InventoryManager;
  private readonly enemies: Enemy[] = [];
  /** One assigned enemy slot per tile in the 64x64 map (row-major: ty * MAP_GRID_SIZE + tx). */
  private readonly tileEnemies: (Enemy | null)[] = new Array<Enemy | null>(
    MAP_GRID_SIZE * MAP_GRID_SIZE,
  ).fill(null);
  private readonly lootDrops: LootDrop[] = [];
  private nextEnemyId = 1;
  private spawnTimer = 0;

  constructor(inventory: InventoryManager) {
    this.inventory = inventory;
    this.enemyLayer = new Container();
    this.lootLayer = new Container();
  }

  public getEnemies(): readonly Enemy[] {
    return this.enemies;
  }

  public getLootDrops(): readonly LootDrop[] {
    return this.lootDrops;
  }

  public update(
    player: Player,
    deltaTime: number,
    viewportWidth: number,
    viewportHeight: number,
    pixelsPerWorldUnit: number,
  ): void {
    const centerX = viewportWidth * 0.5;
    const centerY = viewportHeight * 0.5;
    const halfViewW = centerX / pixelsPerWorldUnit;
    const halfViewH = centerY / pixelsPerWorldUnit;
    const screenRadius = Math.hypot(halfViewW, halfViewH);

    // 1. Periodic spawn attempts applied independently to every spawnable grass tile
    this.spawnTimer += deltaTime;
    const { spawnAttemptInterval, spawnChance } = GAME_CONFIG.enemies;
    if (spawnAttemptInterval > 0) {
      const players: readonly Player[] = [player];
      while (this.spawnTimer >= spawnAttemptInterval) {
        this.spawnTimer -= spawnAttemptInterval;
        this.runPerTileSpawnPass(players, halfViewW, halfViewH, spawnChance);
      }
    }

    // 2. Update all active enemies, enforce 3-tile home leash, and lazily sync visible views
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive()) {
        this.removeEnemyAt(i);
        continue;
      }

      enemy.update(deltaTime);
      if (resolveCircleMapCollision(enemy.position, enemy.radius)) {
        enemy.bounceHeading();
      }
      if (enemy.clampToHomeTile(MAX_HOME_TILE_DISTANCE_WORLD)) {
        resolveCircleMapCollision(enemy.position, enemy.radius);
      }

      const dx = Math.abs(enemy.position.x - player.position.x);
      const dy = Math.abs(enemy.position.y - player.position.y);
      const attachX = halfViewW + enemy.radius + VIEW_ATTACH_MARGIN_WORLD;
      const attachY = halfViewH + enemy.radius + VIEW_ATTACH_MARGIN_WORLD;

      if (dx <= attachX && dy <= attachY) {
        if (!enemy.hasView()) {
          this.enemyLayer.addChild(enemy.view);
        }
        enemy.syncVisuals(
          player.position.x,
          player.position.y,
          centerX,
          centerY,
          pixelsPerWorldUnit,
        );
      } else if (enemy.hasView()) {
        const detachX = halfViewW + enemy.radius + VIEW_DETACH_MARGIN_WORLD;
        const detachY = halfViewH + enemy.radius + VIEW_DETACH_MARGIN_WORLD;
        if (dx > detachX || dy > detachY) {
          enemy.releaseView();
        } else {
          enemy.syncVisuals(
            player.position.x,
            player.position.y,
            centerX,
            centerY,
            pixelsPerWorldUnit,
          );
        }
      }
    }

    // 3. Update, collect, & despawn loot drops
    const pickupDistance = player.radius + GAME_CONFIG.loot.pickupRadius;
    const lootDespawnDist =
      screenRadius + GAME_CONFIG.loot.despawnBufferBeyondScreen;

    for (let i = this.lootDrops.length - 1; i >= 0; i--) {
      const drop = this.lootDrops[i];
      drop.update(deltaTime);
      resolveCircleMapCollision(drop.position, GAME_CONFIG.loot.tileHalfSize);

      const distFromPlayer = distance(
        player.position.x,
        player.position.y,
        drop.position.x,
        drop.position.y,
      );

      if (distFromPlayer <= pickupDistance) {
        this.inventory.addPetal(drop.petalId, 1, drop.rarity);
        this.removeLootAt(i);
        continue;
      }

      if (distFromPlayer > lootDespawnDist) {
        this.removeLootAt(i);
        continue;
      }

      drop.syncVisuals(
        player.position.x,
        player.position.y,
        centerX,
        centerY,
        pixelsPerWorldUnit,
      );
    }
  }

  /**
   * Handles enemy death: removes the enemy and rolls independent loot drops.
   */
  public handleEnemyDeath(enemy: Enemy): void {
    const idx = this.enemies.indexOf(enemy);
    if (idx !== -1) {
      this.removeEnemyAt(idx);
    }

    const droppedPetals: LootDrop[] = [];
    const baseAngle = Math.random() * Math.PI * 2;
    let dropIndex = 0;

    // Roll each reward table independently; each succeeding table drops exactly 1 chosen reward
    const rolledRewards = rollEnemyLootTables(enemy.definition.lootTables);
    for (const reward of rolledRewards) {
      for (let q = 0; q < reward.quantity; q++) {
        const angle =
          baseAngle + dropIndex * 1.35 + (Math.random() - 0.5) * 0.6;
        const drop = new LootDrop(
          reward.petalId,
          reward.rarity,
          enemy.position.x,
          enemy.position.y,
          angle,
        );
        droppedPetals.push(drop);
        dropIndex++;
      }
    }

    for (const drop of droppedPetals) {
      this.lootDrops.push(drop);
      this.lootLayer.addChild(drop.view);
    }
  }

  /** Spawns an enemy of the given type at an explicit world position (useful for extensibility/testing). */
  public spawnEnemyAt(
    typeId: EnemyTypeId,
    worldX: number,
    worldY: number,
    homeTileX?: number,
    homeTileY?: number,
  ): Enemy | null {
    if (!ENEMY_DEFINITIONS[typeId]) {
      return null;
    }
    const tx = clamp(homeTileX ?? worldToTileX(worldX), 0, MAP_GRID_SIZE - 1);
    const ty = clamp(homeTileY ?? worldToTileY(worldY), 0, MAP_GRID_SIZE - 1);
    const enemy = new Enemy(this.nextEnemyId++, typeId, worldX, worldY, tx, ty);
    this.enemies.push(enemy);
    const tileIdx = enemy.homeTileIndex;
    if (this.tileEnemies[tileIdx] === null) {
      this.tileEnemies[tileIdx] = enemy;
    }
    return enemy;
  }

  /** Rebuilds all live enemies and loot drops after config changes (e.g. Creative Mode draft edits). */
  public refreshVisuals(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!this.enemies[i].refreshFromDefinition()) {
        this.removeEnemyAt(i);
      }
    }
    for (let i = this.lootDrops.length - 1; i >= 0; i--) {
      if (!this.lootDrops[i].refreshVisuals()) {
        this.removeLootAt(i);
      }
    }
  }

  /** Removes all active enemies (useful for testing in Creative Mode). */
  public clearAllEnemies(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      this.removeEnemyAt(i);
    }
  }

  /** Removes all ground loot drops (useful for testing in Creative Mode). */
  public clearAllLoot(): void {
    for (let i = this.lootDrops.length - 1; i >= 0; i--) {
      this.removeLootAt(i);
    }
  }

  public destroy(): void {
    for (const enemy of this.enemies) {
      enemy.destroy();
    }
    this.enemies.length = 0;
    this.tileEnemies.fill(null);

    for (const drop of this.lootDrops) {
      drop.destroy();
    }
    this.lootDrops.length = 0;

    this.enemyLayer.destroy({ children: true });
    this.lootLayer.destroy({ children: true });
  }

  /**
   * Evaluates every spawnable grass tile independently:
   * - Only one enemy may be assigned per tile.
   * - Tile must not be visible to any player.
   * - Applies the existing spawnChance and weighted enemy type selection per tile.
   */
  private runPerTileSpawnPass(
    players: readonly Player[],
    halfViewW: number,
    halfViewH: number,
    spawnChance: number,
  ): void {
    if (spawnChance <= 0) {
      return;
    }

    // Precompute visible tile bounds for each player
    const visibleBounds = players.map((p) => ({
      minTx: worldToTileX(p.position.x - halfViewW),
      maxTx: worldToTileX(p.position.x + halfViewW),
      minTy: worldToTileY(p.position.y - halfViewH),
      maxTy: worldToTileY(p.position.y + halfViewH),
    }));

    for (let ty = 0; ty < MAP_GRID_SIZE; ty++) {
      const rowOffset = ty * MAP_GRID_SIZE;
      for (let tx = 0; tx < MAP_GRID_SIZE; tx++) {
        const tileIdx = rowOffset + tx;
        if (MAP_TILES[tileIdx] !== TILE_GRASS || this.tileEnemies[tileIdx] !== null) {
          continue;
        }

        // Skip tiles currently visible to any player
        let visibleToAnyPlayer = false;
        for (let p = 0; p < visibleBounds.length; p++) {
          const b = visibleBounds[p];
          if (tx >= b.minTx && tx <= b.maxTx && ty >= b.minTy && ty <= b.maxTy) {
            visibleToAnyPlayer = true;
            break;
          }
        }
        if (visibleToAnyPlayer) {
          continue;
        }

        if (Math.random() >= spawnChance) {
          continue;
        }

        const enemyTypeId = selectWeightedEnemyType();
        if (!enemyTypeId) {
          continue;
        }

        this.spawnEnemyOnTile(enemyTypeId, tx, ty);
      }
    }
  }

  private spawnEnemyOnTile(typeId: EnemyTypeId, tx: number, ty: number): void {
    const def = ENEMY_DEFINITIONS[typeId];
    if (!def) {
      return;
    }

    const tileMinX = tx * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
    const tileMinY = ty * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
    const margin = Math.min(def.radius, MAP_TILE_SIZE * 0.45);
    const span = Math.max(0, MAP_TILE_SIZE - margin * 2);

    const candidateX = tileMinX + margin + Math.random() * span;
    const candidateY = tileMinY + margin + Math.random() * span;

    let spawnX = candidateX;
    let spawnY = candidateY;
    if (!isCircleOnNormalTile(spawnX, spawnY, def.radius)) {
      spawnX = tileToWorldCenterX(tx);
      spawnY = tileToWorldCenterY(ty);
      if (!isCircleOnNormalTile(spawnX, spawnY, def.radius)) {
        return;
      }
    }

    const enemy = new Enemy(this.nextEnemyId++, typeId, spawnX, spawnY, tx, ty);
    this.enemies.push(enemy);
    this.tileEnemies[ty * MAP_GRID_SIZE + tx] = enemy;
  }

  private removeEnemyAt(index: number): void {
    const [enemy] = this.enemies.splice(index, 1);
    if (this.tileEnemies[enemy.homeTileIndex] === enemy) {
      this.tileEnemies[enemy.homeTileIndex] = null;
    }
    enemy.destroy();
  }

  private removeLootAt(index: number): void {
    const [drop] = this.lootDrops.splice(index, 1);
    this.lootLayer.removeChild(drop.view);
    drop.destroy();
  }
}
