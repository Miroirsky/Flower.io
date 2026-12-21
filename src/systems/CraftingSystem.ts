import { UI_CRAFT_SLOT_COUNT } from '../../values/ui';
import { isValidPetalId, type PetalTypeId } from '../data/petals';
import {
  getCraftSuccessChance,
  getNextRarity,
  type Rarity,
} from '../data/rarities';
import type { InventoryManager, PetalStackSpec } from './InventoryManager';

export interface CraftingSlotState {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly count: number;
}

export interface CraftCollectionEntry {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly ownedCount: number;
  readonly stagedCount: number;
  readonly availableCount: number;
}

export interface CraftCollectionRow {
  readonly rarity: Rarity;
  readonly entries: readonly CraftCollectionEntry[];
}

export interface CraftAttemptResult {
  readonly succeeded: boolean;
  readonly inputRarity: Rarity;
  readonly outputPetalId: PetalTypeId | null;
  readonly outputRarity: Rarity | null;
  readonly destroyedPetalId: PetalTypeId | null;
  readonly destroyedSlotIndex: number | null;
}

export interface CraftBatchResult {
  readonly attempts: number;
  readonly successes: number;
  readonly failures: number;
  readonly inputRarity: Rarity;
  readonly outputRarity: Rarity;
  readonly produced: readonly PetalStackSpec[];
  readonly destroyedCount: number;
  readonly lastAttempt: CraftAttemptResult | null;
}

export type CraftingChangeListener = () => void;

export interface CraftingSystemOptions {
  readonly slotCount?: number;
  readonly rng?: () => number;
}

interface MutableSlot {
  petalId: PetalTypeId;
  rarity: Rarity;
  count: number;
}

function addToSpecMap(
  map: Map<string, { petalId: PetalTypeId; rarity: Rarity; count: number }>,
  petalId: PetalTypeId,
  rarity: Rarity,
  count: number,
): void {
  if (count <= 0) {
    return;
  }
  const key = `${rarity}:${petalId}`;
  const existing = map.get(key);
  if (existing) {
    existing.count += count;
  } else {
    map.set(key, { petalId, rarity, count });
  }
}

/**
 * Pure domain system managing crafting slots, validation, Shift-click auto-fill,
 * single crafting, and Shift-craft batch crafting. Kept independent from UI and
 * inventory storage internals.
 */
export class CraftingSystem {
  private readonly inventory: InventoryManager;
  private readonly slotCount: number;
  private readonly rng: () => number;
  private readonly slots: (MutableSlot | null)[];
  private readonly listeners = new Set<CraftingChangeListener>();
  private readonly unsubscribeInventory: () => void;
  private isCommittingCraft = false;

  constructor(inventory: InventoryManager, options: CraftingSystemOptions = {}) {
    this.inventory = inventory;
    this.slotCount = Math.max(1, Math.floor(options.slotCount ?? UI_CRAFT_SLOT_COUNT));
    this.rng = options.rng ?? Math.random;
    this.slots = new Array<MutableSlot | null>(this.slotCount).fill(null);

    this.unsubscribeInventory = this.inventory.subscribe(() => {
      if (this.isCommittingCraft) {
        return;
      }
      this.reconcileWithInventory();
      this.notify();
    });
  }

  public subscribe(listener: CraftingChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public destroy(): void {
    this.unsubscribeInventory();
    this.listeners.clear();
  }

  public getSlotCount(): number {
    return this.slotCount;
  }

  public getSlots(): readonly (CraftingSlotState | null)[] {
    return this.slots.map((slot) => (slot ? { ...slot } : null));
  }

  public getSlot(slotIndex: number): CraftingSlotState | null {
    if (slotIndex < 0 || slotIndex >= this.slotCount) {
      return null;
    }
    const slot = this.slots[slotIndex];
    return slot ? { ...slot } : null;
  }

  /** Returns the shared rarity of petals currently in the crafting slots, or null if all empty. */
  public getActiveRarity(): Rarity | null {
    for (const slot of this.slots) {
      if (slot && slot.count > 0) {
        return slot.rarity;
      }
    }
    return null;
  }

  /** Returns the next rarity tier for the currently staged petals, or null if empty or max rarity. */
  public getActiveNextRarity(): Rarity | null {
    const activeRarity = this.getActiveRarity();
    return activeRarity ? getNextRarity(activeRarity) : null;
  }

  /** Returns the configured success probability (0..1) for the active rarity, or null if no petals staged. */
  public getActiveSuccessChance(): number | null {
    const activeRarity = this.getActiveRarity();
    return activeRarity ? getCraftSuccessChance(activeRarity) : null;
  }

  /** Total quantity of a specific (petalId, rarity) currently staged across all crafting slots. */
  public getStagedCount(petalId: PetalTypeId, rarity: Rarity): number {
    let total = 0;
    for (const slot of this.slots) {
      if (slot && slot.petalId === petalId && slot.rarity === rarity) {
        total += slot.count;
      }
    }
    return total;
  }

  /** Remaining unplaced quantity of (petalId, rarity) available to drag/add into crafting slots. */
  public getAvailableCount(petalId: PetalTypeId, rarity: Rarity): number {
    const owned = this.inventory.getPetalCount(petalId, rarity);
    const staged = this.getStagedCount(petalId, rarity);
    return Math.max(0, owned - staged);
  }

  public getTotalStagedCount(): number {
    let total = 0;
    for (const slot of this.slots) {
      if (slot) {
        total += slot.count;
      }
    }
    return total;
  }

  public areAllSlotsFilled(): boolean {
    for (const slot of this.slots) {
      if (!slot || slot.count < 1) {
        return false;
      }
    }
    return true;
  }

  /**
   * Returns true when all 5 crafting slots contain petals of the same rarity,
   * a next rarity tier exists, and the inventory covers all required inputs.
   */
  public canCraft(): boolean {
    if (!this.areAllSlotsFilled()) {
      return false;
    }

    const activeRarity = this.getActiveRarity();
    if (!activeRarity || !getNextRarity(activeRarity)) {
      return false;
    }

    // Defensive mixed-rarity check & inventory coverage check
    const required = new Map<PetalTypeId, number>();
    for (const slot of this.slots) {
      if (!slot || slot.rarity !== activeRarity || slot.count < 1) {
        return false;
      }
      required.set(slot.petalId, (required.get(slot.petalId) ?? 0) + 1);
    }

    for (const [petalId, needed] of required.entries()) {
      if (this.inventory.getPetalCount(petalId, activeRarity) < needed) {
        return false;
      }
    }

    return true;
  }

  /** Checks whether a petal of (petalId, rarity) can be placed/stacked into targetSlotIndex. */
  public canPlaceInSlot(
    slotIndex: number,
    petalId: PetalTypeId,
    rarity: Rarity,
  ): boolean {
    if (slotIndex < 0 || slotIndex >= this.slotCount || !isValidPetalId(petalId)) {
      return false;
    }
    if (this.getAvailableCount(petalId, rarity) < 1) {
      return false;
    }

    const activeRarity = this.getActiveRarity();
    if (activeRarity !== null && activeRarity !== rarity) {
      return false;
    }

    const target = this.slots[slotIndex];
    if (target === null) {
      return true;
    }

    return target.petalId === petalId && target.rarity === rarity;
  }

  /**
   * Returns all owned (unlocked) unequipped petals organized into horizontal rarity rows,
   * with owned, staged, and remaining available counts.
   */
  public getCollectionRows(): CraftCollectionRow[] {
    const sections = this.inventory.getRaritySections('', true);
    const rows: CraftCollectionRow[] = [];

    for (const section of sections) {
      if (section.entries.length === 0) {
        continue;
      }
      const entries: CraftCollectionEntry[] = section.entries.map((entry) => {
        const stagedCount = this.getStagedCount(entry.petalId, entry.rarity);
        const ownedCount = entry.count;
        return {
          petalId: entry.petalId,
          rarity: entry.rarity,
          ownedCount,
          stagedCount,
          availableCount: Math.max(0, ownedCount - stagedCount),
        };
      });
      rows.push({ rarity: section.rarity, entries });
    }

    return rows;
  }

  /** Adds/stacks up to `count` petals of (petalId, rarity) into a specific crafting slot. */
  public addPetalToSlot(
    slotIndex: number,
    petalId: PetalTypeId,
    rarity: Rarity,
    count = 1,
  ): boolean {
    if (
      count <= 0 ||
      slotIndex < 0 ||
      slotIndex >= this.slotCount ||
      !isValidPetalId(petalId)
    ) {
      return false;
    }

    const activeRarity = this.getActiveRarity();
    if (activeRarity !== null && activeRarity !== rarity) {
      return false;
    }

    const available = this.getAvailableCount(petalId, rarity);
    const toAdd = Math.min(Math.floor(count), available);
    if (toAdd <= 0) {
      return false;
    }

    const target = this.slots[slotIndex];
    if (target === null) {
      this.slots[slotIndex] = { petalId, rarity, count: toAdd };
      this.notify();
      return true;
    }

    if (target.petalId === petalId && target.rarity === rarity) {
      target.count += toAdd;
      this.notify();
      return true;
    }

    return false;
  }

  /**
   * Quick-adds 1 petal from the collection into the first empty slot, or stacks onto
   * the smallest matching slot if all 5 slots are already filled.
   */
  public quickAddPetal(petalId: PetalTypeId, rarity: Rarity): boolean {
    if (!isValidPetalId(petalId) || this.getAvailableCount(petalId, rarity) < 1) {
      return false;
    }

    const activeRarity = this.getActiveRarity();
    if (activeRarity !== null && activeRarity !== rarity) {
      return false;
    }

    // Prefer first empty slot
    for (let i = 0; i < this.slotCount; i++) {
      if (this.slots[i] === null) {
        return this.addPetalToSlot(i, petalId, rarity, 1);
      }
    }

    // Otherwise stack onto the matching slot with the lowest count to keep stacks balanced
    let bestIndex = -1;
    let bestCount = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.slotCount; i++) {
      const slot = this.slots[i];
      if (slot && slot.petalId === petalId && slot.rarity === rarity) {
        if (slot.count < bestCount) {
          bestCount = slot.count;
          bestIndex = i;
        }
      }
    }

    if (bestIndex !== -1) {
      return this.addPetalToSlot(bestIndex, petalId, rarity, 1);
    }

    return false;
  }

  /** Removes `count` petals from the given crafting slot (returns them to available pool). */
  public removePetalFromSlot(slotIndex: number, count = 1): boolean {
    if (slotIndex < 0 || slotIndex >= this.slotCount || count <= 0) {
      return false;
    }
    const slot = this.slots[slotIndex];
    if (!slot) {
      return false;
    }

    slot.count -= Math.floor(count);
    if (slot.count <= 0) {
      this.slots[slotIndex] = null;
    }
    this.notify();
    return true;
  }

  /** Removes the entire stack from the given crafting slot. */
  public clearSlot(slotIndex: number): boolean {
    if (slotIndex < 0 || slotIndex >= this.slotCount) {
      return false;
    }
    if (this.slots[slotIndex] === null) {
      return false;
    }
    this.slots[slotIndex] = null;
    this.notify();
    return true;
  }

  /** Clears all crafting slots. */
  public clearAllSlots(): void {
    let changed = false;
    for (let i = 0; i < this.slotCount; i++) {
      if (this.slots[i] !== null) {
        this.slots[i] = null;
        changed = true;
      }
    }
    if (changed) {
      this.notify();
    }
  }

  /** Moves, merges (same petal type), or swaps stacks between two crafting slots. */
  public moveOrMergeSlot(fromIndex: number, toIndex: number): boolean {
    if (
      fromIndex < 0 ||
      fromIndex >= this.slotCount ||
      toIndex < 0 ||
      toIndex >= this.slotCount ||
      fromIndex === toIndex
    ) {
      return false;
    }

    const source = this.slots[fromIndex];
    if (!source) {
      return false;
    }

    const target = this.slots[toIndex];
    if (target === null) {
      this.slots[toIndex] = source;
      this.slots[fromIndex] = null;
    } else if (target.petalId === source.petalId && target.rarity === source.rarity) {
      target.count += source.count;
      this.slots[fromIndex] = null;
    } else {
      this.slots[toIndex] = source;
      this.slots[fromIndex] = target;
    }

    this.notify();
    return true;
  }

  /**
   * Shift-click auto-fill:
   * Distributes available petals as evenly as possible across the 5 crafting slots,
   * supporting multiple petal types of the same rarity and never exceeding inventory quantities.
   * If a different rarity was previously staged, switches to the clicked petal's rarity.
   */
  public shiftAutoFill(petalId: PetalTypeId, rarity: Rarity): boolean {
    if (!isValidPetalId(petalId)) {
      return false;
    }

    const owned = this.inventory.getPetalCount(petalId, rarity);
    if (owned <= 0) {
      return false;
    }

    const activeRarity = this.getActiveRarity();
    const pool = new Map<PetalTypeId, number>();

    // Preserve other petal types of the same rarity already staged in the slots
    if (activeRarity === rarity) {
      for (const slot of this.slots) {
        if (!slot || slot.rarity !== rarity) {
          continue;
        }
        const maxOwned = this.inventory.getPetalCount(slot.petalId, rarity);
        const nextCount = Math.min(maxOwned, (pool.get(slot.petalId) ?? 0) + slot.count);
        if (nextCount > 0) {
          pool.set(slot.petalId, nextCount);
        }
      }
    }

    // Load all owned copies of the Shift-clicked petal (never exceeding inventory)
    pool.set(petalId, owned);

    // If more distinct petal types than available slots, focus cleanly on the clicked petal
    if (pool.size > this.slotCount) {
      pool.clear();
      pool.set(petalId, owned);
    }

    const entries = Array.from(pool.entries())
      .filter(([, count]) => count > 0)
      .map(([id, count]) => ({
        petalId: id,
        count,
        assignedSlots: 1,
      }));

    if (entries.length === 0) {
      return false;
    }

    const totalPetals = entries.reduce((sum, entry) => sum + entry.count, 0);
    const slotsToFill = Math.min(this.slotCount, totalPetals);
    let assignedTotal = entries.length;

    // Apportion remaining slots using highest-average load so stack sizes stay as even as possible
    while (assignedTotal < slotsToFill) {
      let bestEntry: (typeof entries)[number] | null = null;
      let bestScore = -1;

      for (const entry of entries) {
        if (entry.assignedSlots >= entry.count) {
          continue;
        }
        const score = entry.count / entry.assignedSlots;
        if (
          score > bestScore ||
          (score === bestScore && bestEntry !== null && entry.count > bestEntry.count)
        ) {
          bestScore = score;
          bestEntry = entry;
        }
      }

      if (!bestEntry) {
        break;
      }

      bestEntry.assignedSlots += 1;
      assignedTotal += 1;
    }

    // Distribute each petal type's count evenly across its assigned slots
    const nextSlots: (MutableSlot | null)[] = new Array<MutableSlot | null>(
      this.slotCount,
    ).fill(null);

    let cursor = 0;
    for (const entry of entries) {
      const base = Math.floor(entry.count / entry.assignedSlots);
      const remainder = entry.count % entry.assignedSlots;

      for (let i = 0; i < entry.assignedSlots && cursor < this.slotCount; i++) {
        const stackSize = base + (i < remainder ? 1 : 0);
        if (stackSize > 0) {
          nextSlots[cursor++] = {
            petalId: entry.petalId,
            rarity,
            count: stackSize,
          };
        }
      }
    }

    for (let i = 0; i < this.slotCount; i++) {
      this.slots[i] = nextSlots[i];
    }

    this.notify();
    return true;
  }

  /**
   * Performs a single crafting attempt using 1 petal from each of the 5 slots.
   * - On success: randomly selects 1 of the 5 input petals, generates it in the next rarity, consumes all 5.
   * - On failure: randomly destroys exactly 1 of the 5 input petals, keeping the other 4 in their slots.
   */
  public craftOnce(): CraftAttemptResult | null {
    this.reconcileWithInventory();
    if (!this.canCraft()) {
      return null;
    }

    const inputRarity = this.getActiveRarity();
    if (!inputRarity) {
      return null;
    }
    const outputRarity = getNextRarity(inputRarity);
    if (!outputRarity) {
      return null;
    }

    const workingSlots = this.cloneSlots();
    const removalMap = new Map<
      string,
      { petalId: PetalTypeId; rarity: Rarity; count: number }
    >();
    const additionMap = new Map<
      string,
      { petalId: PetalTypeId; rarity: Rarity; count: number }
    >();

    const attempt = this.executeSingleAttemptOnWorkingSlots(
      workingSlots,
      inputRarity,
      outputRarity,
      removalMap,
      additionMap,
    );

    if (!this.commitWorkingResult(workingSlots, removalMap, additionMap)) {
      return null;
    }

    return attempt;
  }

  /**
   * Shift-Craft (batch crafting):
   * Repeatedly performs normal crafting attempts using all available petals in the crafting slots,
   * refilling empty slots from remaining stacks whenever >= 5 petals remain, and stopping automatically
   * once fewer than 5 petals remain.
   */
  public craftBatch(): CraftBatchResult | null {
    this.reconcileWithInventory();
    if (!this.canCraft()) {
      return null;
    }

    const inputRarity = this.getActiveRarity();
    if (!inputRarity) {
      return null;
    }
    const outputRarity = getNextRarity(inputRarity);
    if (!outputRarity) {
      return null;
    }

    const workingSlots = this.cloneSlots();
    const removalMap = new Map<
      string,
      { petalId: PetalTypeId; rarity: Rarity; count: number }
    >();
    const additionMap = new Map<
      string,
      { petalId: PetalTypeId; rarity: Rarity; count: number }
    >();

    let attempts = 0;
    let successes = 0;
    let failures = 0;
    let destroyedCount = 0;
    let lastAttempt: CraftAttemptResult | null = null;

    while (this.countWorkingTotal(workingSlots) >= this.slotCount) {
      this.refillEmptySlotsFromStacks(workingSlots);
      if (!this.areWorkingSlotsAllFilled(workingSlots)) {
        break;
      }

      const attempt = this.executeSingleAttemptOnWorkingSlots(
        workingSlots,
        inputRarity,
        outputRarity,
        removalMap,
        additionMap,
      );

      attempts++;
      lastAttempt = attempt;

      if (attempt.succeeded) {
        successes++;
      } else {
        failures++;
        destroyedCount += 1;
      }

      // Stop automatically when fewer than 5 petals remain
      if (this.countWorkingTotal(workingSlots) < this.slotCount) {
        break;
      }

      // Refill empty slots from remaining stacks before the next iteration
      this.refillEmptySlotsFromStacks(workingSlots);
    }

    if (attempts === 0) {
      return null;
    }

    if (!this.commitWorkingResult(workingSlots, removalMap, additionMap)) {
      return null;
    }

    const produced: PetalStackSpec[] = Array.from(additionMap.values());

    return {
      attempts,
      successes,
      failures,
      inputRarity,
      outputRarity,
      produced,
      destroyedCount,
      lastAttempt,
    };
  }

  private executeSingleAttemptOnWorkingSlots(
    workingSlots: (MutableSlot | null)[],
    inputRarity: Rarity,
    outputRarity: Rarity,
    removalMap: Map<string, { petalId: PetalTypeId; rarity: Rarity; count: number }>,
    additionMap: Map<string, { petalId: PetalTypeId; rarity: Rarity; count: number }>,
  ): CraftAttemptResult {
    const successChance = getCraftSuccessChance(inputRarity);
    const succeeded = this.rng() < successChance;
    const chosenIndex = Math.min(
      this.slotCount - 1,
      Math.max(0, Math.floor(this.rng() * this.slotCount)),
    );
    const chosenSlot = workingSlots[chosenIndex]!;

    if (succeeded) {
      const outputPetalId = chosenSlot.petalId;
      addToSpecMap(additionMap, outputPetalId, outputRarity, 1);

      // Consume 1 petal from every one of the 5 input slots
      for (let i = 0; i < this.slotCount; i++) {
        const slot = workingSlots[i]!;
        addToSpecMap(removalMap, slot.petalId, slot.rarity, 1);
        slot.count -= 1;
        if (slot.count <= 0) {
          workingSlots[i] = null;
        }
      }

      return {
        succeeded: true,
        inputRarity,
        outputPetalId,
        outputRarity,
        destroyedPetalId: null,
        destroyedSlotIndex: null,
      };
    }

    // Failure: randomly destroy exactly 1 of the 5 input petals, keep the other 4 untouched
    const destroyedPetalId = chosenSlot.petalId;
    addToSpecMap(removalMap, destroyedPetalId, chosenSlot.rarity, 1);
    chosenSlot.count -= 1;
    if (chosenSlot.count <= 0) {
      workingSlots[chosenIndex] = null;
    }

    return {
      succeeded: false,
      inputRarity,
      outputPetalId: null,
      outputRarity: null,
      destroyedPetalId,
      destroyedSlotIndex: chosenIndex,
    };
  }

  /**
   * Refills any empty crafting slots from remaining stacked slots (with count > 1)
   * whenever at least `slotCount` (5) petals remain across the crafting slots.
   */
  private refillEmptySlotsFromStacks(workingSlots: (MutableSlot | null)[]): void {
    while (this.countWorkingTotal(workingSlots) >= this.slotCount) {
      const emptyIndex = workingSlots.findIndex((slot) => slot === null || slot.count < 1);
      if (emptyIndex === -1) {
        return;
      }

      // Donate 1 petal from the largest remaining stack (guaranteed to have count >= 2)
      let donorIndex = -1;
      let donorCount = 1;
      for (let i = 0; i < this.slotCount; i++) {
        const candidate = workingSlots[i];
        if (candidate && candidate.count > donorCount) {
          donorCount = candidate.count;
          donorIndex = i;
        }
      }

      if (donorIndex === -1) {
        return;
      }

      const donor = workingSlots[donorIndex]!;
      donor.count -= 1;
      workingSlots[emptyIndex] = {
        petalId: donor.petalId,
        rarity: donor.rarity,
        count: 1,
      };
    }
  }

  private commitWorkingResult(
    workingSlots: (MutableSlot | null)[],
    removalMap: Map<string, { petalId: PetalTypeId; rarity: Rarity; count: number }>,
    additionMap: Map<string, { petalId: PetalTypeId; rarity: Rarity; count: number }>,
  ): boolean {
    const removals: PetalStackSpec[] = Array.from(removalMap.values());
    const additions: PetalStackSpec[] = Array.from(additionMap.values());

    this.isCommittingCraft = true;
    let applied = false;
    try {
      applied = this.inventory.applyPetalDelta(removals, additions);
    } finally {
      this.isCommittingCraft = false;
    }

    if (!applied) {
      this.reconcileWithInventory();
      this.notify();
      return false;
    }

    for (let i = 0; i < this.slotCount; i++) {
      this.slots[i] = workingSlots[i];
    }

    this.reconcileWithInventory();
    this.notify();
    return true;
  }

  /**
   * Ensures staged crafting slot counts never exceed actual unequipped inventory counts
   * and that all non-empty slots share a single rarity.
   */
  private reconcileWithInventory(): void {
    let lockedRarity: Rarity | null = null;
    const usedByKey = new Map<string, number>();

    for (let i = 0; i < this.slotCount; i++) {
      const slot = this.slots[i];
      if (!slot || slot.count <= 0) {
        this.slots[i] = null;
        continue;
      }

      if (lockedRarity === null) {
        lockedRarity = slot.rarity;
      } else if (slot.rarity !== lockedRarity) {
        this.slots[i] = null;
        continue;
      }

      const key = `${slot.rarity}:${slot.petalId}`;
      const owned = this.inventory.getPetalCount(slot.petalId, slot.rarity);
      const alreadyUsed = usedByKey.get(key) ?? 0;
      const remaining = Math.max(0, owned - alreadyUsed);

      if (remaining <= 0) {
        this.slots[i] = null;
      } else {
        slot.count = Math.min(slot.count, remaining);
        usedByKey.set(key, alreadyUsed + slot.count);
      }
    }
  }

  private cloneSlots(): (MutableSlot | null)[] {
    return this.slots.map((slot) => (slot ? { ...slot } : null));
  }

  private countWorkingTotal(workingSlots: readonly (MutableSlot | null)[]): number {
    let total = 0;
    for (const slot of workingSlots) {
      if (slot && slot.count > 0) {
        total += slot.count;
      }
    }
    return total;
  }

  private areWorkingSlotsAllFilled(
    workingSlots: readonly (MutableSlot | null)[],
  ): boolean {
    for (const slot of workingSlots) {
      if (!slot || slot.count < 1) {
        return false;
      }
    }
    return true;
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
