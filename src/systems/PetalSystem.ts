import { Container } from 'pixi.js';
import type { Enemy } from '../entities/Enemy';
import { Petal } from '../entities/Petal';
import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import type { InventoryManager } from './InventoryManager';

const DAISY_PETAL_ID = 'custom_petal';
/** Max distance (world units) from the player within which Daisy detects and follows enemies. */
const DAISY_DETECTION_RADIUS = 6;
/** Max distance (world units) a Daisy can travel away from the player while following an enemy. */
const DAISY_MAX_RANGE_FROM_PLAYER = 8;
/** Homing speed (world units/sec) when a Daisy is following a targeted enemy. */
const DAISY_CHASE_SPEED = 12.0;
/** Exponential smoothing rate when returning to the normal orbit slot. */
const DAISY_RETURN_SMOOTHING = 6.0;
/** Exponential smoothing rate when turning Daisy toward a target or back to orbit. */
const DAISY_ROTATION_SMOOTHING = 18.0;

function normalizeAngleRad(angle: number): number {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) {
    a += Math.PI * 2;
  }
  return a - Math.PI;
}

function isDaisyPetal(petal: Petal): boolean {
  const id = petal.definition.id.toLowerCase();
  const name = petal.definition.name.trim().toLowerCase();
  return id === DAISY_PETAL_ID || id === 'daisy' || name === 'daisy';
}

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
  private readonly daisyFacingAngles = new WeakMap<Petal, number>();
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
      const petalOrbitRadius = Number.isFinite(petal.definition.offset)
        ? petal.definition.offset
        : orbitRadius;
      const currentRadius = petalOrbitRadius * spawnProgress;
      const orbitX = player.position.x + Math.cos(angle) * currentRadius;
      const orbitY = player.position.y + Math.sin(angle) * currentRadius;

      let worldX = orbitX;
      let worldY = orbitY;
      let facingAngle = angle;

      if (isDaisyPetal(petal)) {
        if (petal.isAlive()) {
          const targeting = this.updateDaisyTargeting(
            petal,
            player.position.x,
            player.position.y,
            orbitX,
            orbitY,
            spawnProgress,
            enemies,
            deltaTime,
          );
          worldX += targeting.offsetX;
          worldY += targeting.offsetY;

          const desiredAngle = targeting.targetAngle ?? angle;
          const prevAngle = this.daisyFacingAngles.get(petal);
          if (prevAngle === undefined) {
            facingAngle = desiredAngle;
          } else {
            const diff = normalizeAngleRad(desiredAngle - prevAngle);
            if (Math.abs(diff) < 1e-4) {
              facingAngle = desiredAngle;
            } else {
              const turnAlpha =
                1 - Math.exp(-DAISY_ROTATION_SMOOTHING * Math.max(deltaTime, 0));
              facingAngle = prevAngle + diff * turnAlpha;
            }
          }
          this.daisyFacingAngles.set(petal, facingAngle);
        } else {
          this.daisyFacingAngles.delete(petal);
        }
      }

      petal.setWorldPosition(worldX, worldY);
      petal.syncVisuals(
        player.position.x,
        player.position.y,
        centerX,
        centerY,
        pixelsPerWorldUnit,
        facingAngle,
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

  private updateDaisyTargeting(
    petal: Petal,
    playerX: number,
    playerY: number,
    orbitX: number,
    orbitY: number,
    spawnProgress: number,
    enemies: readonly Enemy[],
    deltaTime: number,
  ): { offsetX: number; offsetY: number; targetAngle: number | null } {
    const prevOffset = petal.getTargetOffset();
    const currentX = orbitX + prevOffset.x;
    const currentY = orbitY + prevOffset.y;

    const detectionRadiusSq = DAISY_DETECTION_RADIUS * DAISY_DETECTION_RADIUS;
    let closestEnemy: Enemy | null = null;
    let closestDistSq = Infinity;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (!enemy.isAlive()) {
        continue;
      }

      // Only follow enemies within Daisy's detection range around the player
      const playerDx = enemy.position.x - playerX;
      const playerDy = enemy.position.y - playerY;
      if (playerDx * playerDx + playerDy * playerDy > detectionRadiusSq) {
        continue;
      }

      // Target the closest eligible enemy to this Daisy
      const pdx = enemy.position.x - currentX;
      const pdy = enemy.position.y - currentY;
      const distSq = pdx * pdx + pdy * pdy;
      if (distSq < closestDistSq) {
        closestDistSq = distSq;
        closestEnemy = enemy;
      }
    }

    let nextOffsetX: number;
    let nextOffsetY: number;
    let targetAngle: number | null = null;

    if (closestEnemy) {
      const dx = closestEnemy.position.x - currentX;
      const dy = closestEnemy.position.y - currentY;
      const dist = Math.hypot(dx, dy);
      const speed = DAISY_CHASE_SPEED * (0.35 + 0.65 * spawnProgress);
      const step = Math.min(dist, speed * Math.max(deltaTime, 0));

      let nextWorldX = currentX;
      let nextWorldY = currentY;
      if (dist > 1e-4) {
        nextWorldX += (dx / dist) * step;
        nextWorldY += (dy / dist) * step;
        targetAngle = Math.atan2(dy, dx);
      }

      // Keep Daisy tethered within max range of the player
      const fromPlayerX = nextWorldX - playerX;
      const fromPlayerY = nextWorldY - playerY;
      const distFromPlayer = Math.hypot(fromPlayerX, fromPlayerY);
      if (distFromPlayer > DAISY_MAX_RANGE_FROM_PLAYER) {
        const clampScale = DAISY_MAX_RANGE_FROM_PLAYER / distFromPlayer;
        nextWorldX = playerX + fromPlayerX * clampScale;
        nextWorldY = playerY + fromPlayerY * clampScale;
      }

      nextOffsetX = nextWorldX - orbitX;
      nextOffsetY = nextWorldY - orbitY;
    } else {
      const alpha = 1 - Math.exp(-DAISY_RETURN_SMOOTHING * Math.max(deltaTime, 0));
      nextOffsetX = prevOffset.x * (1 - alpha);
      nextOffsetY = prevOffset.y * (1 - alpha);

      if (nextOffsetX * nextOffsetX + nextOffsetY * nextOffsetY < 1e-6) {
        nextOffsetX = 0;
        nextOffsetY = 0;
      }
    }

    petal.setTargetOffset(nextOffsetX, nextOffsetY);
    return { offsetX: nextOffsetX, offsetY: nextOffsetY, targetAngle };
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
