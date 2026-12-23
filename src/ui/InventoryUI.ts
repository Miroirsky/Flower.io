import {
  UI_INVENTORY_EMPTY_SEARCH_TEXT,
  UI_INVENTORY_INSTRUCTION,
  UI_INVENTORY_STACK_LABEL,
  UI_INVENTORY_TITLE,
  UI_INVENTORY_TOGGLE_KEY,
  UI_INVENTORY_TOGGLE_KEY_LABEL,
} from '../../values/ui';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import type { InventoryManager } from '../systems/InventoryManager';
import { createBagIconSvg, createPetalIconSvg } from './petalIcon';

export interface InventoryCardDragStart {
  readonly instanceId: string;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly event: PointerEvent;
}

export interface PetalHoverPayload {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly clientX: number;
  readonly clientY: number;
}

export interface InventoryUIOptions {
  readonly onCardPointerDown: (payload: InventoryCardDragStart) => void;
  readonly onOpen?: () => void;
  readonly onCardHover?: (payload: PetalHoverPayload) => void;
  readonly onCardHoverMove?: (clientX: number, clientY: number) => void;
  readonly onCardHoverEnd?: () => void;
}

export class InventoryUI {
  private readonly mount: HTMLElement;
  private readonly inventory: InventoryManager;
  private readonly options: InventoryUIOptions;
  private readonly unsubscribeInventory: () => void;

  private readonly toggleButton: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly stackGroup: HTMLDivElement;
  private readonly stackCheckboxBtn: HTMLButtonElement;
  private readonly searchInput: HTMLInputElement;
  private readonly scrollArea: HTMLDivElement;

  private isOpen = false;
  private stacked: boolean;
  private searchQuery = '';

  constructor(
    mount: HTMLElement,
    inventory: InventoryManager,
    options: InventoryUIOptions,
  ) {
    this.mount = mount;
    this.inventory = inventory;
    this.options = options;
    this.stacked = inventory.isStackedPreferred();

    // 1. Blue toggle button with darker blue outline on the left side
    this.toggleButton = document.createElement('button');
    this.toggleButton.type = 'button';
    this.toggleButton.className = 'inventory-toggle-btn';
    this.toggleButton.setAttribute('aria-label', 'Toggle Inventory');
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.title = `${UI_INVENTORY_TITLE} ${UI_INVENTORY_TOGGLE_KEY_LABEL}`;

    const bagIcon = createBagIconSvg();
    const keyBadge = document.createElement('span');
    keyBadge.className = 'inventory-toggle-key';
    keyBadge.textContent = UI_INVENTORY_TOGGLE_KEY_LABEL;
    this.toggleButton.append(bagIcon, keyBadge);
    this.toggleButton.addEventListener('click', this.handleToggleClick);

    // 2. Inventory panel modal
    this.panel = document.createElement('section');
    this.panel.className = 'inventory-panel';
    this.panel.setAttribute('aria-label', UI_INVENTORY_TITLE);
    this.panel.hidden = true;

    const header = document.createElement('div');
    header.className = 'inventory-header';

    const title = document.createElement('h2');
    title.className = 'inventory-title outlined-text';
    title.textContent = UI_INVENTORY_TITLE;

    this.closeButton = document.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.className = 'inventory-close-btn';
    this.closeButton.setAttribute('aria-label', `Close ${UI_INVENTORY_TITLE}`);
    this.closeButton.textContent = '✕';
    this.closeButton.addEventListener('click', this.handleCloseClick);

    header.append(title, this.closeButton);

    const instruction = document.createElement('p');
    instruction.className = 'inventory-instruction outlined-text';
    instruction.textContent = UI_INVENTORY_INSTRUCTION;

    // Controls row: Stack checkbox + Search input
    const controls = document.createElement('div');
    controls.className = 'inventory-controls';

    this.stackGroup = document.createElement('div');
    this.stackGroup.className = 'inventory-stack-group';

    this.stackCheckboxBtn = document.createElement('button');
    this.stackCheckboxBtn.type = 'button';
    this.stackCheckboxBtn.className = this.stacked
      ? 'inventory-checkbox is-checked'
      : 'inventory-checkbox';
    this.stackCheckboxBtn.setAttribute('role', 'checkbox');
    this.stackCheckboxBtn.setAttribute('aria-checked', String(this.stacked));
    this.stackCheckboxBtn.setAttribute('aria-label', 'Stack identical petals');

    const stackLabel = document.createElement('span');
    stackLabel.className = 'inventory-stack-label outlined-text';
    stackLabel.textContent = UI_INVENTORY_STACK_LABEL;

    this.stackGroup.addEventListener('click', this.handleStackToggle);
    this.stackGroup.append(this.stackCheckboxBtn, stackLabel);

    this.searchInput = document.createElement('input');
    this.searchInput.type = 'text';
    this.searchInput.className = 'inventory-search-input';
    this.searchInput.setAttribute('aria-label', 'Search petals');
    this.searchInput.autocomplete = 'off';
    this.searchInput.spellcheck = false;
    this.searchInput.addEventListener('input', this.handleSearchInput);

    controls.append(this.stackGroup, this.searchInput);

    // Scrollable body containing rarity sections
    this.scrollArea = document.createElement('div');
    this.scrollArea.className = 'inventory-scroll-area';

    this.panel.append(header, instruction, controls, this.scrollArea);
    this.mount.append(this.toggleButton, this.panel);

    this.unsubscribeInventory = this.inventory.subscribe(() => {
      this.stacked = this.inventory.isStackedPreferred();
      this.stackCheckboxBtn.classList.toggle('is-checked', this.stacked);
      this.stackCheckboxBtn.setAttribute('aria-checked', String(this.stacked));
      this.renderSections();
    });

    window.addEventListener('keydown', this.handleKeyDown);
    this.renderSections();
  }

  public isInventoryOpen(): boolean {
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
    this.renderSections();
  }

  public close(): void {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.panel.hidden = true;
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.classList.remove('is-active');
    this.searchInput.blur();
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

  public destroy(): void {
    this.unsubscribeInventory();
    window.removeEventListener('keydown', this.handleKeyDown);
    this.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.closeButton.removeEventListener('click', this.handleCloseClick);
    this.stackGroup.removeEventListener('click', this.handleStackToggle);
    this.searchInput.removeEventListener('input', this.handleSearchInput);
    this.toggleButton.remove();
    this.panel.remove();
  }

  /** Re-renders inventory cards with updated petal/rarity definitions. */
  public refresh(): void {
    this.renderSections();
  }

  private renderSections(): void {
    this.options.onCardHoverEnd?.();
    const sections = this.inventory.getRaritySections(
      this.searchQuery,
      this.stacked,
    );
    const hasSearchQuery = this.searchQuery.trim().length > 0;

    this.scrollArea.replaceChildren();

    let totalRenderedCards = 0;

    for (const section of sections) {
      if (section.entries.length === 0) {
        continue;
      }

      const rarityMeta = RARITY_META[section.rarity];

      const sectionEl = document.createElement('div');
      sectionEl.className = 'inventory-rarity-section';

      const dividerRow = document.createElement('div');
      dividerRow.className = 'inventory-rarity-header';

      const leftLine = document.createElement('span');
      leftLine.className = 'inventory-rarity-line';

      const label = document.createElement('span');
      label.className = 'inventory-rarity-label outlined-text';
      label.textContent = rarityMeta.label;
      label.style.color = rarityMeta.textColor;

      const rightLine = document.createElement('span');
      rightLine.className = 'inventory-rarity-line';

      dividerRow.append(leftLine, label, rightLine);
      sectionEl.appendChild(dividerRow);

      if (section.entries.length > 0) {
        const grid = document.createElement('div');
        grid.className = 'inventory-card-grid';

        for (const entry of section.entries) {
          totalRenderedCards++;
          const def = PETAL_DEFINITIONS[entry.petalId];

          const card = document.createElement('div');
          card.className = 'petal-card inventory-petal-card';
          card.style.backgroundColor = rarityMeta.cardFill;
          card.style.borderColor = rarityMeta.cardBorder;
          card.dataset.instanceId = entry.instanceId;
          card.dataset.petalId = entry.petalId;

          const iconWrap = document.createElement('div');
          iconWrap.className = 'petal-card-icon';
          iconWrap.appendChild(createPetalIconSvg(entry.petalId, 38, entry.rarity));

          const nameEl = document.createElement('span');
          nameEl.className = 'petal-card-name outlined-text';
          nameEl.textContent = def.name;

          card.append(iconWrap, nameEl);

          if (this.stacked && entry.count > 1) {
            const qtyBadge = document.createElement('span');
            qtyBadge.className = 'petal-card-qty outlined-text';
            qtyBadge.textContent = `x${entry.count}`;
            card.appendChild(qtyBadge);
          }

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
            event.preventDefault();
            this.options.onCardHoverEnd?.();
            this.options.onCardPointerDown({
              instanceId: entry.instanceId,
              petalId: entry.petalId,
              rarity: entry.rarity,
              event,
            });
          });

          grid.appendChild(card);
        }

        sectionEl.appendChild(grid);
      }

      this.scrollArea.appendChild(sectionEl);
    }

    if (hasSearchQuery && totalRenderedCards === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.className = 'inventory-empty-search outlined-text';
      emptyMsg.textContent = UI_INVENTORY_EMPTY_SEARCH_TEXT;
      this.scrollArea.appendChild(emptyMsg);
    }
  }

  private readonly handleToggleClick = (): void => {
    this.toggle();
  };

  private readonly handleCloseClick = (): void => {
    this.close();
  };

  private readonly handleStackToggle = (): void => {
    this.stacked = !this.stacked;
    this.stackCheckboxBtn.classList.toggle('is-checked', this.stacked);
    this.stackCheckboxBtn.setAttribute('aria-checked', String(this.stacked));
    this.inventory.setStackedPreferred(this.stacked);
    this.renderSections();
  };

  private readonly handleSearchInput = (): void => {
    this.searchQuery = this.searchInput.value;
    this.renderSections();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const active = document.activeElement as HTMLElement | null;
    if (active === this.searchInput) {
      if (event.key === 'Escape') {
        this.close();
      }
      return;
    }
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable)
    ) {
      return;
    }

    if (event.key.toLowerCase() === UI_INVENTORY_TOGGLE_KEY.toLowerCase()) {
      event.preventDefault();
      this.toggle();
    } else if (event.key === 'Escape' && this.isOpen) {
      this.close();
    }
  };
}
