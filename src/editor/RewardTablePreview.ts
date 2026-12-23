import type { EditableLootRewardTable } from '../data/enemies';
import { PETAL_DEFINITIONS } from '../data/petals';
import { RARITY_META } from '../data/rarities';
import { createPetalIconSvg } from '../ui/petalIcon';

export type RewardTablePreviewVariant = 'compact' | 'overview';

export interface RewardTablePreviewOptions {
  readonly table: EditableLootRewardTable;
  readonly variant: RewardTablePreviewVariant;
  readonly cycleIntervalMs?: number;
}

const DEFAULT_CYCLE_INTERVAL_MS = 2000;
const TRANSITION_HALF_MS = 140;

function formatChancePercent(chance: number): string {
  const pct = Math.round(Math.max(0, Math.min(1, chance)) * 100 * 100) / 100;
  return `${pct}%`;
}

/**
 * Reusable animated reward-table preview used in both the Top-Level Drop Overview
 * and the left side of each Individual Reward Table card.
 *
 * Displays only ONE possible reward at a time and cycles independently through
 * all rewards in the table every 2 seconds with a smooth fade/slide transition,
 * keeping the drop chance visible at all times.
 */
export class RewardTablePreview {
  public readonly element: HTMLDivElement;

  private readonly variant: RewardTablePreviewVariant;
  private readonly cycleIntervalMs: number;
  private readonly chanceEl: HTMLSpanElement | null = null;
  private readonly rewardSlot: HTMLDivElement;
  private readonly cycleCountEl: HTMLSpanElement | null = null;

  private table: EditableLootRewardTable;
  private currentIndex = 0;
  private intervalId: number | null = null;
  private swapTimerId: number | null = null;
  private destroyed = false;

  constructor(options: RewardTablePreviewOptions) {
    this.table = options.table;
    this.variant = options.variant;
    this.cycleIntervalMs = options.cycleIntervalMs ?? DEFAULT_CYCLE_INTERVAL_MS;

    this.element = document.createElement('div');
    this.element.className =
      this.variant === 'overview'
        ? 'reward-preview reward-preview-overview'
        : 'reward-preview reward-preview-compact';

    if (this.variant === 'overview') {
      this.chanceEl = document.createElement('span');
      this.chanceEl.className = 'reward-preview-chance outlined-text';

      const dash = document.createElement('span');
      dash.className = 'reward-preview-dash outlined-text';
      dash.textContent = '—';

      this.rewardSlot = document.createElement('div');
      this.rewardSlot.className = 'reward-preview-slot';

      this.cycleCountEl = document.createElement('span');
      this.cycleCountEl.className = 'reward-preview-counter outlined-text';

      this.element.append(this.chanceEl, dash, this.rewardSlot, this.cycleCountEl);
    } else {
      this.rewardSlot = document.createElement('div');
      this.rewardSlot.className = 'reward-preview-slot';

      this.cycleCountEl = document.createElement('span');
      this.cycleCountEl.className = 'reward-preview-counter outlined-text';

      this.element.append(this.rewardSlot, this.cycleCountEl);
    }

    this.renderChance();
    this.renderCurrentReward();
    this.startTimerIfNeeded();
  }

  /** Immediately updates the preview when the underlying reward table changes. */
  public update(nextTable: EditableLootRewardTable): void {
    if (this.destroyed) {
      return;
    }
    this.table = nextTable;
    const count = this.table.rewards.length;
    if (count === 0) {
      this.currentIndex = 0;
    } else if (this.currentIndex >= count) {
      this.currentIndex = 0;
    }

    this.renderChance();
    this.renderCurrentReward();
    this.restartTimer();
  }

  public destroy(): void {
    this.destroyed = true;
    this.clearTimers();
    this.element.remove();
  }

  private renderChance(): void {
    if (this.chanceEl) {
      this.chanceEl.textContent = formatChancePercent(this.table.chance);
    }
  }

  private renderCurrentReward(): void {
    const rewards = this.table.rewards;
    this.rewardSlot.replaceChildren();

    if (rewards.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'reward-preview-empty outlined-text';
      empty.textContent = 'Empty';
      this.rewardSlot.appendChild(empty);
      if (this.cycleCountEl) {
        this.cycleCountEl.textContent = '';
        this.cycleCountEl.hidden = true;
      }
      return;
    }

    const index = this.currentIndex % rewards.length;
    const reward = rewards[index];
    const petalDef = PETAL_DEFINITIONS[reward.petalId];
    const rarityMeta = RARITY_META[reward.rarity];
    const qty = Math.max(1, Math.floor(reward.quantity ?? 1));
    const petalName = petalDef?.name ?? reward.petalId;
    const rarityLabel = rarityMeta?.label ?? reward.rarity;

    // Rarity-styled mini petal tile with icon + quantity badge
    const tile = document.createElement('div');
    tile.className =
      this.variant === 'overview'
        ? 'reward-preview-tile reward-preview-tile-sm'
        : 'reward-preview-tile reward-preview-tile-md';
    tile.style.backgroundColor = rarityMeta?.cardFill ?? '#c8cdd4';
    tile.style.borderColor = rarityMeta?.cardBorder ?? '#949ba4';

    const iconSize = this.variant === 'overview' ? 22 : 30;
    if (petalDef) {
      tile.appendChild(createPetalIconSvg(reward.petalId, iconSize, reward.rarity));
    }

    const qtyBadge = document.createElement('span');
    qtyBadge.className = 'reward-preview-qty outlined-text';
    qtyBadge.textContent = `x${qty}`;
    tile.appendChild(qtyBadge);

    if (this.variant === 'overview') {
      const textWrap = document.createElement('span');
      textWrap.className = 'reward-preview-text outlined-text';

      const qtySpan = document.createElement('span');
      qtySpan.textContent = `${qty} `;

      const raritySpan = document.createElement('span');
      raritySpan.textContent = `${rarityLabel} `;
      raritySpan.style.color = rarityMeta?.textColor ?? '#ffffff';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = petalName;

      textWrap.append(qtySpan, raritySpan, nameSpan);
      this.rewardSlot.append(tile, textWrap);
    } else {
      const nameEl = document.createElement('span');
      nameEl.className = 'reward-preview-compact-label outlined-text';
      nameEl.textContent = petalName;
      nameEl.style.color = rarityMeta?.textColor ?? '#ffffff';
      this.rewardSlot.append(tile, nameEl);
    }

    if (this.cycleCountEl) {
      if (rewards.length > 1) {
        this.cycleCountEl.hidden = false;
        this.cycleCountEl.textContent = `${index + 1}/${rewards.length}`;
      } else {
        this.cycleCountEl.hidden = true;
        this.cycleCountEl.textContent = '';
      }
    }
  }

  private advanceWithTransition(): void {
    if (this.destroyed || this.table.rewards.length <= 1) {
      return;
    }

    this.rewardSlot.classList.add('is-transitioning');

    if (this.swapTimerId !== null) {
      window.clearTimeout(this.swapTimerId);
    }
    this.swapTimerId = window.setTimeout(() => {
      this.swapTimerId = null;
      if (this.destroyed || this.table.rewards.length === 0) {
        return;
      }
      this.currentIndex = (this.currentIndex + 1) % this.table.rewards.length;
      this.renderCurrentReward();
      this.rewardSlot.classList.remove('is-transitioning');
    }, TRANSITION_HALF_MS);
  }

  private startTimerIfNeeded(): void {
    if (this.table.rewards.length <= 1) {
      return;
    }
    this.intervalId = window.setInterval(() => {
      this.advanceWithTransition();
    }, this.cycleIntervalMs);
  }

  private restartTimer(): void {
    this.clearTimers();
    this.rewardSlot.classList.remove('is-transitioning');
    this.startTimerIfNeeded();
  }

  private clearTimers(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.swapTimerId !== null) {
      window.clearTimeout(this.swapTimerId);
      this.swapTimerId = null;
    }
  }
}
