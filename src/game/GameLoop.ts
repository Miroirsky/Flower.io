import type { Ticker } from 'pixi.js';
import { GAME_CONFIG } from './config';

export type UpdateCallback = (deltaTime: number) => void;

export class GameLoop {
  private readonly ticker: Ticker;
  private readonly onUpdate: UpdateCallback;
  private running = false;

  constructor(ticker: Ticker, onUpdate: UpdateCallback) {
    this.ticker = ticker;
    this.onUpdate = onUpdate;
  }

  public start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.ticker.add(this.handleTick);
  }

  public stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    this.ticker.remove(this.handleTick);
  }

  public destroy(): void {
    this.stop();
  }

  private readonly handleTick = (ticker: Ticker): void => {
    const rawDeltaSeconds = ticker.deltaMS / 1000;
    const clampedDelta = Math.min(
      Math.max(rawDeltaSeconds, 0),
      GAME_CONFIG.movement.maxDeltaTime,
    );
    this.onUpdate(clampedDelta);
  };
}
