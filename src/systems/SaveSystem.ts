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

export interface SavedSettings {
  readonly keyboardMovement: boolean;
  readonly speedPercent: number;
}

export interface SavedInventoryState {
  readonly version: number;
  readonly items: SavedPetalEntry[];
  readonly equippedSlots: (SavedPetalEntry | null)[];
  readonly stacked?: boolean;
  readonly settings?: SavedSettings;
}

function sanitizeSavedSettings(raw: unknown): SavedSettings | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const candidate = raw as {
    keyboardMovement?: unknown;
    speedPercent?: unknown;
  };
  const keyboardMovement =
    typeof candidate.keyboardMovement === 'boolean'
      ? candidate.keyboardMovement
      : false;
  const rawSpeed =
    typeof candidate.speedPercent === 'number' &&
    Number.isFinite(candidate.speedPercent)
      ? candidate.speedPercent
      : 100;
  const speedPercent = Math.max(0, Math.min(100, Math.round(rawSpeed)));
  return { keyboardMovement, speedPercent };
}

function sanitizeSavedEntry(raw: unknown): SavedPetalEntry | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const candidate = raw as { petalId?: unknown; rarity?: unknown };
  let resolvedPetalId =
    typeof candidate.petalId === 'string' ? candidate.petalId : '';
  if (
    resolvedPetalId === 'custom_petal' &&
    !isValidPetalId('custom_petal') &&
    isValidPetalId('daisy')
  ) {
    resolvedPetalId = 'daisy';
  }
  if (!resolvedPetalId || !isValidPetalId(resolvedPetalId)) {
    return null;
  }
  const rarity: Rarity =
    typeof candidate.rarity === 'string' && isValidRarity(candidate.rarity)
      ? candidate.rarity
      : DEFAULT_PETAL_RARITY;
  return { petalId: resolvedPetalId, rarity };
}

export class SaveSystem {
  private readonly enabled: boolean;
  private readonly storageKey: string;
  private readonly version: number;
  private cachedSettings: SavedSettings | undefined;

  constructor(storageKey: string = GAME_CONFIG.save.storageKey) {
    this.enabled = GAME_CONFIG.save.enabled;
    this.storageKey = storageKey;
    this.version = GAME_CONFIG.save.version;
  }

  public isEnabled(): boolean {
    return this.enabled;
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
      const parsed = this.readRawPayload();
      if (!parsed) {
        return null;
      }

      const settings = sanitizeSavedSettings(parsed.settings);
      if (settings) {
        this.cachedSettings = settings;
      }

      if (!Array.isArray(parsed.items) || !Array.isArray(parsed.equippedSlots)) {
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
        settings,
      };
    } catch {
      return null;
    }
  }

  public loadSettings(): SavedSettings | null {
    if (!this.enabled) {
      return null;
    }

    if (this.cachedSettings) {
      return this.cachedSettings;
    }

    try {
      const parsed = this.readRawPayload();
      if (!parsed) {
        return null;
      }
      const settings = sanitizeSavedSettings(parsed.settings);
      if (settings) {
        this.cachedSettings = settings;
        return settings;
      }
      return null;
    } catch {
      return null;
    }
  }

  public save(state: Omit<SavedInventoryState, 'version'>): boolean {
    if (!this.enabled) {
      return false;
    }

    try {
      const settings = state.settings ?? this.cachedSettings;
      if (settings) {
        this.cachedSettings = settings;
      }

      const payload: SavedInventoryState = {
        version: this.version,
        items: state.items,
        equippedSlots: state.equippedSlots,
        stacked: state.stacked,
        ...(settings ? { settings } : {}),
      };
      window.localStorage.setItem(this.storageKey, JSON.stringify(payload));
      return true;
    } catch {
      // Ignore storage quota or private-mode security errors gracefully
      return false;
    }
  }

  public saveSettings(settings: SavedSettings): boolean {
    this.cachedSettings = settings;
    if (!this.enabled) {
      return false;
    }

    try {
      const existing = this.readRawPayload() ?? {};
      const payload = {
        ...existing,
        version: this.version,
        settings,
      };
      window.localStorage.setItem(this.storageKey, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public clear(): void {
    this.cachedSettings = undefined;
    try {
      window.localStorage.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors gracefully
    }
  }

  private readRawPayload(): Record<string, unknown> | null {
    const rawJson = window.localStorage.getItem(this.storageKey);
    if (!rawJson) {
      return null;
    }
    const parsed: unknown = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  }
}
