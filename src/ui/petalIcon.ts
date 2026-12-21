import type { EnemyDefinition } from '../data/enemies';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';

const SVG_NS = 'http://www.w3.org/2000/svg';

function numberToHexCss(num: number): string {
  return `#${(num & 0xffffff).toString(16).padStart(6, '0')}`;
}

/**
 * Creates a crisp SVG icon for a petal card or HUD slot.
 */
export function createPetalIconSvg(petalId: PetalTypeId, sizePx = 38): SVGSVGElement {
  const def = PETAL_DEFINITIONS[petalId];

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('petal-icon-svg');

  // Outer dark outline ring + inner colored ball
  const outer = document.createElementNS(SVG_NS, 'circle');
  outer.setAttribute('cx', '32');
  outer.setAttribute('cy', '32');
  outer.setAttribute('r', '22');
  outer.setAttribute('fill', def.outlineCss);

  const inner = document.createElementNS(SVG_NS, 'circle');
  inner.setAttribute('cx', '32');
  inner.setAttribute('cy', '32');
  inner.setAttribute('r', '15.5');
  inner.setAttribute('fill', def.fillCss);

  svg.append(outer, inner);
  return svg;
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

/** Creates a miniature top-down SVG icon matching an enemy's body, mandibles, and optional abdomen. */
export function createEnemyIconSvg(
  enemy: EnemyDefinition,
  sizePx = 34,
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('aria-hidden', 'true');

  const bodyCss = numberToHexCss(enemy.bodyColor);
  const outlineCss = numberToHexCss(enemy.outlineColor);
  const mandibleCss = numberToHexCss(enemy.mandibleColor);

  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('transform', 'translate(32 32) rotate(-28)');

  const r = enemy.abdomen ? 12.5 : 15.5;
  const outlineRatio =
    enemy.radius > 0 ? Math.min(0.42, enemy.outlineWidth / enemy.radius) : 0.28;
  const innerR = Math.max(r * (1 - outlineRatio), 2);
  const frontX = enemy.abdomen ? r * 0.25 : 0;

  // Mandibles
  const m1 = document.createElementNS(SVG_NS, 'line');
  m1.setAttribute('x1', String(frontX + r * 0.45));
  m1.setAttribute('y1', String(-r * 0.34));
  m1.setAttribute('x2', String(frontX + r * 1.24));
  m1.setAttribute('y2', String(-r * 0.25));
  m1.setAttribute('stroke', mandibleCss);
  m1.setAttribute('stroke-width', String(r * 0.34));
  m1.setAttribute('stroke-linecap', 'round');

  const m2 = document.createElementNS(SVG_NS, 'line');
  m2.setAttribute('x1', String(frontX + r * 0.45));
  m2.setAttribute('y1', String(r * 0.34));
  m2.setAttribute('x2', String(frontX + r * 1.24));
  m2.setAttribute('y2', String(r * 0.25));
  m2.setAttribute('stroke', mandibleCss);
  m2.setAttribute('stroke-width', String(r * 0.34));
  m2.setAttribute('stroke-linecap', 'round');

  g.append(m1, m2);

  // Optional rear abdomen
  if (enemy.abdomen) {
    const abR = Math.min(18, r * enemy.abdomen.radiusFactor);
    const abInnerR = Math.max(abR * (1 - outlineRatio * 0.85), 2);
    const abX = frontX - r * Math.min(1.35, enemy.abdomen.offsetFactor);

    const abOuter = document.createElementNS(SVG_NS, 'circle');
    abOuter.setAttribute('cx', String(abX));
    abOuter.setAttribute('cy', '0');
    abOuter.setAttribute('r', String(abR));
    abOuter.setAttribute('fill', outlineCss);

    const abInner = document.createElementNS(SVG_NS, 'circle');
    abInner.setAttribute('cx', String(abX));
    abInner.setAttribute('cy', '0');
    abInner.setAttribute('r', String(abInnerR));
    abInner.setAttribute('fill', bodyCss);

    g.append(abOuter, abInner);
  }

  // Main body
  const mainOuter = document.createElementNS(SVG_NS, 'circle');
  mainOuter.setAttribute('cx', String(frontX));
  mainOuter.setAttribute('cy', '0');
  mainOuter.setAttribute('r', String(r));
  mainOuter.setAttribute('fill', outlineCss);

  const mainInner = document.createElementNS(SVG_NS, 'circle');
  mainInner.setAttribute('cx', String(frontX));
  mainInner.setAttribute('cy', '0');
  mainInner.setAttribute('r', String(innerR));
  mainInner.setAttribute('fill', bodyCss);

  g.append(mainOuter, mainInner);
  svg.appendChild(g);
  return svg;
}
