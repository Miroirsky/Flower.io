import { Container } from 'pixi.js';
import { Petal } from '../entities/Petal';
import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import type { InventoryManager } from './InventoryManager';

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
      const currentRadius = orbitRadius * petal.getSpawnProgress();
      const worldX = player.position.x + Math.cos(angle) * currentRadius;
      const worldY = player.position.y + Math.sin(angle) * currentRadius;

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
