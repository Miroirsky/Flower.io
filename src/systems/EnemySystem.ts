import { Container } from 'pixi.js';
import {
  ENEMY_DEFINITIONS,
  rollEnemyDrops,
  type EnemyTypeId,
} from '../data/enemies';
import {
  DEFAULT_PETAL_RARITY,
  getEnemyRaritySizeMultiplier,
  rollEnemySpawnRarity,
  type Rarity,
} from '../data/rarities';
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
import type { NetEnemyState, NetLootState } from '../net/protocol';
import { clamp, distance } from '../utils/math';
import type { InventoryManager } from './InventoryManager';

export interface SimulationPlayerParticipant {
  readonly id: string;
  readonly player: Player;
  readonly partyId: string | null;
  readonly halfViewW: number;
  readonly halfViewH: number;
}

export interface MultiplayerEnemyHooks {
  readonly isMultiplayerHost: boolean;
  readonly spawnRateMultiplier: number;
  readonly localViewerId: string;
  readonly localViewerPartyId: string | null;
  readonly getPartyIdForPlayer: (playerId: string) => string | null;
  readonly onLootCollected: (
    drop: LootDrop,
    collector: SimulationPlayerParticipant,
  ) => void;
  readonly onLootDespawned?: (dropIds: number[]) => void;
}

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
/** Maximum lifetime (seconds) for multiplayer ground loot before automatic cleanup. */
const MULTIPLAYER_LOOT_MAX_AGE_SEC = 120;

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
  private readonly contactCooldowns = new Map<string, number>();
  private readonly clientEnemiesById = new Map<number, Enemy>();
  private readonly clientLootById = new Map<number, LootDrop>();
  private readonly reusableSeenEnemyIds = new Set<number>();
  private readonly reusableSeenLootIds = new Set<number>();
  /** Persistent pooled spatial hash grid for O(visible) viewport, combat & Daisy queries. */
  private readonly spatialGrid = new Map<number, Enemy[]>();
  private readonly spatialBucketPool: Enemy[][] = [];
  private spatialInvCellSize = 0.25;
  private spatialMaxEnemyRadius = 1.5;
  private readonly reusableQueryResult: Enemy[] = [];
  private simFrameCounter = 0;
  private activeHooks: MultiplayerEnemyHooks | null = null;
  private nextEnemyId = 1;
  private nextLootId = 1;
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
   * Supports both single-player (1 player) and Host multiplayer (many participants).
   */
  public updateSimulation(
    playerOrParticipants: Player | readonly SimulationPlayerParticipant[],
    deltaTime: number,
    viewportWidth: number,
    viewportHeight: number,
    pixelsPerWorldUnit: number,
    hooks: MultiplayerEnemyHooks | null = null,
  ): void {
    this.activeHooks = hooks;

    const centerX = viewportWidth * 0.5;
    const centerY = viewportHeight * 0.5;
    const defaultHalfViewW = centerX / pixelsPerWorldUnit;
    const defaultHalfViewH = centerY / pixelsPerWorldUnit;

    const participants: readonly SimulationPlayerParticipant[] = Array.isArray(
      playerOrParticipants,
    )
      ? playerOrParticipants
      : [
          {
            id: 'local',
            player: playerOrParticipants as Player,
            partyId: null,
            halfViewW: defaultHalfViewW,
            halfViewH: defaultHalfViewH,
          },
        ];

    // 1. Periodic spawn attempts applied independently to every spawnable grass tile
    this.spawnTimer += deltaTime;
    const { spawnAttemptInterval, spawnChance } = GAME_CONFIG.enemies;
    const spawnMultiplier = hooks?.spawnRateMultiplier ?? 1;
    const effectiveSpawnChance = clamp(spawnChance * spawnMultiplier, 0, 1);
    if (spawnAttemptInterval > 0) {
      while (this.spawnTimer >= spawnAttemptInterval) {
        this.spawnTimer -= spawnAttemptInterval;
        this.runPerTileSpawnPass(participants, effectiveSpawnChance);
      }
    }

    // Tick down per-(player, enemy) contact damage cooldowns
    const dt = Math.max(deltaTime, 0);
    for (const [key, remaining] of this.contactCooldowns) {
      if (remaining <= dt) {
        this.contactCooldowns.delete(key);
      } else {
        this.contactCooldowns.set(key, remaining - dt);
      }
    }

    // 2. Update all active enemies in forward order (so chain heads move before their trailing segments)
    //    Use Host Far-Enemy LOD: enemies far outside every player's viewport step at 1/4 rate (4x dt)
    this.simFrameCounter = (this.simFrameCounter + 1) >>> 0;
    const lodPhase = this.simFrameCounter & 3;
    const activeZones: { minX: number; maxX: number; minY: number; maxY: number }[] = [];
    for (let p = 0; p < participants.length; p++) {
      const part = participants[p];
      const padX = part.halfViewW + 22;
      const padY = part.halfViewH + 22;
      activeZones.push({
        minX: part.player.position.x - padX,
        maxX: part.player.position.x + padX,
        minY: part.player.position.y - padY,
        maxY: part.player.position.y + padY,
      });
    }

    const isEnemyNearAnyPlayer = (enemy: Enemy): boolean => {
      const ex = enemy.position.x;
      const ey = enemy.position.y;
      for (let z = 0; z < activeZones.length; z++) {
        const zone = activeZones[z];
        if (ex >= zone.minX && ex <= zone.maxX && ey >= zone.minY && ey <= zone.maxY) {
          return true;
        }
      }
      return false;
    };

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

      const nearPlayer = isEnemyNearAnyPlayer(enemy);
      let stepDt = deltaTime;
      if (!nearPlayer && enemy.pendingChainDeathTimer === null) {
        const bucketKey = enemy.chainId ?? enemy.id;
        if ((bucketKey & 3) !== lodPhase) {
          continue;
        }
        stepDt = Math.min(deltaTime * 4, 0.16);
      }

      enemy.update(stepDt);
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
    this.resolveEntityCollisions(participants);
  }

  /**
   * Lazily attaches/detaches and syncs visible enemy views, and updates/collects/despawns loot drops.
   */
  public syncVisualsAndLoot(
    viewerPlayer: Player,
    deltaTime: number,
    viewportWidth: number,
    viewportHeight: number,
    pixelsPerWorldUnit: number,
    participantsOverride?: readonly SimulationPlayerParticipant[],
    hooks: MultiplayerEnemyHooks | null = this.activeHooks,
  ): void {
    const centerX = viewportWidth * 0.5;
    const centerY = viewportHeight * 0.5;
    const halfViewW = centerX / pixelsPerWorldUnit;
    const halfViewH = centerY / pixelsPerWorldUnit;
    const screenRadius = Math.hypot(halfViewW, halfViewH);

    const participants: readonly SimulationPlayerParticipant[] =
      participantsOverride ?? [
        {
          id: 'local',
          player: viewerPlayer,
          partyId: null,
          halfViewW,
          halfViewH,
        },
      ];

    // 1. Lazily attach/detach and sync visible enemy views relative to local camera
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive()) {
        this.removeEnemyAt(i);
        continue;
      }

      const dx = Math.abs(enemy.position.x - viewerPlayer.position.x);
      const dy = Math.abs(enemy.position.y - viewerPlayer.position.y);
      const attachX = halfViewW + enemy.radius + VIEW_ATTACH_MARGIN_WORLD;
      const attachY = halfViewH + enemy.radius + VIEW_ATTACH_MARGIN_WORLD;

      if (dx <= attachX && dy <= attachY) {
        if (!enemy.hasView()) {
          this.enemyLayer.addChild(enemy.view);
        }
        enemy.syncVisuals(
          viewerPlayer.position.x,
          viewerPlayer.position.y,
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
            viewerPlayer.position.x,
            viewerPlayer.position.y,
            centerX,
            centerY,
            pixelsPerWorldUnit,
          );
        }
      }
    }

    // 2. Update, collect, & despawn loot drops
    const despawnedIds: number[] = [];

    for (let i = this.lootDrops.length - 1; i >= 0; i--) {
      const drop = this.lootDrops[i];
      drop.update(deltaTime);
      resolveCircleMapCollision(drop.position, GAME_CONFIG.loot.tileHalfSize);

      // Check pickup by any alive eligible participant
      let collectedBy: SimulationPlayerParticipant | null = null;
      let anyEligibleParticipantExists = false;
      let anyEligibleParticipantInRange = false;

      for (let p = 0; p < participants.length; p++) {
        const part = participants[p];
        if (!this.isDropEligibleForParticipant(drop, part)) {
          continue;
        }
        anyEligibleParticipantExists = true;

        const dist = distance(
          part.player.position.x,
          part.player.position.y,
          drop.position.x,
          drop.position.y,
        );

        const partScreenRadius = Math.hypot(part.halfViewW, part.halfViewH);
        const partDespawnDist =
          Math.max(screenRadius, partScreenRadius) +
          GAME_CONFIG.loot.despawnBufferBeyondScreen;
        if (dist <= partDespawnDist) {
          anyEligibleParticipantInRange = true;
        }

        if (part.player.isAlive()) {
          const pickupDist = part.player.radius + GAME_CONFIG.loot.pickupRadius;
          if (dist <= pickupDist) {
            collectedBy = part;
            break;
          }
        }
      }

      if (collectedBy) {
        const collectedDrop = drop;
        this.removeLootAt(i);
        despawnedIds.push(collectedDrop.id);
        if (hooks?.isMultiplayerHost) {
          hooks.onLootCollected(collectedDrop, collectedBy);
        } else {
          this.inventory.addPetal(collectedDrop.petalId, 1, collectedDrop.rarity);
        }
        continue;
      }

      const expired =
        (hooks?.isMultiplayerHost && drop.getAge() > MULTIPLAYER_LOOT_MAX_AGE_SEC) ||
        !anyEligibleParticipantExists ||
        !anyEligibleParticipantInRange;

      if (expired) {
        despawnedIds.push(drop.id);
        this.removeLootAt(i);
        continue;
      }

      // Show drop on local viewer's screen only if local viewer is allowed to see it
      const visibleToLocalViewer = hooks?.isMultiplayerHost
        ? this.isDropVisibleToIds(drop, hooks.localViewerId, hooks.localViewerPartyId)
        : true;

      if (visibleToLocalViewer) {
        if (!drop.view.parent) {
          this.lootLayer.addChild(drop.view);
        }
        drop.syncVisuals(
          viewerPlayer.position.x,
          viewerPlayer.position.y,
          centerX,
          centerY,
          pixelsPerWorldUnit,
        );
      } else if (drop.view.parent) {
        drop.view.parent.removeChild(drop.view);
      }
    }

    if (despawnedIds.length > 0 && hooks?.onLootDespawned) {
      hooks.onLootDespawned(despawnedIds);
    }
  }

  /**
   * Client-mode rendering: synchronizes enemy and loot visuals from Host snapshots.
   * No local AI, spawning, or loot collection occurs on clients.
   */
  public syncFromHostSnapshot(
    netEnemies: readonly NetEnemyState[],
    netLoot: readonly NetLootState[],
    cameraX: number,
    cameraY: number,
    viewportWidth: number,
    viewportHeight: number,
    pixelsPerWorldUnit: number,
    deltaTime: number,
    snapshotServerTimeMs?: number,
    renderServerTimeMs?: number,
  ): void {
    const centerX = viewportWidth * 0.5;
    const centerY = viewportHeight * 0.5;
    const useTimeline =
      snapshotServerTimeMs !== undefined && renderServerTimeMs !== undefined;

    // 1. Enemies
    const seenEnemyIds = this.reusableSeenEnemyIds;
    seenEnemyIds.clear();
    for (let i = 0; i < netEnemies.length; i++) {
      const state = netEnemies[i];
      if (!ENEMY_DEFINITIONS[state.typeId]) {
        continue;
      }
      seenEnemyIds.add(state.id);

      let enemy = this.clientEnemiesById.get(state.id);
      if (!enemy) {
        enemy = new Enemy(
          state.id,
          state.typeId,
          state.x,
          state.y,
          undefined,
          undefined,
          state.rarity ?? DEFAULT_PETAL_RARITY,
        );
        enemy.isChainSegment = state.isChainSegment;
        enemy.chainId = state.chainId;
        enemy.radius = state.radius;
        enemy.maxHp = state.maxHp;
        enemy.setFacingAngle(state.facingAngle);
        this.clientEnemiesById.set(state.id, enemy);
        this.enemyLayer.addChild(enemy.view);
      }
      if (useTimeline) {
        enemy.pushNetworkSample(
          snapshotServerTimeMs,
          state.x,
          state.y,
          state.vx ?? 0,
          state.vy ?? 0,
          state.facingAngle,
          state.hp,
          state.radius,
          state.hitFlash,
        );
        enemy.stepNetworkInterpolation(renderServerTimeMs, deltaTime);
      } else {
        enemy.applyNetworkState(
          state.x,
          state.y,
          state.facingAngle,
          state.hp,
          state.radius,
          state.hitFlash,
          deltaTime,
        );
      }
      enemy.syncVisuals(cameraX, cameraY, centerX, centerY, pixelsPerWorldUnit);
    }

    for (const [id, enemy] of this.clientEnemiesById) {
      if (!seenEnemyIds.has(id)) {
        enemy.destroy();
        this.clientEnemiesById.delete(id);
      }
    }

    // 2. Loot drops (already filtered by Host for this client / party)
    const seenLootIds = this.reusableSeenLootIds;
    seenLootIds.clear();
    for (let i = 0; i < netLoot.length; i++) {
      const state = netLoot[i];
      seenLootIds.add(state.id);

      let drop = this.clientLootById.get(state.id);
      if (!drop) {
        drop = new LootDrop(state.petalId, state.rarity, state.x, state.y, 0, {
          id: state.id,
          ownerType: state.isPartyLoot ? 'party' : 'player',
          initialAge: state.age,
          scatterVelocityZero: true,
        });
        this.clientLootById.set(state.id, drop);
        this.lootLayer.addChild(drop.view);
      } else {
        drop.applyNetworkPosition(state.x, state.y, state.age, deltaTime);
      }

      drop.syncVisuals(cameraX, cameraY, centerX, centerY, pixelsPerWorldUnit);
    }

    for (const [id, drop] of this.clientLootById) {
      if (!seenLootIds.has(id)) {
        if (drop.view.parent) {
          drop.view.parent.removeChild(drop.view);
        }
        drop.destroy();
        this.clientLootById.delete(id);
      }
    }
  }

  /** Immediately removes despawned loot drops on a Client when notified by the Host. */
  public removeClientLootByIds(dropIds: readonly number[]): void {
    for (const id of dropIds) {
      const drop = this.clientLootById.get(id);
      if (!drop) {
        continue;
      }
      if (drop.view.parent) {
        drop.view.parent.removeChild(drop.view);
      }
      drop.destroy();
      this.clientLootById.delete(id);
    }
  }

  /** Clears client-mirrored enemies and loot (e.g. when disconnecting or switching servers). */
  public clearClientMirror(): void {
    for (const enemy of this.clientEnemiesById.values()) {
      enemy.destroy();
    }
    this.clientEnemiesById.clear();

    for (const drop of this.clientLootById.values()) {
      if (drop.view.parent) {
        drop.view.parent.removeChild(drop.view);
      }
      drop.destroy();
    }
    this.clientLootById.clear();
  }

  /** Returns serialized loot drops eligible for a given player/party (used by Host snapshots). */
  public getVisibleLootForPlayer(
    playerId: string,
    partyId: string | null,
  ): NetLootState[] {
    const out: NetLootState[] = [];
    for (let i = 0; i < this.lootDrops.length; i++) {
      const drop = this.lootDrops[i];
      if (!this.isDropVisibleToIds(drop, playerId, partyId)) {
        continue;
      }
      out.push({
        id: drop.id,
        petalId: drop.petalId,
        rarity: drop.rarity,
        x: drop.position.x,
        y: drop.position.y,
        age: drop.getAge(),
        isPartyLoot: drop.ownerType === 'party',
      });
    }
    return out;
  }

  /**
   * Fast O(visible) spatial hash query returning all alive enemies whose bounding circle
   * overlaps the given axis-aligned box. Falls back cleanly if the spatial grid is empty.
   */
  public queryEnemiesInAABB(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    out: Enemy[] = this.reusableQueryResult,
  ): Enemy[] {
    out.length = 0;
    if (this.enemies.length === 0) {
      return out;
    }
    if (this.spatialGrid.size === 0) {
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.isAlive()) continue;
        if (
          e.position.x + e.radius >= minX &&
          e.position.x - e.radius <= maxX &&
          e.position.y + e.radius >= minY &&
          e.position.y - e.radius <= maxY
        ) {
          out.push(e);
        }
      }
      return out;
    }

    const pad = this.spatialMaxEnemyRadius;
    const inv = this.spatialInvCellSize;
    const minCx = Math.floor((minX - pad) * inv);
    const maxCx = Math.floor((maxX + pad) * inv);
    const minCy = Math.floor((minY - pad) * inv);
    const maxCy = Math.floor((maxY + pad) * inv);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = ((cx + 32768) << 16) | ((cy + 32768) & 0xffff);
        const bucket = this.spatialGrid.get(key);
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          if (!e.isAlive()) {
            continue;
          }
          if (
            e.position.x + e.radius >= minX &&
            e.position.x - e.radius <= maxX &&
            e.position.y + e.radius >= minY &&
            e.position.y - e.radius <= maxY
          ) {
            out.push(e);
          }
        }
      }
    }
    return out;
  }

  /** Returns serialized enemies within a generous interest box around a client's viewport using the spatial grid. */
  public getEnemiesNearViewport(
    centerX: number,
    centerY: number,
    halfViewW: number,
    halfViewH: number,
  ): NetEnemyState[] {
    const margin = 14;
    const maxDx = halfViewW + margin;
    const maxDy = halfViewH + margin;
    const nearby = this.queryEnemiesInAABB(
      centerX - maxDx,
      centerY - maxDy,
      centerX + maxDx,
      centerY + maxDy,
    );
    const out: NetEnemyState[] = new Array(nearby.length);
    for (let i = 0; i < nearby.length; i++) {
      const enemy = nearby[i];
      out[i] = {
        id: enemy.id,
        typeId: enemy.getTypeId(),
        rarity: enemy.rarity,
        x: enemy.position.x,
        y: enemy.position.y,
        vx: enemy.velocity.x,
        vy: enemy.velocity.y,
        facingAngle: enemy.getFacingAngle(),
        hp: enemy.getHp(),
        maxHp: enemy.maxHp,
        radius: enemy.radius,
        isChainSegment: enemy.isChainSegment,
        chainId: enemy.chainId,
        hitFlash: enemy.getHitFlashTimer(),
      };
    }
    return out;
  }

  private isDropEligibleForParticipant(
    drop: LootDrop,
    participant: SimulationPlayerParticipant,
  ): boolean {
    return this.isDropVisibleToIds(drop, participant.id, participant.partyId);
  }

  private isDropVisibleToIds(
    drop: LootDrop,
    playerId: string,
    partyId: string | null,
  ): boolean {
    if (drop.ownerType === 'all') {
      return true;
    }
    if (drop.ownerType === 'player') {
      return drop.ownerPlayerId === playerId;
    }
    if (drop.ownerType === 'party') {
      return partyId !== null && drop.ownerPartyId === partyId;
    }
    return false;
  }

  private rebuildSpatialGrid(cellSize: number, maxEnemyRadius: number): void {
    // Return buckets to pool to avoid per-frame GC allocations
    for (const bucket of this.spatialGrid.values()) {
      bucket.length = 0;
      this.spatialBucketPool.push(bucket);
    }
    this.spatialGrid.clear();
    this.spatialInvCellSize = 1 / cellSize;
    this.spatialMaxEnemyRadius = maxEnemyRadius;

    const inv = this.spatialInvCellSize;
    const count = this.enemies.length;
    for (let i = 0; i < count; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive()) {
        continue;
      }
      const cx = Math.floor(enemy.position.x * inv);
      const cy = Math.floor(enemy.position.y * inv);
      const key = ((cx + 32768) << 16) | ((cy + 32768) & 0xffff);
      let bucket = this.spatialGrid.get(key);
      if (!bucket) {
        bucket = this.spatialBucketPool.pop() ?? [];
        this.spatialGrid.set(key, bucket);
      }
      bucket.push(enemy);
    }
  }

  /**
   * Resolves circle-circle collisions between all enemies (using a pooled spatial hash grid)
   * and between enemies and the player, while keeping everyone out of solid map rocks.
   */
  private resolveEntityCollisions(
    participants: readonly SimulationPlayerParticipant[],
  ): void {
    const count = this.enemies.length;
    if (count === 0) {
      this.rebuildSpatialGrid(4, 1);
      return;
    }

    let maxRadius = 0.5;
    let maxEnemyRadius = 0.5;
    for (let p = 0; p < participants.length; p++) {
      if (participants[p].player.radius > maxRadius) {
        maxRadius = participants[p].player.radius;
      }
    }
    for (let i = 0; i < count; i++) {
      const r = this.enemies[i].radius;
      if (r > maxEnemyRadius) {
        maxEnemyRadius = r;
      }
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

    const grid = this.spatialGrid;
    const cellKey = (cx: number, cy: number): number =>
      ((cx + 32768) << 16) | ((cy + 32768) & 0xffff);
    const lodPhase = this.simFrameCounter & 3;

    // Precompute active player collision zones so far dormant enemies skip redundant pass-2 checks
    const activeZones: { minX: number; maxX: number; minY: number; maxY: number }[] = [];
    for (let p = 0; p < participants.length; p++) {
      const part = participants[p];
      const padX = part.halfViewW + 22;
      const padY = part.halfViewH + 22;
      activeZones.push({
        minX: part.player.position.x - padX,
        maxX: part.player.position.x + padX,
        minY: part.player.position.y - padY,
        maxY: part.player.position.y + padY,
      });
    }

    for (let pass = 0; pass < 2; pass++) {
      const passCount = this.enemies.length;
      if (passCount === 0) {
        break;
      }

      // Build pooled spatial hash for enemy-enemy and subsequent viewport/combat queries
      this.rebuildSpatialGrid(cellSize, maxEnemyRadius);

      // 1. Enemy vs Enemy
      for (let i = 0; i < passCount; i++) {
        const enemy = this.enemies[i];
        if (!enemy.isAlive()) {
          continue;
        }
        // Skip far dormant enemy collisions on off-LOD ticks / 2nd pass
        let nearPlayer = false;
        const ex = enemy.position.x;
        const ey = enemy.position.y;
        for (let z = 0; z < activeZones.length; z++) {
          const zn = activeZones[z];
          if (ex >= zn.minX && ex <= zn.maxX && ey >= zn.minY && ey <= zn.maxY) {
            nearPlayer = true;
            break;
          }
        }
        if (!nearPlayer && (pass > 0 || ((enemy.chainId ?? enemy.id) & 3) !== lodPhase)) {
          continue;
        }

        const cx = Math.floor(ex * invCellSize);
        const cy = Math.floor(ey * invCellSize);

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

      // 2. Enemy vs Every Alive Player (using spatial neighborhood around each player)
      const killedByCollision: Enemy[] = [];
      for (let p = 0; p < participants.length; p++) {
        const participant = participants[p];
        const player = participant.player;
        if (!player.isAlive()) {
          continue;
        }
        const playerInvMass = 1 / Math.max(0.01, player.radius * player.radius);
        const pCx = Math.floor(player.position.x * invCellSize);
        const pCy = Math.floor(player.position.y * invCellSize);
        let playerMoved = false;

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
                const angle = (enemy.id * 2.399963) % (Math.PI * 2);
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

              // Apply mutual collision damage and knockback once per contact cooldown per player
              const cooldownKey = `${participant.id}:${enemy.id}`;
              if (
                player.isAlive() &&
                enemy.isAlive() &&
                !this.contactCooldowns.has(cooldownKey)
              ) {
                this.contactCooldowns.set(cooldownKey, CONTACT_DAMAGE_COOLDOWN);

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
                enemy.recordDamager(participant.id);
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
    // schedule them to die one by one at 0.2s intervals and inherit damager credits
    let curr = enemy.chainNext;
    enemy.chainNext = null;
    let step = 1;
    while (curr) {
      const next = curr.chainNext;
      curr.chainPrev = null;
      curr.copyDamagersFrom(enemy);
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

    const hooks = this.activeHooks;
    if (hooks?.isMultiplayerHost) {
      // Partition damagers into independent loot groups:
      // - Each solo player who damaged the enemy gets their own independent loot roll.
      // - Each distinct party with >=1 damager gets ONE shared loot roll (same drops for party, despawns when collected).
      // - Players who did not damage the enemy (and aren't in a damaging party) get nothing.
      const seenParties = new Set<string>();
      const groups: {
        ownerType: 'player' | 'party';
        ownerPlayerId: string | null;
        ownerPartyId: string | null;
      }[] = [];

      for (const damagerId of enemy.damagerIds) {
        const partyId = hooks.getPartyIdForPlayer(damagerId);
        if (partyId) {
          if (!seenParties.has(partyId)) {
            seenParties.add(partyId);
            groups.push({
              ownerType: 'party',
              ownerPlayerId: null,
              ownerPartyId: partyId,
            });
          }
        } else {
          groups.push({
            ownerType: 'player',
            ownerPlayerId: damagerId,
            ownerPartyId: null,
          });
        }
      }

      for (const group of groups) {
        const baseAngle = Math.random() * Math.PI * 2;
        let dropIndex = 0;
        const rolledRewards = rollEnemyDrops(enemy.definition.drops, enemy.rarity);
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
              {
                id: this.nextLootId++,
                ownerType: group.ownerType,
                ownerPlayerId: group.ownerPlayerId,
                ownerPartyId: group.ownerPartyId,
              },
            );
            this.lootDrops.push(drop);
            if (
              this.isDropVisibleToIds(
                drop,
                hooks.localViewerId,
                hooks.localViewerPartyId,
              )
            ) {
              this.lootLayer.addChild(drop.view);
            }
            dropIndex++;
          }
        }
      }
      return;
    }

    // Solo mode: single roll visible to local player
    const droppedPetals: LootDrop[] = [];
    const baseAngle = Math.random() * Math.PI * 2;
    let dropIndex = 0;

    const rolledRewards = rollEnemyDrops(enemy.definition.drops, enemy.rarity);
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
          { id: this.nextLootId++, ownerType: 'all' },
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

  /** Spawns an enemy of the given type at an explicit world position with a random (or explicit) rarity. */
  public spawnEnemyAt(
    typeId: EnemyTypeId,
    worldX: number,
    worldY: number,
    homeTileX?: number,
    homeTileY?: number,
    rarityOverride?: Rarity,
  ): Enemy | null {
    if (!ENEMY_DEFINITIONS[typeId]) {
      return null;
    }
    const tx = clamp(homeTileX ?? worldToTileX(worldX), 0, MAP_GRID_SIZE - 1);
    const ty = clamp(homeTileY ?? worldToTileY(worldY), 0, MAP_GRID_SIZE - 1);
    const rarity = rarityOverride ?? rollEnemySpawnRarity();
    const enemy = new Enemy(this.nextEnemyId++, typeId, worldX, worldY, tx, ty, rarity);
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
    // Sync chain offset/size from head definitions (scaled by head rarity) onto live trailing segments
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isChainSegment && enemy.definition.segments) {
        const spec = enemy.definition.segments;
        const sizeScale = getEnemyRaritySizeMultiplier(enemy.rarity);
        let curr = enemy.chainNext;
        while (curr) {
          curr.chainOffset = spec.offset * sizeScale;
          curr.radius = spec.size * sizeScale;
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
    this.clearClientMirror();
    for (const enemy of this.enemies) {
      enemy.destroy();
    }
    this.enemies.length = 0;
    this.tileEnemies.fill(null);
    this.spatialGrid.clear();
    this.spatialBucketPool.length = 0;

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
    participants: readonly SimulationPlayerParticipant[],
    spawnChance: number,
  ): void {
    if (spawnChance <= 0) {
      return;
    }

    // Precompute visible tile bounds for each player
    const visibleBounds = participants.map((p) => ({
      minTx: worldToTileX(p.player.position.x - p.halfViewW),
      maxTx: worldToTileX(p.player.position.x + p.halfViewW),
      minTy: worldToTileY(p.player.position.y - p.halfViewH),
      maxTy: worldToTileY(p.player.position.y + p.halfViewH),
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

    const rarity = rollEnemySpawnRarity();
    const scaledRadius = def.radius * getEnemyRaritySizeMultiplier(rarity);

    const tileMinX = tx * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
    const tileMinY = ty * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE;
    const margin = Math.min(scaledRadius, MAP_TILE_SIZE * 0.45);
    const span = Math.max(0, MAP_TILE_SIZE - margin * 2);

    const candidateX = tileMinX + margin + Math.random() * span;
    const candidateY = tileMinY + margin + Math.random() * span;

    let spawnX = candidateX;
    let spawnY = candidateY;
    if (!isCircleOnNormalTile(spawnX, spawnY, scaledRadius)) {
      spawnX = tileToWorldCenterX(tx);
      spawnY = tileToWorldCenterY(ty);
      if (!isCircleOnNormalTile(spawnX, spawnY, Math.min(scaledRadius, MAP_TILE_SIZE * 0.45))) {
        return;
      }
    }

    const enemy = new Enemy(this.nextEnemyId++, typeId, spawnX, spawnY, tx, ty, rarity);
    resolveCircleMapCollision(enemy.position, enemy.radius);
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

    const defaultSegTypeId: EnemyTypeId =
      (spec.segmentTypeId && ENEMY_DEFINITIONS[spec.segmentTypeId]
        ? spec.segmentTypeId
        : null) ??
      (ENEMY_DEFINITIONS[`${head.definition.id}_segment`]
        ? `${head.definition.id}_segment`
        : null) ??
      (ENEMY_DEFINITIONS['caterpillar_segment']
        ? 'caterpillar_segment'
        : head.definition.id);

    const firstSegTypeId: EnemyTypeId =
      spec.firstSegmentTypeId && ENEMY_DEFINITIONS[spec.firstSegmentTypeId]
        ? spec.firstSegmentTypeId
        : defaultSegTypeId;

    head.chainId = head.id;
    let prev = head;
    const angle = head.getFacingAngle();
    const sizeScale = getEnemyRaritySizeMultiplier(head.rarity);
    const scaledOffset = spec.offset * sizeScale;
    const scaledSize = spec.size * sizeScale;

    for (let i = 0; i < spec.count; i++) {
      const segTypeId = i === 0 ? firstSegTypeId : defaultSegTypeId;
      const segX = prev.position.x - Math.cos(angle) * scaledOffset;
      const segY = prev.position.y - Math.sin(angle) * scaledOffset;
      const seg = new Enemy(
        this.nextEnemyId++,
        segTypeId,
        segX,
        segY,
        head.homeTileX,
        head.homeTileY,
        head.rarity,
      );
      seg.chainId = head.id;
      seg.isChainSegment = true;
      seg.chainOffset = scaledOffset;
      seg.radius = scaledSize;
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
    const suffix = `:${enemy.id}`;
    for (const key of this.contactCooldowns.keys()) {
      if (key.endsWith(suffix)) {
        this.contactCooldowns.delete(key);
      }
    }
    if (this.tileEnemies[enemy.homeTileIndex] === enemy) {
      this.tileEnemies[enemy.homeTileIndex] = null;
    }
    enemy.destroy();
  }

  private removeLootAt(index: number): void {
    const [drop] = this.lootDrops.splice(index, 1);
    if (drop.view.parent) {
      drop.view.parent.removeChild(drop.view);
    }
    drop.destroy();
  }
}
