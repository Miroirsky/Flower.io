import { isValidPetalId, type PetalTypeId } from '../data/petals';
import {
  DEFAULT_PETAL_RARITY,
  isValidRarity,
  type Rarity,
} from '../data/rarities';
import { GAME_CONFIG } from '../game/config';

export interface SavedPetalEntry {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
}

export interface SavedInventoryState {
  readonly version: number;
  readonly items: SavedPetalEntry[];
  readonly equippedSlots: (SavedPetalEntry | null)[];
  readonly stacked?: boolean;
}

function sanitizeSavedEntry(raw: unknown): SavedPetalEntry | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const candidate = raw as { petalId?: unknown; rarity?: unknown };
  if (typeof candidate.petalId !== 'string' || !isValidPetalId(candidate.petalId)) {
    return null;
  }
  const rarity: Rarity =
    typeof candidate.rarity === 'string' && isValidRarity(candidate.rarity)
      ? candidate.rarity
      : DEFAULT_PETAL_RARITY;
  return { petalId: candidate.petalId, rarity };
}

export class SaveSystem {
  private readonly enabled: boolean;
  private readonly storageKey: string;
  private readonly version: number;

  constructor() {
    this.enabled = GAME_CONFIG.save.enabled;
    this.storageKey = GAME_CONFIG.save.storageKey;
    this.version = GAME_CONFIG.save.version;
  }

  /**
   * Loads and validates saved inventory data, adapting automatically if slot counts,
   * petal definitions, or rarities were changed in the values/ folder.
   */
  public load(targetSlotCount: number): SavedInventoryState | null {
    if (!this.enabled) {
      return null;
    }

    try {
      const rawJson = window.localStorage.getItem(this.storageKey);
      if (!rawJson) {
        return null;
      }

      const parsed = JSON.parse(rawJson) as {
        version?: unknown;
        items?: unknown;
        equippedSlots?: unknown;
        stacked?: unknown;
      };

      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.items) ||
        !Array.isArray(parsed.equippedSlots)
      ) {
        return null;
      }

      const items: SavedPetalEntry[] = [];
      for (const rawItem of parsed.items) {
        const entry = sanitizeSavedEntry(rawItem);
        if (entry) {
          items.push(entry);
        }
      }

      const equippedSlots = new Array<SavedPetalEntry | null>(targetSlotCount).fill(
        null,
      );
      for (let i = 0; i < parsed.equippedSlots.length; i++) {
        const entry = sanitizeSavedEntry(parsed.equippedSlots[i]);
        if (!entry) {
          continue;
        }
        if (i < targetSlotCount) {
          equippedSlots[i] = entry;
        } else {
          // If PETAL_BAR_SLOT_COUNT was reduced, safely return overflow petals to inventory
          items.push(entry);
        }
      }

      const stacked =
        typeof parsed.stacked === 'boolean' ? parsed.stacked : undefined;

      return {
        version: this.version,
        items,
        equippedSlots,
        stacked,
      };
    } catch {
      return null;
    }
  }

  public save(state: Omit<SavedInventoryState, 'version'>): void {
    if (!this.enabled) {
      return;
    }

    try {
      const payload: SavedInventoryState = {
        version: this.version,
        items: state.items,
        equippedSlots: state.equippedSlots,
        stacked: state.stacked,
      };
      window.localStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode security errors gracefully
    }
  }

  public clear(): void {
    try {
      window.localStorage.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors gracefully
    }
  }
}
