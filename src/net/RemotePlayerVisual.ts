import { Container } from 'pixi.js';
import { Petal } from '../entities/Petal';
import { Player } from '../entities/Player';
import type { InventoryItem } from '../systems/InventoryManager';
import type { NetPetalState, NetPlayerState } from './protocol';

const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;

/**
 * Client-side visual representation of a remote player (their flower body, name tag,
 * party highlight, HP bar, and host-synced orbiting petals).
 */
export class RemotePlayerVisual {
  public readonly player: Player;
  public readonly petalContainer: Container;

  private readonly petalsBySlot = new Map<number, Petal>();
  private targetX: number;
  private targetY: number;
  private targetLookX = 0;
  private targetLookY = 0;
  private latestPetals: readonly NetPetalState[] = [];
  private instanceSeq = 1;

  constructor(initial: NetPlayerState) {
    this.player = new Player(initial.x, initial.y);
    this.player.setDisplayName(initial.name);
    this.petalContainer = new Container();
    this.targetX = initial.x;
    this.targetY = initial.y;
    this.targetLookX = initial.lookX;
    this.targetLookY = initial.lookY;
    this.applySnapshot(initial, false, false);
  }

  public applySnapshot(
    state: NetPlayerState,
    isPartyMember: boolean,
    isPartyLeader: boolean,
  ): void {
    this.targetX = state.x;
    this.targetY = state.y;
    this.targetLookX = state.lookX;
    this.targetLookY = state.lookY;
    this.latestPetals = state.petals;

    this.player.setDisplayName(state.name);
    this.player.setPartyHighlight(isPartyMember, isPartyLeader);
    this.player.applyAuthoritativeHealth(state.hp, state.alive, state.hitFlash);
    this.player.setDefeatedVisual(state.defeatedVisual || !state.alive);

    // Reconcile petal sprite instances against latest slot specs
    const seenSlots = new Set<number>();
    for (let i = 0; i < state.petals.length; i++) {
      const pState = state.petals[i];
      seenSlots.add(pState.slotIndex);
      const existing = this.petalsBySlot.get(pState.slotIndex);
      if (
        existing &&
        existing.item.petalId === pState.petalId &&
        existing.item.rarity === pState.rarity
      ) {
        continue;
      }
      if (existing) {
        this.petalContainer.removeChild(existing.view);
        existing.destroy();
      }
      const syntheticItem: InventoryItem = {
        instanceId: `vis_${this.instanceSeq++}`,
        petalId: pState.petalId,
        rarity: pState.rarity,
      };
      const nextPetal = new Petal(syntheticItem, true);
      this.petalsBySlot.set(pState.slotIndex, nextPetal);
      this.petalContainer.addChild(nextPetal.view);
    }

    for (const [slotIdx, petal] of this.petalsBySlot) {
      if (!seenSlots.has(slotIdx)) {
        this.petalContainer.removeChild(petal.view);
        petal.destroy();
        this.petalsBySlot.delete(slotIdx);
      }
    }
  }

  public updateAndRender(
    cameraX: number,
    cameraY: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
    deltaTime: number,
  ): void {
    const dt = Math.max(deltaTime, 0);
    const smooth = 1 - Math.exp(-16 * dt);

    const distSq =
      (this.targetX - this.player.position.x) ** 2 +
      (this.targetY - this.player.position.y) ** 2;
    if (distSq > 25) {
      this.player.position.x = this.targetX;
      this.player.position.y = this.targetY;
    } else {
      this.player.position.x += (this.targetX - this.player.position.x) * smooth;
      this.player.position.y += (this.targetY - this.player.position.y) * smooth;
    }

    const curLook = this.player.getLookOffset();
    this.player.setLookOffset(
      curLook.x + (this.targetLookX - curLook.x) * smooth,
      curLook.y + (this.targetLookY - curLook.y) * smooth,
    );

    const screenX =
      centerX + (this.player.position.x - cameraX) * pixelsPerWorldUnit;
    const screenY =
      centerY + (this.player.position.y - cameraY) * pixelsPerWorldUnit;

    this.player.syncVisuals(screenX, screenY, pixelsPerWorldUnit);

    const showPetals = !this.player.isDefeatedVisual() && this.player.isAlive();
    this.petalContainer.visible = showPetals;

    if (showPetals) {
      for (let i = 0; i < this.latestPetals.length; i++) {
        const net = this.latestPetals[i];
        const petal = this.petalsBySlot.get(net.slotIndex);
        if (!petal) {
          continue;
        }
        // Smooth petal positions slightly while tracking remote player
        const curX = petal.worldPosition.x;
        const curY = petal.worldPosition.y;
        const pDistSq = (net.worldX - curX) ** 2 + (net.worldY - curY) ** 2;
        if (pDistSq > 16 || (curX === 0 && curY === 0)) {
          petal.setWorldPosition(net.worldX, net.worldY);
        } else {
          petal.setWorldPosition(
            curX + (net.worldX - curX) * smooth,
            curY + (net.worldY - curY) * smooth,
          );
        }

        petal.syncVisuals(
          cameraX,
          cameraY,
          centerX,
          centerY,
          pixelsPerWorldUnit,
          net.facingAngle,
        );
        const scale =
          (pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT) *
          Math.max(0, Math.min(1, net.spawnProgress));
        petal.view.scale.set(scale);
        petal.view.visible = net.alive || net.spawnProgress > 0.001;
      }
    }
  }

  public refreshPetalVisuals(): void {
    for (const [slotIdx, oldPetal] of this.petalsBySlot) {
      this.petalContainer.removeChild(oldPetal.view);
      const item = oldPetal.item;
      oldPetal.destroy();
      const rebuilt = new Petal(item, true);
      this.petalsBySlot.set(slotIdx, rebuilt);
      this.petalContainer.addChild(rebuilt.view);
    }
  }

  public destroy(): void {
    for (const petal of this.petalsBySlot.values()) {
      petal.destroy();
    }
    this.petalsBySlot.clear();
    if (this.petalContainer.parent) {
      this.petalContainer.parent.removeChild(this.petalContainer);
    }
    this.petalContainer.destroy({ children: true });
    if (this.player.view.parent) {
      this.player.view.parent.removeChild(this.player.view);
    }
    this.player.destroy();
  }
}
