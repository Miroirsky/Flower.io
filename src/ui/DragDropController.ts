import { UI_DRAG_THRESHOLD_PX } from '../../values/ui';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import type { InventoryManager } from '../systems/InventoryManager';
import type { CraftUI } from './CraftUI';
import type { InventoryUI } from './InventoryUI';
import type { PetalBarUI } from './PetalBarUI';
import { createPetalIconSvg } from './petalIcon';

type DragSource =
  | { kind: 'inventory'; instanceId: string }
  | { kind: 'slot'; slotIndex: number }
  | { kind: 'craft-collection' }
  | { kind: 'craft-slot'; slotIndex: number };

interface ActiveDrag {
  readonly source: DragSource;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly initialShiftKey: boolean;
  hasMovedPastThreshold: boolean;
  ghostEl: HTMLDivElement | null;
}

const DRAG_THRESHOLD_PX = UI_DRAG_THRESHOLD_PX;

export class DragDropController {
  private readonly mount: HTMLElement;
  private readonly inventory: InventoryManager;
  private readonly inventoryUI: InventoryUI;
  private readonly petalBarUI: PetalBarUI;
  private readonly craftUI: CraftUI | null;

  private activeDrag: ActiveDrag | null = null;

  constructor(
    mount: HTMLElement,
    inventory: InventoryManager,
    inventoryUI: InventoryUI,
    petalBarUI: PetalBarUI,
    craftUI: CraftUI | null = null,
  ) {
    this.mount = mount;
    this.inventory = inventory;
    this.inventoryUI = inventoryUI;
    this.petalBarUI = petalBarUI;
    this.craftUI = craftUI;

    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
  }

  public startFromInventory(
    instanceId: string,
    petalId: PetalTypeId,
    rarity: Rarity,
    event: PointerEvent,
  ): void {
    this.cancelDrag();
    this.activeDrag = {
      source: { kind: 'inventory', instanceId },
      petalId,
      rarity,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initialShiftKey: event.shiftKey,
      hasMovedPastThreshold: false,
      ghostEl: null,
    };
  }

  public startFromPetalSlot(
    slotIndex: number,
    petalId: PetalTypeId,
    rarity: Rarity,
    event: PointerEvent,
  ): void {
    this.cancelDrag();
    this.activeDrag = {
      source: { kind: 'slot', slotIndex },
      petalId,
      rarity,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initialShiftKey: event.shiftKey,
      hasMovedPastThreshold: false,
      ghostEl: null,
    };
  }

  public startFromCraftCollection(
    petalId: PetalTypeId,
    rarity: Rarity,
    event: PointerEvent,
  ): void {
    this.cancelDrag();
    this.activeDrag = {
      source: { kind: 'craft-collection' },
      petalId,
      rarity,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initialShiftKey: event.shiftKey,
      hasMovedPastThreshold: false,
      ghostEl: null,
    };
  }

  public startFromCraftSlot(
    slotIndex: number,
    petalId: PetalTypeId,
    rarity: Rarity,
    event: PointerEvent,
  ): void {
    this.cancelDrag();
    this.activeDrag = {
      source: { kind: 'craft-slot', slotIndex },
      petalId,
      rarity,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initialShiftKey: event.shiftKey,
      hasMovedPastThreshold: false,
      ghostEl: null,
    };
  }

  public destroy(): void {
    this.cancelDrag();
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const drag = this.activeDrag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }

    if (!drag.hasMovedPastThreshold) {
      const dist = Math.hypot(
        event.clientX - drag.startX,
        event.clientY - drag.startY,
      );
      if (dist < DRAG_THRESHOLD_PX) {
        return;
      }
      drag.hasMovedPastThreshold = true;
      drag.ghostEl = this.createDragGhost(drag.petalId, drag.rarity);
      this.mount.appendChild(drag.ghostEl);
      document.body.classList.add('is-dragging-petal');
    }

    if (drag.ghostEl) {
      drag.ghostEl.style.left = `${event.clientX}px`;
      drag.ghostEl.style.top = `${event.clientY}px`;
    }

    if (
      drag.source.kind === 'craft-collection' ||
      drag.source.kind === 'craft-slot'
    ) {
      this.petalBarUI.setDropHighlight(-1);
      const hoveredCraftSlot =
        this.craftUI?.getCraftSlotIndexAtPoint(event.clientX, event.clientY) ??
        -1;
      if (hoveredCraftSlot !== -1 && this.craftUI) {
        const isValid =
          drag.source.kind === 'craft-slot'
            ? hoveredCraftSlot !== drag.source.slotIndex
            : this.craftUI.canDropFromCollection(
                hoveredCraftSlot,
                drag.petalId,
                drag.rarity,
              );
        this.craftUI.setDropHighlight(hoveredCraftSlot, isValid);
      } else {
        this.craftUI?.setDropHighlight(-1, true);
      }
      return;
    }

    this.craftUI?.setDropHighlight(-1, true);
    const hoveredSlot = this.petalBarUI.getSlotIndexAtPoint(
      event.clientX,
      event.clientY,
    );
    this.petalBarUI.setDropHighlight(hoveredSlot);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const drag = this.activeDrag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }

    const shiftActive = event.shiftKey || drag.initialShiftKey;

    if (drag.source.kind === 'craft-collection') {
      if (drag.hasMovedPastThreshold) {
        const targetCraftSlot =
          this.craftUI?.getCraftSlotIndexAtPoint(event.clientX, event.clientY) ??
          -1;
        if (targetCraftSlot !== -1) {
          this.craftUI?.handleCollectionDrop(
            targetCraftSlot,
            drag.petalId,
            drag.rarity,
          );
        }
      } else {
        this.craftUI?.handleCollectionClick(
          drag.petalId,
          drag.rarity,
          shiftActive,
        );
      }
      this.cancelDrag();
      return;
    }

    if (drag.source.kind === 'craft-slot') {
      if (drag.hasMovedPastThreshold) {
        const targetCraftSlot =
          this.craftUI?.getCraftSlotIndexAtPoint(event.clientX, event.clientY) ??
          -1;
        this.craftUI?.handleCraftSlotDrop(
          drag.source.slotIndex,
          targetCraftSlot,
          shiftActive,
        );
      } else {
        this.craftUI?.handleCraftSlotClick(drag.source.slotIndex, shiftActive);
      }
      this.cancelDrag();
      return;
    }

    if (drag.hasMovedPastThreshold) {
      const targetSlot = this.petalBarUI.getSlotIndexAtPoint(
        event.clientX,
        event.clientY,
      );

      if (drag.source.kind === 'inventory') {
        if (targetSlot !== -1) {
          this.inventory.equipFromInventory(drag.source.instanceId, targetSlot);
        }
      } else {
        if (targetSlot !== -1) {
          this.inventory.moveOrSwapEquipped(drag.source.slotIndex, targetSlot);
        } else if (
          this.inventoryUI.containsPoint(event.clientX, event.clientY) ||
          !this.isNearPetalBar(event.clientX, event.clientY)
        ) {
          this.inventory.unequipSlot(drag.source.slotIndex);
        }
      }
    } else if (shiftActive) {
      if (drag.source.kind === 'inventory') {
        this.inventory.equipToFirstEmptySlot(drag.source.instanceId);
      } else if (drag.source.kind === 'slot') {
        this.inventory.unequipSlot(drag.source.slotIndex);
      }
    }

    this.cancelDrag();
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (this.activeDrag && event.pointerId === this.activeDrag.pointerId) {
      this.cancelDrag();
    }
  };

  private isNearPetalBar(clientX: number, clientY: number): boolean {
    return this.petalBarUI.getSlotIndexAtPoint(clientX, clientY) !== -1;
  }

  private cancelDrag(): void {
    if (!this.activeDrag) {
      return;
    }
    this.activeDrag.ghostEl?.remove();
    this.activeDrag = null;
    this.petalBarUI.setDropHighlight(-1);
    this.craftUI?.setDropHighlight(-1, true);
    document.body.classList.remove('is-dragging-petal');
  }

  private createDragGhost(petalId: PetalTypeId, rarity: Rarity): HTMLDivElement {
    const def = PETAL_DEFINITIONS[petalId];
    const rarityMeta = RARITY_META[rarity];

    const ghost = document.createElement('div');
    ghost.className = 'petal-card petal-drag-ghost';
    ghost.style.backgroundColor = rarityMeta.cardFill;
    ghost.style.borderColor = rarityMeta.cardBorder;

    const iconWrap = document.createElement('div');
    iconWrap.className = 'petal-card-icon';
    iconWrap.appendChild(createPetalIconSvg(petalId, 38, rarity));

    const nameEl = document.createElement('span');
    nameEl.className = 'petal-card-name outlined-text';
    nameEl.textContent = def.name;

    ghost.append(iconWrap, nameEl);
    return ghost;
  }
}
