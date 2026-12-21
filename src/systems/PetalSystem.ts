import { Container } from 'pixi.js';
import type { Enemy } from '../entities/Enemy';
import { Petal } from '../entities/Petal';
import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import type { InventoryManager } from './InventoryManager';

const SUNFLOWER_PETAL_ID = 'sunflower';
/** Max distance (world units) from a Sunflower's orbit slot to detect enemies. */
const SUNFLOWER_DETECTION_RADIUS = 2.5;
/** Max distance (world units) a Sunflower can deviate from its orbit slot toward a target. */
const SUNFLOWER_MAX_OFFSET = 2.2;
/** Exponential smoothing rate when steering toward a targeted enemy. */
const SUNFLOWER_CHASE_SMOOTHING = 7.5;
/** Exponential smoothing rate when returning to the normal orbit slot. */
const SUNFLOWER_RETURN_SMOOTHING = 5.5;

export interface PetalSlotCooldownState {
  readonly slotIndex: number;
  readonly alive: boolean;
  readonly cooldownRemaining: number;
  readonly cooldownTotal: number;
}

export class PetalSystem {
  public readonly view: Container;

  private readonly inventory: InventoryManager;
  private readonly slots: (Petal | null)[];
  private readonly unsubscribeInventory: () => void;
  private orbitAngle = 0;

  constructor(inventory: InventoryManager) {
    this.inventory = inventory;
    this.view = new Container();
    this.slots = new Array<Petal | null>(inventory.getSlotCount()).fill(null);

    this.syncSlotsFromInventory();
    this.unsubscribeInventory = this.inventory.subscribe(() => {
      this.syncSlotsFromInventory();
    });
  }

  public update(
    player: Player,
    enemies: readonly Enemy[],
    deltaTime: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
  ): void {
    const { orbitRadius, rotationSpeedRadPerSec } = GAME_CONFIG.petals;

    this.orbitAngle = (this.orbitAngle + rotationSpeedRadPerSec * deltaTime) % (Math.PI * 2);

    const equippedPetals: Petal[] = [];
    for (const petal of this.slots) {
      if (petal) {
        equippedPetals.push(petal);
      }
    }

    const count = equippedPetals.length;
    if (count === 0) {
      return;
    }

    const angleStep = (Math.PI * 2) / count;
    for (let i = 0; i < count; i++) {
      const petal = equippedPetals[i];
      petal.update(deltaTime);

      const angle = this.orbitAngle + i * angleStep;
      const spawnProgress = petal.getSpawnProgress();
      const currentRadius = orbitRadius * spawnProgress;
      const orbitX = player.position.x + Math.cos(angle) * currentRadius;
      const orbitY = player.position.y + Math.sin(angle) * currentRadius;

      let worldX = orbitX;
      let worldY = orbitY;

      if (petal.definition.id === SUNFLOWER_PETAL_ID && petal.isAlive()) {
        const offset = this.updateSunflowerTargeting(
          petal,
          orbitX,
          orbitY,
          spawnProgress,
          enemies,
          deltaTime,
        );
        worldX += offset.x;
        worldY += offset.y;
      }

      petal.setWorldPosition(worldX, worldY);
      petal.syncVisuals(
        player.position.x,
        player.position.y,
        centerX,
        centerY,
        pixelsPerWorldUnit,
      );
    }
  }

  /** Returns all currently active (alive) orbiting petals for collision checks. */
  public getActivePetals(): Petal[] {
    const active: Petal[] = [];
    for (const petal of this.slots) {
      if (petal && petal.isAlive()) {
        active.push(petal);
      }
    }
    return active;
  }

  /** Returns cooldown state for every petal bar slot for HUD rendering. */
  public getSlotCooldownStates(): PetalSlotCooldownState[] {
    return this.slots.map((petal, slotIndex) => {
      if (!petal) {
        return {
          slotIndex,
          alive: true,
          cooldownRemaining: 0,
          cooldownTotal: 0,
        };
      }
      return {
        slotIndex,
        alive: petal.isAlive(),
        cooldownRemaining: petal.getCooldownRemaining(),
        cooldownTotal: petal.getCooldownTotal(),
      };
    });
  }

  public destroy(): void {
    this.unsubscribeInventory();
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i]?.destroy();
      this.slots[i] = null;
    }
    this.view.destroy({ children: true });
  }

  /** Rebuilds orbiting petal meshes/stats from live PETAL_DEFINITIONS (used when Creative Mode edits petals). */
  public refreshVisuals(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const existing = this.slots[i];
      if (!existing) {
        continue;
      }
      this.view.removeChild(existing.view);
      existing.destroy();
      this.slots[i] = null;
    }
    this.syncSlotsFromInventory();
  }

  private updateSunflowerTargeting(
    petal: Petal,
    orbitX: number,
    orbitY: number,
    spawnProgress: number,
    enemies: readonly Enemy[],
    deltaTime: number,
  ): { x: number; y: number } {
    const prevOffset = petal.getTargetOffset();
    const currentX = orbitX + prevOffset.x;
    const currentY = orbitY + prevOffset.y;

    const detectionRadiusSq = SUNFLOWER_DETECTION_RADIUS * SUNFLOWER_DETECTION_RADIUS;
    let closestEnemy: Enemy | null = null;
    let closestDistSq = Infinity;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (!enemy.isAlive()) {
        continue;
      }

      // Only consider enemies within the Sunflower's limited detection radius around its orbit slot
      const odx = enemy.position.x - orbitX;
      const ody = enemy.position.y - orbitY;
      if (odx * odx + ody * ody > detectionRadiusSq) {
        continue;
      }

      // Prioritize the closest enemy to the Sunflower
      const pdx = enemy.position.x - currentX;
      const pdy = enemy.position.y - currentY;
      const distSq = pdx * pdx + pdy * pdy;
      if (distSq < closestDistSq) {
        closestDistSq = distSq;
        closestEnemy = enemy;
      }
    }

    let desiredX = 0;
    let desiredY = 0;
    let smoothing = SUNFLOWER_RETURN_SMOOTHING;

    if (closestEnemy) {
      let dx = closestEnemy.position.x - orbitX;
      let dy = closestEnemy.position.y - orbitY;
      const dist = Math.hypot(dx, dy);
      if (dist > SUNFLOWER_MAX_OFFSET) {
        const scale = SUNFLOWER_MAX_OFFSET / dist;
        dx *= scale;
        dy *= scale;
      }
      desiredX = dx * spawnProgress;
      desiredY = dy * spawnProgress;
      smoothing = SUNFLOWER_CHASE_SMOOTHING;
    }

    const alpha = 1 - Math.exp(-smoothing * Math.max(deltaTime, 0));
    let nextX = prevOffset.x + (desiredX - prevOffset.x) * alpha;
    let nextY = prevOffset.y + (desiredY - prevOffset.y) * alpha;

    if (!closestEnemy && nextX * nextX + nextY * nextY < 1e-6) {
      nextX = 0;
      nextY = 0;
    }

    petal.setTargetOffset(nextX, nextY);
    return { x: nextX, y: nextY };
  }

  private syncSlotsFromInventory(): void {
    const equipped = this.inventory.getEquippedSlots();

    for (let i = 0; i < this.slots.length; i++) {
      const desiredItem = equipped[i] ?? null;
      const currentPetal = this.slots[i];

      if (currentPetal && desiredItem && currentPetal.item.instanceId === desiredItem.instanceId) {
        continue;
      }

      if (currentPetal) {
        this.view.removeChild(currentPetal.view);
        currentPetal.destroy();
        this.slots[i] = null;
      }

      if (desiredItem) {
        const nextPetal = new Petal(desiredItem);
        this.slots[i] = nextPetal;
        this.view.addChild(nextPetal.view);
      }
    }
  }
}
