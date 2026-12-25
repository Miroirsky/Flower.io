import { getPrimaryDesignForEnemy, type EnemyDefinition } from '../data/enemies';
import type { EditableEnemyDesign } from '../data/enemyDesign';
import { getElementDescriptor } from '../data/enemyDesignRegistry';
import {
  PETAL_DEFINITIONS,
  type PetalIconTransform,
  type PetalTypeId,
} from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import {
  getPetalBackSpriteUrl,
  getPetalSpriteUrl,
} from '../rendering/petalSprites';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Creates a sprite-based icon for a petal card, HUD slot, tooltip, or drop list,
 * with the rarity-tinted PetalBack silhouette rendered behind the petal image.
 */
export function createPetalIconSvg(
  petalId: PetalTypeId,
  sizePx = 38,
  rarity?: Rarity,
  iconOverride?: Readonly<PetalIconTransform>,
): HTMLDivElement {
  const def = PETAL_DEFINITIONS[petalId];
  const icon: Readonly<PetalIconTransform> = iconOverride ??
    def?.icon ?? {
      size: 1.55,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
    };

  const frontUrl = getPetalSpriteUrl(petalId) ?? getPetalSpriteUrl('daisy');
  const backUrl = getPetalBackSpriteUrl(petalId) ?? getPetalBackSpriteUrl('daisy');
  const rarityMeta = rarity ? RARITY_META[rarity] : undefined;
  const backColor = rarityMeta?.cardBorder ?? '#c4c4c4';

  const wrapper = document.createElement('div');
  wrapper.className = 'petal-icon-sprite';
  wrapper.style.width = `${sizePx}px`;
  wrapper.style.height = `${sizePx}px`;
  wrapper.setAttribute('aria-hidden', 'true');

  const layer = document.createElement('div');
  layer.className = 'petal-icon-layer';
  const offsetXPct = icon.offsetX * 100;
  const offsetYPct = icon.offsetY * 100;
  layer.style.transform = `translate(calc(-50% + ${offsetXPct}%), calc(-50% + ${offsetYPct}%)) rotate(${icon.rotation}deg) scale(${icon.size})`;

  if (backUrl) {
    const backEl = document.createElement('span');
    backEl.className = 'petal-icon-back';
    backEl.style.backgroundColor = backColor;
    const maskValue = `url("${backUrl}")`;
    backEl.style.maskImage = maskValue;
    backEl.style.webkitMaskImage = maskValue;
    layer.appendChild(backEl);
  }

  if (frontUrl) {
    const img = document.createElement('img');
    img.className = 'petal-icon-front';
    img.src = frontUrl;
    img.alt = '';
    img.draggable = false;
    layer.appendChild(img);
  }

  wrapper.appendChild(layer);
  return wrapper;
}

/** Creates the white backpack/sack icon for the inventory toggle button. */
export function createBagIconSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '36');
  svg.setAttribute('height', '36');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M25 13c-1.5-2.5 1-5 3.5-4.5l3.5 1.8 3.5-1.8c2.5-.5 5 2 3.5 4.5l-2.6 4.6c8.2 3.5 13.6 13 13.6 22.8 0 7.6-5.2 12.6-18 12.6s-18-5-18-12.6c0-9.8 5.4-19.3 13.6-22.8L25 13z',
  );
  path.setAttribute('fill', '#ffffff');

  const tie = document.createElementNS(SVG_NS, 'rect');
  tie.setAttribute('x', '24');
  tie.setAttribute('y', '17');
  tie.setAttribute('width', '16');
  tie.setAttribute('height', '4.2');
  tie.setAttribute('rx', '2.1');
  tie.setAttribute('fill', 'var(--ui-toggle-btn-border, #4975a8)');

  svg.append(path, tie);
  return svg;
}

/** Creates the white 8-tooth gear icon for the settings toggle button. */
export function createGearIconSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '38');
  svg.setAttribute('height', '38');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M27.4 8h9.2l1.6 6.2c1.6.5 3.1 1.1 4.5 1.9l5.5-3.2 6.5 6.5-3.2 5.5c.8 1.4 1.4 2.9 1.9 4.5L59.6 31v9.2l-6.2 1.6c-.5 1.6-1.1 3.1-1.9 4.5l3.2 5.5-6.5 6.5-5.5-3.2c-1.4.8-2.9 1.4-4.5 1.9L36.6 63.2h-9.2l-1.6-6.2c-1.6-.5-3.1-1.1-4.5-1.9l-5.5 3.2-6.5-6.5 3.2-5.5c-.8-1.4-1.4-2.9-1.9-4.5L4.4 40.2V31l6.2-1.6c.5-1.6 1.1-3.1 1.9-4.5l-3.2-5.5 6.5-6.5 5.5 3.2c1.4-.8 2.9-1.4 4.5-1.9L27.4 8zM32 25.6a10 10 0 1 0 0 20 10 10 0 0 0 0-20z',
  );
  path.setAttribute('transform', 'translate(0 -3.6)');
  path.setAttribute('fill', '#ffffff');
  path.setAttribute('fill-rule', 'evenodd');

  svg.appendChild(path);
  return svg;
}

/** Creates the white 5-petal crafting icon for the craft toggle button. */
export function createCraftIconSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '38');
  svg.setAttribute('height', '38');
  svg.setAttribute('aria-hidden', 'true');

  // Subtle connecting ring linking the 5 crafting nodes
  const ring = document.createElementNS(SVG_NS, 'circle');
  ring.setAttribute('cx', '32');
  ring.setAttribute('cy', '33');
  ring.setAttribute('r', '18');
  ring.setAttribute('fill', 'none');
  ring.setAttribute('stroke', 'rgba(255, 255, 255, 0.55)');
  ring.setAttribute('stroke-width', '3.2');
  svg.appendChild(ring);

  // 5 petals arranged in a pentagon matching the 5 crafting slots
  for (let i = 0; i < 5; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const cx = 32 + Math.cos(angle) * 18.5;
    const cy = 33 + Math.sin(angle) * 18.5;
    const node = document.createElementNS(SVG_NS, 'circle');
    node.setAttribute('cx', cx.toFixed(2));
    node.setAttribute('cy', cy.toFixed(2));
    node.setAttribute('r', '6.4');
    node.setAttribute('fill', '#ffffff');
    svg.appendChild(node);
  }

  // Center 4-point sparkle representing the upgraded result
  const spark = document.createElementNS(SVG_NS, 'path');
  spark.setAttribute(
    'd',
    'M32 23.5 L34.6 30.4 L41.5 33 L34.6 35.6 L32 42.5 L29.4 35.6 L22.5 33 L29.4 30.4 Z',
  );
  spark.setAttribute('fill', '#ffffff');
  svg.appendChild(spark);

  return svg;
}

/** Creates a crisp white eighth-note pair icon for the music player toggle button. */
export function createMusicIconSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '36');
  svg.setAttribute('height', '36');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M24 14v27.2c-1.5-.8-3.3-1.2-5.2-1.2-5 0-8.8 3.2-8.8 7.5S13.8 55 18.8 55s8.8-3.2 8.8-7.5V24.5l22-5.2v17.9c-1.5-.8-3.3-1.2-5.2-1.2-5 0-8.8 3.2-8.8 7.5s3.8 7.5 8.8 7.5 8.8-3.2 8.8-7.5V10.5c0-1.9-1.8-3.2-3.6-2.8L26.4 11.2c-1.4.3-2.4 1.5-2.4 2.8z',
  );
  path.setAttribute('fill', '#ffffff');

  svg.appendChild(path);
  return svg;
}

/** Creates a crisp white two-players icon for the multiplayer toggle button. */
export function createMultiplayerIconSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '38');
  svg.setAttribute('height', '38');
  svg.setAttribute('aria-hidden', 'true');

  // Back/right player silhouette
  const headRight = document.createElementNS(SVG_NS, 'circle');
  headRight.setAttribute('cx', '43');
  headRight.setAttribute('cy', '22');
  headRight.setAttribute('r', '8.5');
  headRight.setAttribute('fill', 'rgba(255, 255, 255, 0.78)');

  const bodyRight = document.createElementNS(SVG_NS, 'path');
  bodyRight.setAttribute(
    'd',
    'M33 49c0-8.2 5.4-14 13-14 6.2 0 11 4.4 11 11.4V51H33v-2z',
  );
  bodyRight.setAttribute('fill', 'rgba(255, 255, 255, 0.78)');

  // Front/left primary player silhouette
  const headLeft = document.createElementNS(SVG_NS, 'circle');
  headLeft.setAttribute('cx', '24');
  headLeft.setAttribute('cy', '21');
  headLeft.setAttribute('r', '10');
  headLeft.setAttribute('fill', '#ffffff');

  const bodyLeft = document.createElementNS(SVG_NS, 'path');
  bodyLeft.setAttribute(
    'd',
    'M8 52c0-10.2 6.8-17 16-17s16 6.8 16 17v2H8v-2z',
  );
  bodyLeft.setAttribute('fill', '#ffffff');

  svg.append(headRight, bodyRight, headLeft, bodyLeft);
  return svg;
}

/** Creates a crisp miniature SVG preview for any reusable EnemyDesign. */
export function createEnemyDesignSvg(
  design: EditableEnemyDesign,
  sizePx = 36,
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('aria-hidden', 'true');

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of design.elements) {
    if (el.visible === false) continue;
    const b = getElementDescriptor(el.kind).getBounds(el);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    svg.setAttribute('viewBox', '-1 -1 2 2');
    const placeholder = document.createElementNS(SVG_NS, 'circle');
    placeholder.setAttribute('cx', '0');
    placeholder.setAttribute('cy', '0');
    placeholder.setAttribute('r', '0.5');
    placeholder.setAttribute('fill', '#6f7d8c');
    placeholder.setAttribute('stroke', '#3d4752');
    placeholder.setAttribute('stroke-width', '0.12');
    svg.appendChild(placeholder);
    return svg;
  }

  const w = Math.max(0.4, maxX - minX);
  const h = Math.max(0.4, maxY - minY);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const span = Math.max(w, h) * 1.24;
  svg.setAttribute(
    'viewBox',
    `${cx - span * 0.5} ${cy - span * 0.5} ${span} ${span}`,
  );

  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('transform', `rotate(-22 ${cx} ${cy})`);

  for (const el of design.elements) {
    if (el.visible === false) continue;
    getElementDescriptor(el.kind).appendSvg(g, el);
  }

  svg.appendChild(g);
  return svg;
}

/** Creates a miniature top-down SVG icon matching an enemy's primary design. */
export function createEnemyIconSvg(
  enemy: EnemyDefinition,
  sizePx = 34,
): SVGSVGElement {
  return createEnemyDesignSvg(getPrimaryDesignForEnemy(enemy), sizePx);
}
