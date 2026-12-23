import {
  UI_CRAFT_BUTTON_LABEL,
  UI_CRAFT_EMPTY_COLLECTION_TEXT,
  UI_CRAFT_INSTRUCTION_PRIMARY,
  UI_CRAFT_INSTRUCTION_SECONDARY,
  UI_CRAFT_TITLE,
  UI_CRAFT_TOGGLE_KEY,
  UI_CRAFT_TOGGLE_KEY_LABEL,
} from '../../values/ui';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import {
  formatCraftSuccessChance,
  RARITY_META,
  type Rarity,
} from '../data/rarities';
import type {
  CraftAttemptResult,
  CraftBatchResult,
  CraftingSystem,
} from '../systems/CraftingSystem';
import type { PetalHoverPayload } from './InventoryUI';
import { createCraftIconSvg, createPetalIconSvg } from './petalIcon';

export interface CraftCollectionPointerStart {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly event: PointerEvent;
}

export interface CraftSlotPointerStart {
  readonly slotIndex: number;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly event: PointerEvent;
}

export interface CraftUIOptions {
  readonly onOpen?: () => void;
  readonly onCollectionPointerDown: (payload: CraftCollectionPointerStart) => void;
  readonly onCraftSlotPointerDown: (payload: CraftSlotPointerStart) => void;
  readonly onCardHover?: (payload: PetalHoverPayload) => void;
  readonly onCardHoverMove?: (clientX: number, clientY: number) => void;
  readonly onCardHoverEnd?: () => void;
}

interface CraftSlotDomRef {
  readonly root: HTMLDivElement;
  readonly content: HTMLDivElement;
}

const PENTAGON_CENTER_X = 118;
const PENTAGON_CENTER_Y = 113;
const PENTAGON_RADIUS_PX = 74;

export class CraftUI {
  private readonly mount: HTMLElement;
  private readonly crafting: CraftingSystem;
  private readonly options: CraftUIOptions;
  private readonly unsubscribeCrafting: () => void;

  private readonly toggleButton: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly slotRefs: CraftSlotDomRef[] = [];
  private readonly craftButton: HTMLButtonElement;
  private readonly chanceLabel: HTMLDivElement;
  private readonly feedbackEl: HTMLDivElement;
  private readonly collectionArea: HTMLDivElement;

  private isOpen = false;
  private feedbackTimer: number | null = null;
  private slotAnimTimer: number | null = null;

  constructor(
    mount: HTMLElement,
    crafting: CraftingSystem,
    options: CraftUIOptions,
  ) {
    this.mount = mount;
    this.crafting = crafting;
    this.options = options;

    // 1. Orange/brown toggle button directly above the Inventory button
    this.toggleButton = document.createElement('button');
    this.toggleButton.type = 'button';
    this.toggleButton.className = 'craft-toggle-btn';
    this.toggleButton.setAttribute('aria-label', 'Toggle Craft');
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.title = `${UI_CRAFT_TITLE} ${UI_CRAFT_TOGGLE_KEY_LABEL}`;

    const craftIcon = createCraftIconSvg();
    const keyBadge = document.createElement('span');
    keyBadge.className = 'inventory-toggle-key';
    keyBadge.textContent = UI_CRAFT_TOGGLE_KEY_LABEL;
    this.toggleButton.append(craftIcon, keyBadge);
    this.toggleButton.addEventListener('click', this.handleToggleClick);

    // 2. Craft modal panel (warm orange/brown matching reference screenshots)
    this.panel = document.createElement('section');
    this.panel.className = 'craft-panel';
    this.panel.setAttribute('aria-label', UI_CRAFT_TITLE);
    this.panel.hidden = true;

    // Header
    const header = document.createElement('div');
    header.className = 'craft-header';

    const title = document.createElement('h2');
    title.className = 'craft-title outlined-text';
    title.textContent = UI_CRAFT_TITLE;

    this.closeButton = document.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.className = 'inventory-close-btn';
    this.closeButton.setAttribute('aria-label', `Close ${UI_CRAFT_TITLE}`);
    this.closeButton.textContent = '✕';
    this.closeButton.addEventListener('click', this.handleCloseClick);

    header.append(title, this.closeButton);

    // Upper crafting stage: 5-slot pentagon on the left, Craft button + success chance on the right
    const stage = document.createElement('div');
    stage.className = 'craft-stage';

    const pentagon = document.createElement('div');
    pentagon.className = 'craft-pentagon';

    const slotCount = this.crafting.getSlotCount();
    for (let i = 0; i < slotCount; i++) {
      const angle = -Math.PI / 2 + (i * Math.PI * 2) / slotCount;
      const cx = PENTAGON_CENTER_X + Math.cos(angle) * PENTAGON_RADIUS_PX;
      const cy = PENTAGON_CENTER_Y + Math.sin(angle) * PENTAGON_RADIUS_PX;

      const slotEl = document.createElement('div');
      slotEl.className = 'craft-slot is-empty';
      slotEl.dataset.craftSlotIndex = String(i);
      slotEl.style.left = `${Math.round(cx)}px`;
      slotEl.style.top = `${Math.round(cy)}px`;

      const content = document.createElement('div');
      content.className = 'craft-slot-content';
      slotEl.appendChild(content);

      slotEl.addEventListener('pointerenter', (event) => {
        const slot = this.crafting.getSlot(i);
        if (!slot) {
          this.options.onCardHoverEnd?.();
          return;
        }
        this.options.onCardHover?.({
          petalId: slot.petalId,
          rarity: slot.rarity,
          clientX: event.clientX,
          clientY: event.clientY,
        });
      });

      slotEl.addEventListener('pointermove', (event) => {
        const slot = this.crafting.getSlot(i);
        if (!slot) {
          this.options.onCardHoverEnd?.();
          return;
        }
        this.options.onCardHoverMove?.(event.clientX, event.clientY);
      });

      slotEl.addEventListener('pointerleave', () => {
        this.options.onCardHoverEnd?.();
      });

      slotEl.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        if (this.crafting.getSlot(i)) {
          this.options.onCardHoverEnd?.();
          this.crafting.clearSlot(i);
        }
      });

      slotEl.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) {
          return;
        }
        const slot = this.crafting.getSlot(i);
        if (!slot) {
          return;
        }
        event.preventDefault();
        this.options.onCardHoverEnd?.();
        this.options.onCraftSlotPointerDown({
          slotIndex: i,
          petalId: slot.petalId,
          rarity: slot.rarity,
          event,
        });
      });

      pentagon.appendChild(slotEl);
      this.slotRefs.push({ root: slotEl, content });
    }

    const actionCol = document.createElement('div');
    actionCol.className = 'craft-action-col';

    this.craftButton = document.createElement('button');
    this.craftButton.type = 'button';
    this.craftButton.className = 'craft-action-btn outlined-text';
    this.craftButton.textContent = UI_CRAFT_BUTTON_LABEL;
    this.craftButton.title = 'Click to craft (Hold Shift to batch craft)';
    this.craftButton.disabled = true;
    this.craftButton.addEventListener('click', this.handleCraftClick);

    this.chanceLabel = document.createElement('div');
    this.chanceLabel.className = 'craft-chance-label outlined-text is-hidden';
    this.chanceLabel.textContent = '0% success chance';

    actionCol.append(this.craftButton, this.chanceLabel);
    stage.append(pentagon, actionCol);

    // Instructions & feedback line
    const instructions = document.createElement('div');
    instructions.className = 'craft-instructions';

    const primaryInstruction = document.createElement('p');
    primaryInstruction.className = 'craft-instruction-line outlined-text';
    primaryInstruction.textContent = UI_CRAFT_INSTRUCTION_PRIMARY;

    const secondaryInstruction = document.createElement('p');
    secondaryInstruction.className = 'craft-instruction-line outlined-text';
    secondaryInstruction.textContent = UI_CRAFT_INSTRUCTION_SECONDARY;

    this.feedbackEl = document.createElement('div');
    this.feedbackEl.className = 'craft-feedback outlined-text is-empty';
    this.feedbackEl.textContent = '';

    instructions.append(
      primaryInstruction,
      secondaryInstruction,
      this.feedbackEl,
    );

    // Bottom scrollable petal collection (one horizontal row per rarity)
    this.collectionArea = document.createElement('div');
    this.collectionArea.className = 'craft-collection';

    this.panel.append(header, stage, instructions, this.collectionArea);
    this.mount.append(this.toggleButton, this.panel);

    this.unsubscribeCrafting = this.crafting.subscribe(() => {
      this.render();
    });

    window.addEventListener('keydown', this.handleKeyDown);
    this.render();
  }

  public isCraftOpen(): boolean {
    return this.isOpen;
  }

  public open(): void {
    if (this.isOpen) {
      return;
    }
    this.options.onOpen?.();
    this.isOpen = true;
    this.panel.hidden = false;
    this.toggleButton.setAttribute('aria-expanded', 'true');
    this.toggleButton.classList.add('is-active');
    this.render();
  }

  public close(): void {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.panel.hidden = true;
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.classList.remove('is-active');
    this.setDropHighlight(-1, true);
    this.options.onCardHoverEnd?.();
  }

  public toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  public containsPoint(clientX: number, clientY: number): boolean {
    if (!this.isOpen) {
      return false;
    }
    const rect = this.panel.getBoundingClientRect();
    return (
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    );
  }

  /** Finds the crafting slot index under the given client pointer coordinates, or -1. */
  public getCraftSlotIndexAtPoint(clientX: number, clientY: number): number {
    if (!this.isOpen) {
      return -1;
    }
    for (let i = 0; i < this.slotRefs.length; i++) {
      const rect = this.slotRefs[i].root.getBoundingClientRect();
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

  /** Highlights the hovered crafting slot during drag-and-drop as valid or invalid. */
  public setDropHighlight(slotIndex: number, isValid: boolean): void {
    for (let i = 0; i < this.slotRefs.length; i++) {
      const root = this.slotRefs[i].root;
      root.classList.toggle('is-drop-target', i === slotIndex && isValid);
      root.classList.toggle('is-drop-invalid', i === slotIndex && !isValid);
    }
  }

  /** Checks if dropping a collection petal into the given crafting slot is allowed. */
  public canDropFromCollection(
    slotIndex: number,
    petalId: PetalTypeId,
    rarity: Rarity,
  ): boolean {
    return this.crafting.canPlaceInSlot(slotIndex, petalId, rarity);
  }

  /** Handles dropping a collection petal onto a crafting slot. */
  public handleCollectionDrop(
    slotIndex: number,
    petalId: PetalTypeId,
    rarity: Rarity,
  ): void {
    this.crafting.addPetalToSlot(slotIndex, petalId, rarity, 1);
  }

  /** Handles clicking a collection petal without dragging (Shift-click auto-fills; normal click adds 1). */
  public handleCollectionClick(
    petalId: PetalTypeId,
    rarity: Rarity,
    shiftKey: boolean,
  ): void {
    if (shiftKey) {
      this.crafting.shiftAutoFill(petalId, rarity);
    } else {
      this.crafting.quickAddPetal(petalId, rarity);
    }
  }

  /** Handles clicking a crafting slot without dragging (Shift-click clears stack; normal click removes 1). */
  public handleCraftSlotClick(slotIndex: number, shiftKey: boolean): void {
    if (shiftKey) {
      this.crafting.clearSlot(slotIndex);
    } else {
      this.crafting.removePetalFromSlot(slotIndex, 1);
    }
  }

  /** Handles dragging a crafting slot onto another crafting slot or outside to remove. */
  public handleCraftSlotDrop(
    fromSlotIndex: number,
    targetSlotIndex: number,
    shiftKey: boolean,
  ): void {
    if (targetSlotIndex !== -1) {
      this.crafting.moveOrMergeSlot(fromSlotIndex, targetSlotIndex);
    } else if (shiftKey) {
      this.crafting.clearSlot(fromSlotIndex);
    } else {
      this.crafting.removePetalFromSlot(fromSlotIndex, 1);
    }
  }

  public destroy(): void {
    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
    if (this.slotAnimTimer !== null) {
      window.clearTimeout(this.slotAnimTimer);
      this.slotAnimTimer = null;
    }
    this.unsubscribeCrafting();
    window.removeEventListener('keydown', this.handleKeyDown);
    this.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.closeButton.removeEventListener('click', this.handleCloseClick);
    this.craftButton.removeEventListener('click', this.handleCraftClick);
    this.toggleButton.remove();
    this.panel.remove();
  }

  /** Re-renders crafting slots, success chance, and collection after config edits. */
  public refresh(): void {
    this.render();
  }

  private render(): void {
    this.options.onCardHoverEnd?.();
    this.renderSlots();
    this.renderCraftControls();
    this.renderCollection();
  }

  private renderSlots(): void {
    const slots = this.crafting.getSlots();

    for (let i = 0; i < this.slotRefs.length; i++) {
      const ref = this.slotRefs[i];
      const slot = slots[i] ?? null;
      ref.content.replaceChildren();

      if (!slot) {
        ref.root.classList.add('is-empty');
        ref.root.style.backgroundColor = '';
        ref.root.style.borderColor = '';
        continue;
      }

      const def = PETAL_DEFINITIONS[slot.petalId];
      const rarityMeta = RARITY_META[slot.rarity];

      ref.root.classList.remove('is-empty');
      ref.root.style.backgroundColor = rarityMeta.cardFill;
      ref.root.style.borderColor = rarityMeta.cardBorder;

      const iconWrap = document.createElement('div');
      iconWrap.className = 'petal-card-icon';
      iconWrap.appendChild(createPetalIconSvg(slot.petalId, 32, slot.rarity));

      const nameEl = document.createElement('span');
      nameEl.className = 'craft-card-name outlined-text';
      nameEl.textContent = def.name;

      ref.content.append(iconWrap, nameEl);

      if (slot.count > 1) {
        const qtyBadge = document.createElement('span');
        qtyBadge.className = 'petal-card-qty craft-card-qty outlined-text';
        qtyBadge.textContent = `x${slot.count}`;
        ref.content.appendChild(qtyBadge);
      }
    }
  }

  private renderCraftControls(): void {
    const canCraft = this.crafting.canCraft();
    const activeRarity = this.crafting.getActiveRarity();
    const nextRarity = this.crafting.getActiveNextRarity();
    const successChance = this.crafting.getActiveSuccessChance();

    this.craftButton.disabled = !canCraft;
    this.craftButton.classList.toggle('is-ready', canCraft);

    if (!activeRarity) {
      this.chanceLabel.classList.add('is-hidden');
      this.chanceLabel.textContent = '0% success chance';
    } else if (!nextRarity) {
      this.chanceLabel.classList.remove('is-hidden');
      this.chanceLabel.textContent = 'Max rarity';
    } else if (successChance !== null) {
      this.chanceLabel.classList.remove('is-hidden');
      this.chanceLabel.textContent = `${formatCraftSuccessChance(successChance)} success chance`;
    }
  }

  private renderCollection(): void {
    const rows = this.crafting.getCollectionRows();
    const activeRarity = this.crafting.getActiveRarity();

    this.collectionArea.replaceChildren();

    if (rows.length === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.className = 'craft-empty-collection outlined-text';
      emptyMsg.textContent = UI_CRAFT_EMPTY_COLLECTION_TEXT;
      this.collectionArea.appendChild(emptyMsg);
      return;
    }

    for (const row of rows) {
      const rarityMeta = RARITY_META[row.rarity];
      const isIncompatibleRarity =
        activeRarity !== null && activeRarity !== row.rarity;

      const rowEl = document.createElement('div');
      rowEl.className = isIncompatibleRarity
        ? 'craft-rarity-row is-incompatible'
        : 'craft-rarity-row';

      const header = document.createElement('div');
      header.className = 'craft-rarity-header';

      const label = document.createElement('span');
      label.className = 'craft-rarity-label outlined-text';
      label.textContent = rarityMeta.label;
      label.style.color = rarityMeta.textColor;

      const line = document.createElement('span');
      line.className = 'craft-rarity-line';

      header.append(label, line);

      const cardsRow = document.createElement('div');
      cardsRow.className = 'craft-row-cards';

      for (const entry of row.entries) {
        const def = PETAL_DEFINITIONS[entry.petalId];

        const card = document.createElement('div');
        card.className =
          entry.availableCount > 0
            ? 'petal-card craft-collection-card'
            : 'petal-card craft-collection-card is-depleted';
        card.style.backgroundColor = rarityMeta.cardFill;
        card.style.borderColor = rarityMeta.cardBorder;
        card.dataset.petalId = entry.petalId;
        card.dataset.rarity = entry.rarity;

        const iconWrap = document.createElement('div');
        iconWrap.className = 'petal-card-icon';
        iconWrap.appendChild(createPetalIconSvg(entry.petalId, 32, entry.rarity));

        const nameEl = document.createElement('span');
        nameEl.className = 'craft-card-name outlined-text';
        nameEl.textContent = def.name;

        const qtyBadge = document.createElement('span');
        qtyBadge.className = 'petal-card-qty craft-card-qty outlined-text';
        qtyBadge.textContent = `x${entry.availableCount}`;

        card.append(iconWrap, nameEl, qtyBadge);

        card.addEventListener('pointerenter', (event) => {
          this.options.onCardHover?.({
            petalId: entry.petalId,
            rarity: entry.rarity,
            clientX: event.clientX,
            clientY: event.clientY,
          });
        });

        card.addEventListener('pointermove', (event) => {
          this.options.onCardHoverMove?.(event.clientX, event.clientY);
        });

        card.addEventListener('pointerleave', () => {
          this.options.onCardHoverEnd?.();
        });

        card.addEventListener('pointerdown', (event) => {
          if (event.button !== 0) {
            return;
          }
          // Allow Shift-clicking even when depleted if switching rarities or no-op,
          // otherwise require at least 1 available petal to drag/add.
          if (!event.shiftKey && entry.availableCount <= 0) {
            return;
          }
          event.preventDefault();
          this.options.onCardHoverEnd?.();
          this.options.onCollectionPointerDown({
            petalId: entry.petalId,
            rarity: entry.rarity,
            event,
          });
        });

        cardsRow.appendChild(card);
      }

      rowEl.append(header, cardsRow);
      this.collectionArea.appendChild(rowEl);
    }
  }

  private showSingleCraftFeedback(result: CraftAttemptResult): void {
    if (result.succeeded && result.outputPetalId && result.outputRarity) {
      const petalName = PETAL_DEFINITIONS[result.outputPetalId].name;
      const rarityLabel = RARITY_META[result.outputRarity].label;
      this.showFeedback(`Crafted ${rarityLabel} ${petalName}!`, 'success');
      this.triggerStageFlash('is-craft-success');
    } else if (result.destroyedPetalId) {
      const petalName = PETAL_DEFINITIONS[result.destroyedPetalId].name;
      this.showFeedback(`Craft failed — 1 ${petalName} destroyed.`, 'failure');
      this.triggerStageFlash('is-craft-failure');
    }
  }

  private showBatchCraftFeedback(result: CraftBatchResult): void {
    const outLabel = RARITY_META[result.outputRarity].label;
    if (result.successes > 0) {
      const summary = result.produced
        .map((spec) => `${spec.count}x ${PETAL_DEFINITIONS[spec.petalId].name}`)
        .join(', ');
      this.showFeedback(
        `Batch (${result.attempts}): Crafted ${outLabel} ${summary}!`,
        'success',
      );
      this.triggerStageFlash('is-craft-success');
    } else {
      this.showFeedback(
        `Batch (${result.attempts}): 0 succeeded, ${result.destroyedCount} destroyed.`,
        'failure',
      );
      this.triggerStageFlash('is-craft-failure');
    }
  }

  private showFeedback(message: string, tone: 'success' | 'failure'): void {
    this.feedbackEl.textContent = message;
    this.feedbackEl.classList.remove('is-empty', 'is-success', 'is-failure');
    this.feedbackEl.classList.add(tone === 'success' ? 'is-success' : 'is-failure');

    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
    }
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackEl.classList.add('is-empty');
      this.feedbackEl.classList.remove('is-success', 'is-failure');
      this.feedbackEl.textContent = '';
      this.feedbackTimer = null;
    }, 3200);
  }

  private triggerStageFlash(className: string): void {
    this.panel.classList.remove('is-craft-success', 'is-craft-failure');
    // Force reflow so rapid consecutive clicks replay the animation
    void this.panel.offsetWidth;
    this.panel.classList.add(className);

    if (this.slotAnimTimer !== null) {
      window.clearTimeout(this.slotAnimTimer);
    }
    this.slotAnimTimer = window.setTimeout(() => {
      this.panel.classList.remove('is-craft-success', 'is-craft-failure');
      this.slotAnimTimer = null;
    }, 280);
  }

  private readonly handleToggleClick = (): void => {
    this.toggle();
  };

  private readonly handleCloseClick = (): void => {
    this.close();
  };

  private readonly handleCraftClick = (event: MouseEvent): void => {
    if (!this.crafting.canCraft()) {
      return;
    }

    if (event.shiftKey) {
      const batchResult = this.crafting.craftBatch();
      if (batchResult) {
        this.showBatchCraftFeedback(batchResult);
      }
    } else {
      const singleResult = this.crafting.craftOnce();
      if (singleResult) {
        this.showSingleCraftFeedback(singleResult);
      }
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.isContentEditable)
    ) {
      return;
    }

    if (event.key.toLowerCase() === UI_CRAFT_TOGGLE_KEY.toLowerCase()) {
      event.preventDefault();
      this.toggle();
    } else if (event.key === 'Escape' && this.isOpen) {
      this.close();
    }
  };
}
