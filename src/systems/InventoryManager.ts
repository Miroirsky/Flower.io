import { UI_INVENTORY_DEFAULT_STACKED } from '../../values/ui';
import {
  isValidPetalId,
  PETAL_DEFINITIONS,
  type PetalTypeId,
} from '../data/petals';
import {
  DEFAULT_PETAL_RARITY,
  INVENTORY_RARITY_ORDER,
  isValidRarity,
  type Rarity,
} from '../data/rarities';
import { GAME_CONFIG } from '../game/config';
import type { SaveSystem } from './SaveSystem';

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

export interface PetalStackSpec {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly count: number;
}

export type InventoryChangeListener = () => void;

export class InventoryManager {
  private readonly items: InventoryItem[] = [];
  private readonly equippedSlots: (InventoryItem | null)[];
  private readonly listeners = new Set<InventoryChangeListener>();
  private readonly saveSystem: SaveSystem | null;
  private stackedPreference: boolean = UI_INVENTORY_DEFAULT_STACKED;
  private nextInstanceSeq = 1;

  constructor(
    saveSystem: SaveSystem | null = null,
    slotCount: number = GAME_CONFIG.petals.slotCount,
  ) {
    this.saveSystem = saveSystem;
    this.equippedSlots = new Array<InventoryItem | null>(slotCount).fill(null);

    const loaded = this.saveSystem?.load(slotCount) ?? null;
    if (loaded) {
      this.hydrateFromSave(loaded.items, loaded.equippedSlots, loaded.stacked);
    } else {
      this.seedStartingItems();
    }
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

  public isStackedPreferred(): boolean {
    return this.stackedPreference;
  }

  public setStackedPreferred(stacked: boolean): void {
    if (this.stackedPreference === stacked) {
      return;
    }
    this.stackedPreference = stacked;
    this.persist();
  }

  public saveNow(): boolean {
    return this.persist();
  }

  public resetToDefaults(): void {
    this.items.length = 0;
    this.equippedSlots.fill(null);
    this.stackedPreference = UI_INVENTORY_DEFAULT_STACKED;
    this.nextInstanceSeq = 1;
    this.seedStartingItems();
    for (const listener of this.listeners) {
      listener();
    }
  }

  public addPetal(petalId: PetalTypeId, count = 1, rarity?: Rarity): void {
    if (count <= 0 || !isValidPetalId(petalId)) {
      return;
    }
    const resolvedRarity =
      rarity && isValidRarity(rarity) ? rarity : DEFAULT_PETAL_RARITY;
    for (let i = 0; i < count; i++) {
      this.items.push(this.createItem(petalId, resolvedRarity));
    }
    this.persistAndNotify();
  }

  /**
   * Gives 1 petal and equips it into the first empty slot if available (otherwise adds to inventory).
   */
  public giveAndEquipPetal(petalId: PetalTypeId, rarity?: Rarity): boolean {
    if (!isValidPetalId(petalId)) {
      return false;
    }
    const resolvedRarity =
      rarity && isValidRarity(rarity) ? rarity : DEFAULT_PETAL_RARITY;
    const item = this.createItem(petalId, resolvedRarity);
    const emptyIdx = this.equippedSlots.indexOf(null);
    if (emptyIdx !== -1) {
      this.equippedSlots[emptyIdx] = item;
    } else {
      this.items.push(item);
    }
    this.persistAndNotify();
    return emptyIdx !== -1;
  }

  /**
   * Ensures all inventory and equipped items still reference valid petals/rarities
   * after live configuration edits (e.g. removing a custom petal or rarity in Creative Mode).
   */
  public sanitizeAgainstLiveDefinitions(): void {
    let changed = false;

    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (!isValidPetalId(item.petalId)) {
        this.items.splice(i, 1);
        changed = true;
      } else if (!isValidRarity(item.rarity)) {
        this.items[i] = { ...item, rarity: DEFAULT_PETAL_RARITY };
        changed = true;
      }
    }

    for (let i = 0; i < this.equippedSlots.length; i++) {
      const item = this.equippedSlots[i];
      if (!item) continue;
      if (!isValidPetalId(item.petalId)) {
        this.equippedSlots[i] = null;
        changed = true;
      } else if (!isValidRarity(item.rarity)) {
        this.equippedSlots[i] = { ...item, rarity: DEFAULT_PETAL_RARITY };
        changed = true;
      }
    }

    if (changed) {
      this.persistAndNotify();
    }
  }

  /** Returns the number of unequipped petals in the inventory matching petalId and rarity. */
  public getPetalCount(petalId: PetalTypeId, rarity: Rarity): number {
    let total = 0;
    for (const item of this.items) {
      if (item.petalId === petalId && item.rarity === rarity) {
        total++;
      }
    }
    return total;
  }

  /**
   * Atomically removes and adds petals in one transaction, persisting and notifying listeners once.
   * Returns false without modifying inventory if any requested removal exceeds owned quantity.
   */
  public applyPetalDelta(
    removals: readonly PetalStackSpec[],
    additions: readonly PetalStackSpec[],
  ): boolean {
    const requiredRemovals = new Map<string, { petalId: PetalTypeId; rarity: Rarity; count: number }>();

    for (const spec of removals) {
      if (spec.count <= 0) {
        continue;
      }
      if (!isValidPetalId(spec.petalId)) {
        return false;
      }
      const key = `${spec.rarity}:${spec.petalId}`;
      const existing = requiredRemovals.get(key);
      if (existing) {
        existing.count += spec.count;
      } else {
        requiredRemovals.set(key, {
          petalId: spec.petalId,
          rarity: spec.rarity,
          count: spec.count,
        });
      }
    }

    // Validate all removals before mutating state
    for (const req of requiredRemovals.values()) {
      if (this.getPetalCount(req.petalId, req.rarity) < req.count) {
        return false;
      }
    }

    // Apply removals (iterate backwards to remove cleanly)
    if (requiredRemovals.size > 0) {
      for (let i = this.items.length - 1; i >= 0 && requiredRemovals.size > 0; i--) {
        const item = this.items[i];
        const key = `${item.rarity}:${item.petalId}`;
        const req = requiredRemovals.get(key);
        if (!req) {
          continue;
        }
        this.items.splice(i, 1);
        req.count -= 1;
        if (req.count <= 0) {
          requiredRemovals.delete(key);
        }
      }
    }

    // Apply additions
    for (const spec of additions) {
      if (spec.count <= 0 || !isValidPetalId(spec.petalId)) {
        continue;
      }
      for (let i = 0; i < spec.count; i++) {
        this.items.push(this.createItem(spec.petalId, spec.rarity));
      }
    }

    this.persistAndNotify();
    return true;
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

    this.persistAndNotify();
    return true;
  }

  /**
   * Equips an inventory item into the first available empty petal bar slot.
   * Returns false if all equipped slots are already occupied or the item is not found.
   */
  public equipToFirstEmptySlot(instanceId: string): boolean {
    const emptySlotIndex = this.equippedSlots.indexOf(null);
    if (emptySlotIndex === -1) {
      return false;
    }
    return this.equipFromInventory(instanceId, emptySlotIndex);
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
    this.persistAndNotify();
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
    this.persistAndNotify();
    return true;
  }

  /**
   * Returns inventory items grouped into rarity sections (ordered by RARITY_DISPLAY_ORDER),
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

  private hydrateFromSave(
    savedItems: readonly { petalId: PetalTypeId; rarity: Rarity }[],
    savedEquipped: readonly ({ petalId: PetalTypeId; rarity: Rarity } | null)[],
    savedStacked?: boolean,
  ): void {
    for (let i = 0; i < this.equippedSlots.length; i++) {
      const entry = savedEquipped[i] ?? null;
      if (entry) {
        this.equippedSlots[i] = this.createItem(entry.petalId, entry.rarity);
      }
    }

    for (const entry of savedItems) {
      this.items.push(this.createItem(entry.petalId, entry.rarity));
    }

    if (typeof savedStacked === 'boolean') {
      this.stackedPreference = savedStacked;
    }
  }

  private seedStartingItems(): void {
    const { startingEquipped, startingInventory } = GAME_CONFIG.petals;

    for (let i = 0; i < this.equippedSlots.length; i++) {
      const petalId = startingEquipped[i] ?? null;
      if (petalId && isValidPetalId(petalId)) {
        this.equippedSlots[i] = this.createItem(petalId, DEFAULT_PETAL_RARITY);
      }
    }

    for (const entry of startingInventory) {
      if (!isValidPetalId(entry.petalId)) {
        continue;
      }
      for (let i = 0; i < entry.count; i++) {
        this.items.push(this.createItem(entry.petalId, DEFAULT_PETAL_RARITY));
      }
    }
  }

  private persist(): boolean {
    return (
      this.saveSystem?.save({
        items: this.items.map((item) => ({
          petalId: item.petalId,
          rarity: item.rarity,
        })),
        equippedSlots: this.equippedSlots.map((slot) =>
          slot ? { petalId: slot.petalId, rarity: slot.rarity } : null,
        ),
        stacked: this.stackedPreference,
      }) ?? false
    );
  }

  private persistAndNotify(): void {
    this.persist();
    for (const listener of this.listeners) {
      listener();
    }
  }
}
