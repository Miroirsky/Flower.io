import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import { createPetalIconSvg } from '../ui/petalIcon';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Creates the white admin wrench/spark icon for the Creative Mode toggle button. */
export function createAdminIconSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '36');
  svg.setAttribute('height', '36');
  svg.setAttribute('aria-hidden', 'true');

  // Stylized wrench + sparkle representing Creative Mode / Admin Editor
  const wrench = document.createElementNS(SVG_NS, 'path');
  wrench.setAttribute(
    'd',
    'M47.6 10.6a13.2 13.2 0 0 0-16 15.8L13.8 44.2a5.5 5.5 0 1 0 7.8 7.8l17.8-17.8a13.2 13.2 0 0 0 15.8-16l-7.2 7.2-6.6-1.8-1.8-6.6 8-6.4z',
  );
  wrench.setAttribute('fill', '#ffffff');

  const spark = document.createElementNS(SVG_NS, 'path');
  spark.setAttribute(
    'd',
    'M16 10 L18.2 15.8 L24 18 L18.2 20.2 L16 26 L13.8 20.2 L8 18 L13.8 15.8 Z',
  );
  spark.setAttribute('fill', '#f5dc52');

  svg.append(wrench, spark);
  return svg;
}

/** Generates a clean snake_case identifier from a display name, ensuring uniqueness. */
export function generateUniqueId(baseName: string, existingIds: readonly string[]): string {
  const slug =
    baseName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'custom_item';

  const existing = new Set(existingIds);
  if (!existing.has(slug)) {
    return slug;
  }
  let suffix = 2;
  while (existing.has(`${slug}_${suffix}`)) {
    suffix++;
  }
  return `${slug}_${suffix}`;
}

export function createSectionTitle(text: string): HTMLHeadingElement {
  const el = document.createElement('h3');
  el.className = 'editor-section-title outlined-text';
  el.textContent = text;
  return el;
}

export function createTextField(options: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'editor-field';

  const labelEl = document.createElement('label');
  labelEl.className = 'editor-field-label outlined-text';
  labelEl.textContent = options.label;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'editor-input';
  input.value = options.value;
  if (options.placeholder) {
    input.placeholder = options.placeholder;
  }
  input.addEventListener('change', () => options.onChange(input.value));

  row.append(labelEl, input);
  return row;
}

export function createNumberField(options: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'editor-field';

  const labelEl = document.createElement('label');
  labelEl.className = 'editor-field-label outlined-text';
  labelEl.textContent = options.suffix
    ? `${options.label} (${options.suffix})`
    : options.label;

  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'editor-input editor-number-input';
  input.value = String(Math.round(options.value * 10000) / 10000);
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  input.step = String(options.step ?? 'any');

  const commit = (): void => {
    const parsed = Number(input.value);
    if (!Number.isFinite(parsed)) {
      return;
    }
    let clamped = parsed;
    if (options.min !== undefined) clamped = Math.max(options.min, clamped);
    if (options.max !== undefined) clamped = Math.min(options.max, clamped);
    options.onChange(clamped);
  };

  input.addEventListener('change', commit);
  row.append(labelEl, input);
  return row;
}

export function createColorField(options: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'editor-field';

  const labelEl = document.createElement('label');
  labelEl.className = 'editor-field-label outlined-text';
  labelEl.textContent = options.label;

  const wrap = document.createElement('div');
  wrap.className = 'editor-color-wrap';

  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'editor-color-picker';
  picker.value = /^#[0-9a-fA-F]{6}$/.test(options.value)
    ? options.value
    : '#ffffff';

  const hexText = document.createElement('input');
  hexText.type = 'text';
  hexText.className = 'editor-input editor-hex-input';
  hexText.value = picker.value;

  picker.addEventListener('input', () => {
    hexText.value = picker.value;
    options.onChange(picker.value);
  });

  hexText.addEventListener('change', () => {
    const val = hexText.value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(val)) {
      picker.value = val.toLowerCase();
      options.onChange(val.toLowerCase());
    } else {
      hexText.value = picker.value;
    }
  });

  wrap.append(picker, hexText);
  row.append(labelEl, wrap);
  return row;
}

export function createSelectField(options: {
  label: string;
  value: string;
  choices: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'editor-field';

  const labelEl = document.createElement('label');
  labelEl.className = 'editor-field-label outlined-text';
  labelEl.textContent = options.label;

  const select = document.createElement('select');
  select.className = 'editor-select';

  for (const choice of options.choices) {
    const opt = document.createElement('option');
    opt.value = choice.value;
    opt.textContent = choice.label;
    if (choice.value === options.value) {
      opt.selected = true;
    }
    select.appendChild(opt);
  }

  select.addEventListener('change', () => options.onChange(select.value));
  row.append(labelEl, select);
  return row;
}

export function createCheckboxField(options: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'editor-checkbox-field';

  const box = document.createElement('button');
  box.type = 'button';
  box.className = options.checked
    ? 'editor-checkbox is-checked'
    : 'editor-checkbox';
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-checked', String(options.checked));

  const labelEl = document.createElement('span');
  labelEl.className = 'editor-field-label outlined-text';
  labelEl.textContent = options.label;

  row.addEventListener('click', () => {
    options.onChange(!options.checked);
  });

  row.append(box, labelEl);
  return row;
}

/** Creates an authentic in-game petal card preview DOM element matching Inventory & Craft UI. */
export function createPetalCardPreview(
  petalId: PetalTypeId,
  rarity: Rarity,
  qty?: number,
): HTMLDivElement {
  const def = PETAL_DEFINITIONS[petalId];
  const rarityMeta = RARITY_META[rarity];

  const card = document.createElement('div');
  card.className = 'petal-card editor-card-preview';
  card.style.backgroundColor = rarityMeta?.cardFill ?? '#c8cdd4';
  card.style.borderColor = rarityMeta?.cardBorder ?? '#949ba4';

  const iconWrap = document.createElement('div');
  iconWrap.className = 'petal-card-icon';
  if (def) {
    iconWrap.appendChild(createPetalIconSvg(petalId, 36, rarity));
  }

  const nameEl = document.createElement('span');
  nameEl.className = 'petal-card-name outlined-text';
  nameEl.textContent = def?.name ?? petalId;

  card.append(iconWrap, nameEl);

  if (qty !== undefined && qty > 1) {
    const qtyBadge = document.createElement('span');
    qtyBadge.className = 'petal-card-qty outlined-text';
    qtyBadge.textContent = `x${qty}`;
    card.appendChild(qtyBadge);
  }

  return card;
}
