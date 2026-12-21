import { clamp } from '../utils/math';
import type { SavedSettings, SaveSystem } from './SaveSystem';

export type SettingsChangeListener = () => void;

const DEFAULT_SETTINGS: SavedSettings = {
  keyboardMovement: false,
  speedPercent: 100,
};

export class SettingsManager {
  private readonly saveSystem: SaveSystem | null;
  private readonly listeners = new Set<SettingsChangeListener>();

  private keyboardMovement: boolean = DEFAULT_SETTINGS.keyboardMovement;
  private speedPercent: number = DEFAULT_SETTINGS.speedPercent;

  constructor(saveSystem: SaveSystem | null = null) {
    this.saveSystem = saveSystem;
    const loaded = this.saveSystem?.loadSettings() ?? null;
    if (loaded) {
      this.keyboardMovement = loaded.keyboardMovement;
      this.speedPercent = clamp(Math.round(loaded.speedPercent), 0, 100);
    }
  }

  public subscribe(listener: SettingsChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public isKeyboardMovementEnabled(): boolean {
    return this.keyboardMovement;
  }

  public setKeyboardMovementEnabled(enabled: boolean): void {
    if (this.keyboardMovement === enabled) {
      return;
    }
    this.keyboardMovement = enabled;
    this.persist();
    this.notify();
  }

  public getSpeedPercent(): number {
    return this.speedPercent;
  }

  public getSpeedMultiplier(): number {
    return this.speedPercent / 100;
  }

  public setSpeedPercent(percent: number): void {
    const normalized = clamp(Math.round(percent), 0, 100);
    if (this.speedPercent === normalized) {
      return;
    }
    this.speedPercent = normalized;
    this.persist();
    this.notify();
  }

  public getSnapshot(): SavedSettings {
    return {
      keyboardMovement: this.keyboardMovement,
      speedPercent: this.speedPercent,
    };
  }

  public saveNow(): boolean {
    return this.saveSystem?.saveSettings(this.getSnapshot()) ?? false;
  }

  public resetToDefaults(): void {
    this.keyboardMovement = DEFAULT_SETTINGS.keyboardMovement;
    this.speedPercent = DEFAULT_SETTINGS.speedPercent;
    this.notify();
  }

  private persist(): void {
    this.saveSystem?.saveSettings(this.getSnapshot());
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
