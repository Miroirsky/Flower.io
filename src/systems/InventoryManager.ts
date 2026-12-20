import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { INVENTORY_RARITY_ORDER, type Rarity } from '../data/rarities';
import { GAME_CONFIG } from '../game/config';

export interface InventoryItem {
  readonly instanceId: string;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
}

export interface InventoryCardEntry {
  readonly key: string;
  readonly instanceId: string;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly count: number;
}

export interface InventoryRaritySection {
  readonly rarity: Rarity;
  readonly entries: readonly InventoryCardEntry[];
}

export type InventoryChangeListener = () => void;

export class InventoryManager {
  private readonly items: InventoryItem[] = [];
  private readonly equippedSlots: (InventoryItem | null)[];
  private readonly listeners = new Set<InventoryChangeListener>();
  private nextInstanceSeq = 1;

  constructor(slotCount: number = GAME_CONFIG.petals.slotCount) {
    this.equippedSlots = new Array<InventoryItem | null>(slotCount).fill(null);
    this.seedStartingItems();
  }

  public subscribe(listener: InventoryChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSlotCount(): number {
    return this.equippedSlots.length;
  }

  public getEquippedSlots(): readonly (InventoryItem | null)[] {
    return this.equippedSlots;
  }

  public getEquippedSlot(slotIndex: number): InventoryItem | null {
    if (slotIndex < 0 || slotIndex >= this.equippedSlots.length) {
      return null;
    }
    return this.equippedSlots[slotIndex];
  }

  public getInventoryItems(): readonly InventoryItem[] {
    return this.items;
  }

  public addPetal(petalId: PetalTypeId, count = 1, rarity?: Rarity): void {
    if (count <= 0) {
      return;
    }
    const def = PETAL_DEFINITIONS[petalId];
    const resolvedRarity = rarity ?? def.rarity;
    for (let i = 0; i < count; i++) {
      this.items.push(this.createItem(petalId, resolvedRarity));
    }
    this.notify();
  }

  /**
   * Equips an inventory item into the target petal bar slot.
   * If the target slot already holds a petal, swaps it back into the inventory.
   */
  public equipFromInventory(instanceId: string, targetSlotIndex: number): boolean {
    if (targetSlotIndex < 0 || targetSlotIndex >= this.equippedSlots.length) {
      return false;
    }
    const itemIndex = this.items.findIndex((it) => it.instanceId === instanceId);
    if (itemIndex === -1) {
      return false;
    }

    const [itemToEquip] = this.items.splice(itemIndex, 1);
    const previouslyEquipped = this.equippedSlots[targetSlotIndex];
    this.equippedSlots[targetSlotIndex] = itemToEquip;

    if (previouslyEquipped) {
      this.items.push(previouslyEquipped);
    }

    this.notify();
    return true;
  }

  /** Moves or swaps petals between two petal bar slots. */
  public moveOrSwapEquipped(fromSlot: number, toSlot: number): boolean {
    if (
      fromSlot < 0 ||
      fromSlot >= this.equippedSlots.length ||
      toSlot < 0 ||
      toSlot >= this.equippedSlots.length ||
      fromSlot === toSlot
    ) {
      return false;
    }

    const source = this.equippedSlots[fromSlot];
    if (!source) {
      return false;
    }

    const target = this.equippedSlots[toSlot];
    this.equippedSlots[toSlot] = source;
    this.equippedSlots[fromSlot] = target;
    this.notify();
    return true;
  }

  /** Unequips the petal in the given slot and returns it to the inventory. */
  public unequipSlot(slotIndex: number): boolean {
    if (slotIndex < 0 || slotIndex >= this.equippedSlots.length) {
      return false;
    }
    const equipped = this.equippedSlots[slotIndex];
    if (!equipped) {
      return false;
    }

    this.equippedSlots[slotIndex] = null;
    this.items.push(equipped);
    this.notify();
    return true;
  }

  /**
   * Returns inventory items grouped into rarity sections (Rare, Unusual, Common),
   * filtered by searchQuery and optionally stacked by (petalId, rarity).
   */
  public getRaritySections(
    searchQuery: string,
    stacked: boolean,
  ): InventoryRaritySection[] {
    const query = searchQuery.trim().toLowerCase();

    const filtered = this.items.filter((item) => {
      if (!query) {
        return true;
      }
      const def = PETAL_DEFINITIONS[item.petalId];
      return def.name.toLowerCase().includes(query);
    });

    return INVENTORY_RARITY_ORDER.map((rarity) => {
      const rarityItems = filtered.filter((item) => item.rarity === rarity);

      if (stacked) {
        const grouped = new Map<string, InventoryCardEntry>();
        for (const item of rarityItems) {
          const key = `${item.rarity}:${item.petalId}`;
          const existing = grouped.get(key);
          if (existing) {
            grouped.set(key, {
              ...existing,
              count: existing.count + 1,
            });
          } else {
            grouped.set(key, {
              key,
              instanceId: item.instanceId,
              petalId: item.petalId,
              rarity: item.rarity,
              count: 1,
            });
          }
        }

        const entries = Array.from(grouped.values()).sort((a, b) =>
          PETAL_DEFINITIONS[a.petalId].name.localeCompare(
            PETAL_DEFINITIONS[b.petalId].name,
          ),
        );
        return { rarity, entries };
      }

      const entries: InventoryCardEntry[] = rarityItems
        .map((item) => ({
          key: item.instanceId,
          instanceId: item.instanceId,
          petalId: item.petalId,
          rarity: item.rarity,
          count: 1,
        }))
        .sort((a, b) =>
          PETAL_DEFINITIONS[a.petalId].name.localeCompare(
            PETAL_DEFINITIONS[b.petalId].name,
          ),
        );

      return { rarity, entries };
    });
  }

  private createItem(petalId: PetalTypeId, rarity: Rarity): InventoryItem {
    const instanceId = `petal_${this.nextInstanceSeq++}`;
    return { instanceId, petalId, rarity };
  }

  private seedStartingItems(): void {
    const { startingEquipped, startingInventory } = GAME_CONFIG.petals;

    for (let i = 0; i < this.equippedSlots.length; i++) {
      const petalId = startingEquipped[i] ?? null;
      if (petalId) {
        const def = PETAL_DEFINITIONS[petalId];
        this.equippedSlots[i] = this.createItem(petalId, def.rarity);
      }
    }

    for (const entry of startingInventory) {
      const def = PETAL_DEFINITIONS[entry.petalId];
      for (let i = 0; i < entry.count; i++) {
        this.items.push(this.createItem(entry.petalId, def.rarity));
      }
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
