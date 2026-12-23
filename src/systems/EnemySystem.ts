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
/** Minimum seconds between repeated contact damage hits from the same enemy. */
const CONTACT_DAMAGE_COOLDOWN = 0.25;
/** Delay (seconds) between consecutive disconnected chain segments dying in a cascade. */
const CHAIN_CASCADE_DEATH_INTERVAL = 0.2;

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
  private readonly contactCooldowns = new Map<number, number>();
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

  /**
   * Advances enemy spawning, AI movement, and resolves enemy-enemy, enemy-player,
   * and map collisions before camera/petals/combat sync.
   */
  public updateSimulation(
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

    // Tick down per-enemy contact damage cooldowns
    const dt = Math.max(deltaTime, 0);
    for (const [enemyId, remaining] of this.contactCooldowns) {
      if (remaining <= dt) {
        this.contactCooldowns.delete(enemyId);
      } else {
        this.contactCooldowns.set(enemyId, remaining - dt);
      }
    }

    // 2. Update all active enemies in forward order (so chain heads move before their trailing segments)
    const cascadeDead: Enemy[] = [];
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive()) {
        continue;
      }

      if (enemy.pendingChainDeathTimer !== null) {
        enemy.pendingChainDeathTimer -= dt;
        if (enemy.pendingChainDeathTimer <= 0) {
          enemy.pendingChainDeathTimer = null;
          enemy.forceKill();
          cascadeDead.push(enemy);
          continue;
        }
      }

      enemy.update(deltaTime);
      if (resolveCircleMapCollision(enemy.position, enemy.radius) && !enemy.isChainSegment) {
        enemy.bounceHeading();
      }
      if (!enemy.isChainSegment && enemy.clampToHomeTile(MAX_HOME_TILE_DISTANCE_WORLD)) {
        resolveCircleMapCollision(enemy.position, enemy.radius);
      }
    }

    for (let i = 0; i < cascadeDead.length; i++) {
      this.handleEnemyDeath(cascadeDead[i]);
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!this.enemies[i].isAlive()) {
        this.removeEnemyAt(i);
      }
    }

    // 3. Resolve enemy-enemy and enemy-player collisions (2 passes for crisp crowd & wall stability)
    this.resolveEntityCollisions(player);
  }

  /**
   * Lazily attaches/detaches and syncs visible enemy views, and updates/collects/despawns loot drops.
   */
  public syncVisualsAndLoot(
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

    // 1. Lazily attach/detach and sync visible enemy views
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive()) {
        this.removeEnemyAt(i);
        continue;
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

    // 2. Update, collect, & despawn loot drops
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
   * Resolves circle-circle collisions between all enemies (using a spatial hash grid)
   * and between enemies and the player, while keeping everyone out of solid map rocks.
   */
  private resolveEntityCollisions(player: Player): void {
    const count = this.enemies.length;
    if (count === 0) {
      return;
    }

    let maxRadius = player.radius;
    for (let i = 0; i < count; i++) {
      const r = this.enemies[i].radius;
      if (r > maxRadius) {
        maxRadius = r;
      }
    }
    const cellSize = Math.max(2, maxRadius * 2);
    const invCellSize = 1 / cellSize;

    const resolvePair = (a: Enemy, b: Enemy): void => {
      // Do not push apart segments belonging to the same caterpillar chain
      if (a.chainId !== null && a.chainId === b.chainId) {
        return;
      }
      const minDist = a.radius + b.radius;
      const dx = b.position.x - a.position.x;
      const dy = b.position.y - a.position.y;
      const distSq = dx * dx + dy * dy;
      if (distSq >= minDist * minDist) {
        return;
      }

      let nx: number;
      let ny: number;
      let dist: number;
      if (distSq > 1e-8) {
        dist = Math.sqrt(distSq);
        nx = dx / dist;
        ny = dy / dist;
      } else {
        const angle = (((a.id * 1664525 + b.id * 1013904223) >>> 0) / 4294967296) * Math.PI * 2;
        nx = Math.cos(angle);
        ny = Math.sin(angle);
        dist = 0;
      }

      const overlap = minDist - dist;
      const invMassA = 1 / Math.max(0.01, a.radius * a.radius);
      const invMassB = 1 / Math.max(0.01, b.radius * b.radius);
      const invSum = invMassA + invMassB;
      const pushA = overlap * (invMassA / invSum);
      const pushB = overlap * (invMassB / invSum);

      a.position.x -= nx * pushA;
      a.position.y -= ny * pushA;
      b.position.x += nx * pushB;
      b.position.y += ny * pushB;

      resolveCircleMapCollision(a.position, a.radius);
      resolveCircleMapCollision(b.position, b.radius);
    };

    const grid = new Map<number, Enemy[]>();
    const cellKey = (cx: number, cy: number): number =>
      ((cx + 32768) << 16) | ((cy + 32768) & 0xffff);

    const playerInvMass = 1 / Math.max(0.01, player.radius * player.radius);

    for (let pass = 0; pass < 2; pass++) {
      const passCount = this.enemies.length;
      if (passCount === 0) {
        break;
      }

      // Build spatial hash for enemy-enemy collisions
      grid.clear();
      for (let i = 0; i < passCount; i++) {
        const enemy = this.enemies[i];
        if (!enemy.isAlive()) {
          continue;
        }
        const cx = Math.floor(enemy.position.x * invCellSize);
        const cy = Math.floor(enemy.position.y * invCellSize);
        const key = cellKey(cx, cy);
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(enemy);
      }

      // 1. Enemy vs Enemy
      for (let i = 0; i < passCount; i++) {
        const enemy = this.enemies[i];
        if (!enemy.isAlive()) {
          continue;
        }
        const cx = Math.floor(enemy.position.x * invCellSize);
        const cy = Math.floor(enemy.position.y * invCellSize);

        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const bucket = grid.get(cellKey(cx + ox, cy + oy));
            if (!bucket) {
              continue;
            }
            for (let j = 0; j < bucket.length; j++) {
              const other = bucket[j];
              if (other.id <= enemy.id) {
                continue;
              }
              resolvePair(enemy, other);
            }
          }
        }
      }

      // 2. Enemy vs Player (using spatial neighborhood around the player)
      const pCx = Math.floor(player.position.x * invCellSize);
      const pCy = Math.floor(player.position.y * invCellSize);
      let playerMoved = false;
      const killedByCollision: Enemy[] = [];

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const bucket = grid.get(cellKey(pCx + ox, pCy + oy));
          if (!bucket) {
            continue;
          }
          for (let j = 0; j < bucket.length; j++) {
            const enemy = bucket[j];
            if (!enemy.isAlive()) {
              continue;
            }
            const minDist = player.radius + enemy.radius;
            const dx = enemy.position.x - player.position.x;
            const dy = enemy.position.y - player.position.y;
            const distSq = dx * dx + dy * dy;
            if (distSq >= minDist * minDist) {
              continue;
            }

            let nx: number;
            let ny: number;
            let dist: number;
            if (distSq > 1e-8) {
              dist = Math.sqrt(distSq);
              nx = dx / dist;
              ny = dy / dist;
            } else {
              const angle = ((enemy.id * 2.399963) % (Math.PI * 2));
              nx = Math.cos(angle);
              ny = Math.sin(angle);
              dist = 0;
            }

            const overlap = minDist - dist;
            const enemyInvMass = 1 / Math.max(0.01, enemy.radius * enemy.radius);
            const invSum = playerInvMass + enemyInvMass;
            const pushPlayer = overlap * (playerInvMass / invSum);
            const pushEnemy = overlap * (enemyInvMass / invSum);

            player.position.x -= nx * pushPlayer;
            player.position.y -= ny * pushPlayer;
            enemy.position.x += nx * pushEnemy;
            enemy.position.y += ny * pushEnemy;
            playerMoved = true;

            resolveCircleMapCollision(enemy.position, enemy.radius);

            // Apply mutual collision damage and knockback once per contact cooldown
            if (
              player.isAlive() &&
              enemy.isAlive() &&
              !this.contactCooldowns.has(enemy.id)
            ) {
              this.contactCooldowns.set(enemy.id, CONTACT_DAMAGE_COOLDOWN);

              const punchDistance = GAME_CONFIG.player.collisionPunchDistance;
              const playerHpBefore = Math.max(0.01, player.getHp());
              const enemyHpBefore = Math.max(0.01, enemy.getHp());

              const damageToPlayer = enemy.definition.maxHp * 0.1;
              const damageToEnemy = player.maxHp * 0.1;

              const playerKnockback = Math.min(
                (damageToPlayer / playerHpBefore) * punchDistance,
                punchDistance * 4,
              );
              const enemyKnockback = Math.min(
                (damageToEnemy / enemyHpBefore) * punchDistance,
                punchDistance * 4,
              );

              player.applyKnockback(-nx * playerKnockback, -ny * playerKnockback);
              enemy.applyKnockback(nx * enemyKnockback, ny * enemyKnockback);

              player.takeDamage(damageToPlayer);
              const enemyKilled = enemy.takeDamage(damageToEnemy);
              if (enemyKilled) {
                killedByCollision.push(enemy);
              }
            }
          }
        }
      }

      if (playerMoved) {
        resolveCircleMapCollision(player.position, player.radius);
      }

      for (const deadEnemy of killedByCollision) {
        this.handleEnemyDeath(deadEnemy);
      }

      // Keep trailing chain segments aligned after collision pushes
      for (let i = 0; i < this.enemies.length; i++) {
        const enemy = this.enemies[i];
        if (enemy.isAlive() && enemy.isChainSegment && enemy.chainPrev?.isAlive()) {
          enemy.followChainLeader();
        }
      }
    }
  }

  /**
   * Handles enemy death: unlinks any chain, schedules disconnected trailing segments
   * to die one by one every 0.2s, removes the enemy, and rolls independent loot drops.
   */
  public handleEnemyDeath(enemy: Enemy): void {
    // Unlink from the segment/head directly ahead
    if (enemy.chainPrev) {
      if (enemy.chainPrev.chainNext === enemy) {
        enemy.chainPrev.chainNext = null;
      }
      enemy.chainPrev = null;
    }

    // Any trailing segments behind this dead head/segment are now disconnected from the head:
    // schedule them to die one by one at 0.2s intervals
    let curr = enemy.chainNext;
    enemy.chainNext = null;
    let step = 1;
    while (curr) {
      const next = curr.chainNext;
      curr.chainPrev = null;
      if (curr.isAlive()) {
        const delay = step * CHAIN_CASCADE_DEATH_INTERVAL;
        if (
          curr.pendingChainDeathTimer === null ||
          delay < curr.pendingChainDeathTimer
        ) {
          curr.pendingChainDeathTimer = delay;
        }
        step++;
      }
      curr = next;
    }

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
    this.spawnChainSegmentsForHead(enemy);
    return enemy;
  }

  /** Rebuilds all live enemies and loot drops after config changes (e.g. Creative Mode draft edits). */
  public refreshVisuals(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!this.enemies[i].refreshFromDefinition()) {
        this.removeEnemyAt(i);
      }
    }
    // Sync chain offset/size from head definitions onto live trailing segments
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isChainSegment && enemy.definition.segments) {
        const spec = enemy.definition.segments;
        let curr = enemy.chainNext;
        while (curr) {
          curr.chainOffset = spec.offset;
          curr.radius = spec.size;
          curr = curr.chainNext;
        }
      }
    }
    for (let i = this.lootDrops.length - 1; i >= 0; i--) {
      if (!this.lootDrops[i].refreshVisuals()) {
        this.removeLootAt(i);
      }
    }
  }

  /** Clears all per-enemy contact damage cooldowns (e.g. on player respawn). */
  public clearContactCooldowns(): void {
    this.contactCooldowns.clear();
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
    this.spawnChainSegmentsForHead(enemy);
  }

  /**
   * Spawns individual linked segment enemies behind a segmented head enemy (e.g. Caterpillar).
   * Segments share the head's chainId and follow each other at `segments.offset`.
   */
  private spawnChainSegmentsForHead(head: Enemy): void {
    const spec = head.definition.segments;
    if (!spec || spec.count <= 0) {
      return;
    }

    const segmentTypeId: EnemyTypeId = ENEMY_DEFINITIONS['caterpillar_segment']
      ? 'caterpillar_segment'
      : head.definition.id;

    head.chainId = head.id;
    let prev = head;
    const angle = head.getFacingAngle();

    for (let i = 0; i < spec.count; i++) {
      const segX = prev.position.x - Math.cos(angle) * spec.offset;
      const segY = prev.position.y - Math.sin(angle) * spec.offset;
      const seg = new Enemy(
        this.nextEnemyId++,
        segmentTypeId,
        segX,
        segY,
        head.homeTileX,
        head.homeTileY,
      );
      seg.chainId = head.id;
      seg.isChainSegment = true;
      seg.chainOffset = spec.offset;
      seg.radius = spec.size;
      seg.setFacingAngle(angle);
      seg.chainPrev = prev;
      prev.chainNext = seg;

      resolveCircleMapCollision(seg.position, seg.radius);
      this.enemies.push(seg);
      prev = seg;
    }
  }

  private removeEnemyAt(index: number): void {
    const [enemy] = this.enemies.splice(index, 1);
    this.contactCooldowns.delete(enemy.id);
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
