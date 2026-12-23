import {
  computePetalDamage,
  computePetalDps,
  PETAL_DEFINITIONS,
  type PetalTypeId,
} from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import { createPetalIconSvg } from './petalIcon';

const CURSOR_OFFSET_X = 16;
const CURSOR_OFFSET_Y = 16;
const VIEWPORT_MARGIN = 10;

function formatStatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export class PetalTooltipUI {
  private readonly mount: HTMLElement;
  private readonly root: HTMLDivElement;
  private readonly iconSlot: HTMLDivElement;
  private readonly nameEl: HTMLDivElement;
  private readonly rarityEl: HTMLDivElement;
  private readonly descriptionEl: HTMLParagraphElement;
  private readonly damageValueEl: HTMLSpanElement;
  private readonly cooldownValueEl: HTMLSpanElement;
  private readonly dpsValueEl: HTMLSpanElement;
  private readonly tipEl: HTMLParagraphElement;

  private isVisible = false;
  private currentKey: string | null = null;

  constructor(mount: HTMLElement) {
    this.mount = mount;

    this.root = document.createElement('div');
    this.root.className = 'petal-tooltip';
    this.root.setAttribute('role', 'tooltip');
    this.root.hidden = true;

    const header = document.createElement('div');
    header.className = 'petal-tooltip-header';

    this.iconSlot = document.createElement('div');
    this.iconSlot.className = 'petal-tooltip-icon';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'petal-tooltip-titles';

    this.nameEl = document.createElement('div');
    this.nameEl.className = 'petal-tooltip-name outlined-text';

    this.rarityEl = document.createElement('div');
    this.rarityEl.className = 'petal-tooltip-rarity outlined-text';

    titleGroup.append(this.nameEl, this.rarityEl);
    header.append(this.iconSlot, titleGroup);

    this.descriptionEl = document.createElement('p');
    this.descriptionEl.className = 'petal-tooltip-description outlined-text';

    const statsBox = document.createElement('div');
    statsBox.className = 'petal-tooltip-stats';

    const damageRow = this.createStatRow('Damage');
    this.damageValueEl = damageRow.valueEl;

    const cooldownRow = this.createStatRow('Cooldown');
    this.cooldownValueEl = cooldownRow.valueEl;

    const dpsRow = this.createStatRow('DPS');
    this.dpsValueEl = dpsRow.valueEl;

    statsBox.append(damageRow.rowEl, cooldownRow.rowEl, dpsRow.rowEl);

    this.tipEl = document.createElement('p');
    this.tipEl.className = 'petal-tooltip-tip outlined-text';

    this.root.append(header, this.descriptionEl, statsBox, this.tipEl);
    this.mount.appendChild(this.root);
  }

  public show(
    petalId: PetalTypeId,
    rarity: Rarity,
    clientX: number,
    clientY: number,
  ): void {
    if (document.body.classList.contains('is-dragging-petal')) {
      this.hide();
      return;
    }

    const key = `${petalId}:${rarity}`;
    if (this.currentKey !== key) {
      this.currentKey = key;
      this.renderContent(petalId, rarity);
    }

    if (!this.isVisible) {
      this.isVisible = true;
      this.root.hidden = false;
    }

    this.updatePosition(clientX, clientY);
  }

  public move(clientX: number, clientY: number): void {
    if (!this.isVisible) {
      return;
    }
    if (document.body.classList.contains('is-dragging-petal')) {
      this.hide();
      return;
    }
    this.updatePosition(clientX, clientY);
  }

  public hide(): void {
    if (!this.isVisible) {
      return;
    }
    this.isVisible = false;
    this.root.hidden = true;
  }

  public destroy(): void {
    this.root.remove();
  }

  /** Clears cached tooltip content so updated petal/rarity stats render immediately. */
  public invalidateCache(): void {
    this.currentKey = null;
    this.hide();
  }

  private createStatRow(label: string): {
    rowEl: HTMLDivElement;
    valueEl: HTMLSpanElement;
  } {
    const rowEl = document.createElement('div');
    rowEl.className = 'petal-tooltip-stat-row';

    const labelEl = document.createElement('span');
    labelEl.className = 'petal-tooltip-stat-label outlined-text';
    labelEl.textContent = label;

    const valueEl = document.createElement('span');
    valueEl.className = 'petal-tooltip-stat-value outlined-text';

    rowEl.append(labelEl, valueEl);
    return { rowEl, valueEl };
  }

  private renderContent(petalId: PetalTypeId, rarity: Rarity): void {
    const def = PETAL_DEFINITIONS[petalId];
    const rarityMeta = RARITY_META[rarity];
    const damage = computePetalDamage(petalId, rarity);
    const dps = computePetalDps(petalId, rarity);

    this.root.style.backgroundColor = rarityMeta.cardFill;
    this.root.style.borderColor = rarityMeta.cardBorder;

    this.iconSlot.replaceChildren(createPetalIconSvg(petalId, 34, rarity));
    this.nameEl.textContent = def.name;
    this.rarityEl.textContent = rarityMeta.label;
    this.rarityEl.style.color = rarityMeta.textColor;

    this.descriptionEl.textContent = def.description;
    this.damageValueEl.textContent = formatStatNumber(damage);
    this.cooldownValueEl.textContent = `${formatStatNumber(def.cooldown)}s`;
    this.dpsValueEl.textContent = formatStatNumber(dps);
    this.tipEl.textContent = `Tip: ${def.tip}`;
  }

  private updatePosition(clientX: number, clientY: number): void {
    const rect = this.root.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = clientX + CURSOR_OFFSET_X;
    let top = clientY + CURSOR_OFFSET_Y;

    // Flip to the left of the cursor if overflowing the right edge
    if (left + width + VIEWPORT_MARGIN > vw) {
      left = clientX - width - CURSOR_OFFSET_X;
    }
    // Flip above the cursor if overflowing the bottom edge (e.g. bottom petal bar)
    if (top + height + VIEWPORT_MARGIN > vh) {
      top = clientY - height - CURSOR_OFFSET_Y;
    }

    // Clamp cleanly inside viewport bounds
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - width - VIEWPORT_MARGIN));
    top = Math.max(VIEWPORT_MARGIN, Math.min(top, vh - height - VIEWPORT_MARGIN));

    this.root.style.left = `${Math.round(left)}px`;
    this.root.style.top = `${Math.round(top)}px`;
  }
}
