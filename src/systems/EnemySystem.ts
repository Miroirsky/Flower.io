import { Container } from 'pixi.js';
import {
  ENEMY_DEFINITIONS,
  rollEnemyLootTables,
  type EnemyTypeId,
} from '../data/enemies';
import {
  isCircleOnNormalTile,
  resolveCircleMapCollision,
  selectWeightedEnemyType,
} from '../data/map';
import { Enemy } from '../entities/Enemy';
import { LootDrop } from '../entities/LootDrop';
import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import { distance } from '../utils/math';
import type { InventoryManager } from './InventoryManager';

export class EnemySystem {
  public readonly enemyLayer: Container;
  public readonly lootLayer: Container;

  private readonly inventory: InventoryManager;
  private readonly enemies: Enemy[] = [];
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

    // 1. Periodic spawn attempts using weighted random selection from values/map.ts
    this.spawnTimer += deltaTime;
    const { spawnAttemptInterval, spawnChance } = GAME_CONFIG.enemies;
    if (spawnAttemptInterval > 0) {
      while (this.spawnTimer >= spawnAttemptInterval) {
        this.spawnTimer -= spawnAttemptInterval;
        if (Math.random() < spawnChance) {
          const enemyTypeId = selectWeightedEnemyType();
          if (enemyTypeId) {
            this.spawnOutsideViewport(enemyTypeId, player, halfViewW, halfViewH);
          }
        }
      }
    }

    // 2. Update & despawn enemies
    const enemyDespawnDist =
      screenRadius + GAME_CONFIG.enemies.despawnBufferBeyondScreen;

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

      const distFromPlayer = distance(
        player.position.x,
        player.position.y,
        enemy.position.x,
        enemy.position.y,
      );
      if (distFromPlayer > enemyDespawnDist) {
        this.removeEnemyAt(i);
        continue;
      }

      enemy.syncVisuals(
        player.position.x,
        player.position.y,
        centerX,
        centerY,
        pixelsPerWorldUnit,
      );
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
  public spawnEnemyAt(typeId: EnemyTypeId, worldX: number, worldY: number): Enemy | null {
    if (!ENEMY_DEFINITIONS[typeId]) {
      return null;
    }
    const enemy = new Enemy(this.nextEnemyId++, typeId, worldX, worldY);
    this.enemies.push(enemy);
    this.enemyLayer.addChild(enemy.view);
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

    for (const drop of this.lootDrops) {
      drop.destroy();
    }
    this.lootDrops.length = 0;

    this.enemyLayer.destroy({ children: true });
    this.lootLayer.destroy({ children: true });
  }

  private spawnOutsideViewport(
    typeId: EnemyTypeId,
    player: Player,
    halfViewW: number,
    halfViewH: number,
  ): void {
    const { spawnMarginMin, spawnMarginMax } = GAME_CONFIG.enemies;
    const def = ENEMY_DEFINITIONS[typeId];

    // Mobs only spawn on normal grass tiles (never on rock, bush, or outside the 640x640 map)
    const maxAttempts = 24;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const theta = Math.random() * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      // Distance from viewport center to the screen rectangle border along angle theta
      const distToVerticalEdge =
        Math.abs(cos) > 1e-4 ? halfViewW / Math.abs(cos) : Number.POSITIVE_INFINITY;
      const distToHorizontalEdge =
        Math.abs(sin) > 1e-4 ? halfViewH / Math.abs(sin) : Number.POSITIVE_INFINITY;
      const edgeDistance = Math.min(distToVerticalEdge, distToHorizontalEdge);

      const margin =
        spawnMarginMin + Math.random() * (spawnMarginMax - spawnMarginMin);
      const spawnDist = edgeDistance + def.radius + margin;

      const worldX = player.position.x + cos * spawnDist;
      const worldY = player.position.y + sin * spawnDist;

      if (isCircleOnNormalTile(worldX, worldY, def.radius)) {
        this.spawnEnemyAt(typeId, worldX, worldY);
        return;
      }
    }
  }

  private removeEnemyAt(index: number): void {
    const [enemy] = this.enemies.splice(index, 1);
    this.enemyLayer.removeChild(enemy.view);
    enemy.destroy();
  }

  private removeLootAt(index: number): void {
    const [drop] = this.lootDrops.splice(index, 1);
    this.lootLayer.removeChild(drop.view);
    drop.destroy();
  }
}
