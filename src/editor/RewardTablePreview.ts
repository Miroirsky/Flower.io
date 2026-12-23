import type { EditableEnemyDropEntry } from '../data/enemies';
import { PETAL_DEFINITIONS } from '../data/petals';
import {
  computeRarityPoolProbabilities,
  DEFAULT_PETAL_RARITY,
  formatRarityWeight,
  RARITY_META,
  type Rarity,
} from '../data/rarities';
import { createPetalIconSvg } from '../ui/petalIcon';

export type RewardTablePreviewVariant = 'compact' | 'overview';

export interface RewardTablePreviewOptions {
  readonly drop: EditableEnemyDropEntry;
  readonly enemyRarity?: Rarity;
  readonly variant: RewardTablePreviewVariant;
}

function formatChancePercent(chance: number): string {
  const pct = Math.round(Math.max(0, Math.min(1, chance)) * 100 * 100) / 100;
  return `${pct}%`;
}

/**
 * Displays a single independent enemy petal drop: its icon colored by minRarity,
 * drop chance %, minimum rarity floor, and live rarity pool odds (1:W) scaled by enemy rarity.
 */
export class RewardTablePreview {
  public readonly element: HTMLDivElement;

  private readonly variant: RewardTablePreviewVariant;
  private readonly chanceEl: HTMLSpanElement | null = null;
  private readonly rewardSlot: HTMLDivElement;
  private readonly poolSummaryEl: HTMLSpanElement | null = null;

  private drop: EditableEnemyDropEntry;
  private enemyRarity: Rarity;
  private destroyed = false;

  constructor(options: RewardTablePreviewOptions) {
    this.drop = options.drop;
    this.enemyRarity = options.enemyRarity ?? DEFAULT_PETAL_RARITY;
    this.variant = options.variant;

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

      this.poolSummaryEl = document.createElement('span');
      this.poolSummaryEl.className = 'reward-preview-counter outlined-text';

      this.element.append(this.chanceEl, dash, this.rewardSlot, this.poolSummaryEl);
    } else {
      this.rewardSlot = document.createElement('div');
      this.rewardSlot.className = 'reward-preview-slot';

      this.poolSummaryEl = document.createElement('span');
      this.poolSummaryEl.className = 'reward-preview-counter outlined-text';

      this.element.append(this.rewardSlot, this.poolSummaryEl);
    }

    this.render();
  }

  public update(nextDrop: EditableEnemyDropEntry, nextEnemyRarity?: Rarity): void {
    if (this.destroyed) {
      return;
    }
    this.drop = nextDrop;
    if (nextEnemyRarity !== undefined) {
      this.enemyRarity = nextEnemyRarity;
    }
    this.render();
  }

  public destroy(): void {
    this.destroyed = true;
    this.element.remove();
  }

  private render(): void {
    if (this.chanceEl) {
      this.chanceEl.textContent = formatChancePercent(this.drop.chance);
    }

    this.rewardSlot.replaceChildren();

    const petalDef = PETAL_DEFINITIONS[this.drop.petalId];
    const rarityMeta = RARITY_META[this.drop.minRarity];
    const petalName = petalDef?.name ?? this.drop.petalId;
    const rarityLabel = rarityMeta?.label ?? this.drop.minRarity;

    const tile = document.createElement('div');
    tile.className =
      this.variant === 'overview'
        ? 'reward-preview-tile reward-preview-tile-sm'
        : 'reward-preview-tile reward-preview-tile-md';
    tile.style.backgroundColor = rarityMeta?.cardFill ?? '#c8cdd4';
    tile.style.borderColor = rarityMeta?.cardBorder ?? '#949ba4';

    const iconSize = this.variant === 'overview' ? 22 : 30;
    if (petalDef) {
      tile.appendChild(createPetalIconSvg(this.drop.petalId, iconSize, this.drop.minRarity));
    }

    if (this.variant === 'overview') {
      const textWrap = document.createElement('span');
      textWrap.className = 'reward-preview-text outlined-text';

      const raritySpan = document.createElement('span');
      raritySpan.textContent = `${rarityLabel}+ `;
      raritySpan.style.color = rarityMeta?.textColor ?? '#ffffff';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = petalName;

      textWrap.append(raritySpan, nameSpan);
      this.rewardSlot.append(tile, textWrap);
    } else {
      const nameEl = document.createElement('span');
      nameEl.className = 'reward-preview-compact-label outlined-text';
      nameEl.textContent = `${petalName} (${rarityLabel}+)`;
      nameEl.style.color = rarityMeta?.textColor ?? '#ffffff';
      this.rewardSlot.append(tile, nameEl);
    }

    if (this.poolSummaryEl) {
      const pool = computeRarityPoolProbabilities(this.drop.minRarity, this.enemyRarity);
      const top = pool
        .filter((e) => e.probability > 0)
        .slice(0, 3)
        .map((e) => {
          const lbl = RARITY_META[e.rarity]?.label ?? e.rarity;
          return `${lbl} 1:${formatRarityWeight(e.effectiveWeight)}`;
        });
      this.poolSummaryEl.hidden = top.length === 0;
      this.poolSummaryEl.textContent = top.join(' • ');
    }
  }
}
