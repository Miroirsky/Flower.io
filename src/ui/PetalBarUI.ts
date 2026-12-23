import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import type { InventoryManager } from '../systems/InventoryManager';
import type { PetalSlotCooldownState } from '../systems/PetalSystem';
import { createPetalIconSvg } from './petalIcon';

export interface PetalSlotDragStart {
  readonly slotIndex: number;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly event: PointerEvent;
}

export interface PetalSlotHoverPayload {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly clientX: number;
  readonly clientY: number;
}

export interface PetalBarUIOptions {
  readonly onSlotPointerDown: (payload: PetalSlotDragStart) => void;
  readonly onSlotHover?: (payload: PetalSlotHoverPayload) => void;
  readonly onSlotHoverMove?: (clientX: number, clientY: number) => void;
  readonly onSlotHoverEnd?: () => void;
}

interface SlotDomRefs {
  readonly root: HTMLDivElement;
  readonly content: HTMLDivElement;
  readonly cooldownFill: HTMLDivElement;
  readonly cooldownLabel: HTMLSpanElement;
  lastRenderedInstanceId: string | null;
  lastCooldownText: string;
  lastCooldownRatio: number;
}

function formatCooldownSeconds(seconds: number): string {
  if (seconds <= 0) {
    return '';
  }
  if (seconds < 1) {
    return `${seconds.toFixed(2)}s`;
  }
  return `${seconds.toFixed(1)}s`;
}

export class PetalBarUI {
  private readonly mount: HTMLElement;
  private readonly inventory: InventoryManager;
  private readonly options: PetalBarUIOptions;
  private readonly unsubscribeInventory: () => void;

  private readonly barElement: HTMLDivElement;
  private readonly slots: SlotDomRefs[] = [];

  constructor(
    mount: HTMLElement,
    inventory: InventoryManager,
    options: PetalBarUIOptions,
  ) {
    this.mount = mount;
    this.inventory = inventory;
    this.options = options;

    this.barElement = document.createElement('div');
    this.barElement.className = 'petal-bar';
    this.barElement.setAttribute('aria-label', 'Equipped Petals');

    const slotCount = this.inventory.getSlotCount();
    for (let i = 0; i < slotCount; i++) {
      const slotEl = document.createElement('div');
      slotEl.className = 'petal-slot is-empty';
      slotEl.dataset.slotIndex = String(i);

      const content = document.createElement('div');
      content.className = 'petal-slot-content';

      const cooldownOverlay = document.createElement('div');
      cooldownOverlay.className = 'petal-slot-cooldown-overlay';

      const cooldownFill = document.createElement('div');
      cooldownFill.className = 'petal-slot-cooldown-fill';

      const cooldownLabel = document.createElement('span');
      cooldownLabel.className = 'petal-slot-cooldown-text outlined-text';

      cooldownOverlay.append(cooldownFill, cooldownLabel);
      slotEl.append(content, cooldownOverlay);

      slotEl.addEventListener('pointerenter', (event) => {
        const equipped = this.inventory.getEquippedSlot(i);
        if (!equipped) {
          this.options.onSlotHoverEnd?.();
          return;
        }
        this.options.onSlotHover?.({
          petalId: equipped.petalId,
          rarity: equipped.rarity,
          clientX: event.clientX,
          clientY: event.clientY,
        });
      });

      slotEl.addEventListener('pointermove', (event) => {
        const equipped = this.inventory.getEquippedSlot(i);
        if (!equipped) {
          this.options.onSlotHoverEnd?.();
          return;
        }
        this.options.onSlotHoverMove?.(event.clientX, event.clientY);
      });

      slotEl.addEventListener('pointerleave', () => {
        this.options.onSlotHoverEnd?.();
      });

      slotEl.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) {
          return;
        }
        const equipped = this.inventory.getEquippedSlot(i);
        if (!equipped) {
          return;
        }
        event.preventDefault();
        this.options.onSlotHoverEnd?.();
        this.options.onSlotPointerDown({
          slotIndex: i,
          petalId: equipped.petalId,
          rarity: equipped.rarity,
          event,
        });
      });

      this.barElement.appendChild(slotEl);
      this.slots.push({
        root: slotEl,
        content,
        cooldownFill,
        cooldownLabel,
        lastRenderedInstanceId: null,
        lastCooldownText: '',
        lastCooldownRatio: 0,
      });
    }

    this.mount.appendChild(this.barElement);

    this.unsubscribeInventory = this.inventory.subscribe(() => {
      this.renderSlots();
    });

    this.renderSlots();
  }

  /** Finds the petal bar slot index under the given client pointer coordinates, or -1. */
  public getSlotIndexAtPoint(clientX: number, clientY: number): number {
    for (let i = 0; i < this.slots.length; i++) {
      const rect = this.slots[i].root.getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return i;
      }
    }
    return -1;
  }

  public setDropHighlight(slotIndex: number): void {
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].root.classList.toggle('is-drop-target', i === slotIndex);
    }
  }

  /** Efficiently updates cooldown curtains and remaining-seconds labels every frame. */
  public updateCooldowns(states: readonly PetalSlotCooldownState[]): void {
    for (let i = 0; i < this.slots.length; i++) {
      const ref = this.slots[i];
      const state = states[i];

      const onCooldown =
        Boolean(state) && !state.alive && state.cooldownTotal > 0 && state.cooldownRemaining > 0;
      const ratio = onCooldown
        ? Math.min(1, Math.max(0, state.cooldownRemaining / state.cooldownTotal))
        : 0;
      const text = onCooldown ? formatCooldownSeconds(state.cooldownRemaining) : '';

      if (Math.abs(ratio - ref.lastCooldownRatio) > 0.002 || (ratio === 0 && ref.lastCooldownRatio !== 0)) {
        ref.lastCooldownRatio = ratio;
        ref.cooldownFill.style.height = `${(ratio * 100).toFixed(1)}%`;
        ref.root.classList.toggle('is-on-cooldown', ratio > 0);
      }

      if (text !== ref.lastCooldownText) {
        ref.lastCooldownText = text;
        ref.cooldownLabel.textContent = text;
      }
    }
  }

  public destroy(): void {
    this.unsubscribeInventory();
    this.barElement.remove();
  }

  /** Forces a full re-render of all equipped petal slots (e.g. after Creative Mode edits). */
  public refresh(): void {
    for (const ref of this.slots) {
      ref.lastRenderedInstanceId = null;
    }
    this.renderSlots();
  }

  private renderSlots(): void {
    const equipped = this.inventory.getEquippedSlots();

    for (let i = 0; i < this.slots.length; i++) {
      const ref = this.slots[i];
      const item = equipped[i] ?? null;
      const nextId = item ? item.instanceId : null;

      if (ref.lastRenderedInstanceId === nextId) {
        continue;
      }
      ref.lastRenderedInstanceId = nextId;
      ref.content.replaceChildren();

      if (!item) {
        ref.root.classList.add('is-empty');
        ref.root.classList.remove('is-on-cooldown');
        ref.root.style.backgroundColor = '';
        ref.root.style.borderColor = '';
        ref.cooldownFill.style.height = '0%';
        ref.cooldownLabel.textContent = '';
        ref.lastCooldownRatio = 0;
        ref.lastCooldownText = '';
        continue;
      }

      const def = PETAL_DEFINITIONS[item.petalId];
      const rarityMeta = RARITY_META[item.rarity];

      ref.root.classList.remove('is-empty');
      ref.root.style.backgroundColor = rarityMeta.cardFill;
      ref.root.style.borderColor = rarityMeta.cardBorder;

      const iconWrap = document.createElement('div');
      iconWrap.className = 'petal-card-icon';
      iconWrap.appendChild(createPetalIconSvg(item.petalId, 42, item.rarity));

      const nameEl = document.createElement('span');
      nameEl.className = 'petal-slot-name outlined-text';
      nameEl.textContent = def.name;

      ref.content.append(iconWrap, nameEl);
    }
  }
}
