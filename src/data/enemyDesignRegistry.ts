import type { Graphics } from 'pixi.js';
import { hexToNumber } from '../utils/color';
import type {
  AntennaDesignElement,
  BallDesignElement,
  DesignBounds,
  EnemyDesignElement,
  EnemyDesignElementKind,
  EyeDesignElement,
  LegDesignElement,
  MandibleDesignElement,
  SpikeDesignElement,
  StrokeDesignElement,
} from './enemyDesign';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEG_TO_RAD = Math.PI / 180;

export interface ElementAnimationContext {
  /** Accumulated movement walk phase (radians). */
  readonly walkPhase: number;
  /** Normalized movement activity [0..1] (0 = stationary, 1 = moving). */
  readonly moveIntensity: number;
  /** Deterministic index of this element in the design (used to alternate leg phases). */
  readonly elementIndex: number;
}

export const STATIC_ANIM_CONTEXT: ElementAnimationContext = {
  walkPhase: 0,
  moveIntensity: 0,
  elementIndex: 0,
};

export interface ElementTransform2D {
  /** World/local position of the element's reference ball (or origin). */
  readonly originX: number;
  readonly originY: number;
  /** Rest position of the reference ball in design space. */
  readonly restX: number;
  readonly restY: number;
  /** World/local rotation of the reference ball in radians. */
  readonly angle: number;
  /** Scale multiplier (e.g. rarity size multiplier * pixels/geometry units per world unit). */
  readonly scale: number;
}

export interface ElementTypeDescriptor<T extends EnemyDesignElement = EnemyDesignElement> {
  readonly kind: T['kind'];
  readonly label: string;
  readonly shortLabel: string;
  readonly category: 'shape' | 'feature';
  readonly shortcut: string;
  readonly description: string;
  /** Primary swatch color for layer list badge. */
  getPrimaryColor(el: T): string;
  /** Hit test in design-space units. */
  hitTest(el: T, px: number, py: number, toleranceUnits: number): boolean;
  /** Bounding box in design-space units. */
  getBounds(el: T): DesignBounds;
  /** Translates element in-place in design-space units. */
  translate(el: T, dx: number, dy: number): void;
  /** Mirrors element across Y=0 horizontal axis (for symmetric mob parts!). */
  mirrorY(el: T): void;
  /** Draws the element onto a Canvas 2D context (already transformed to ball frame, scaled by `scale`). */
  drawCanvas2D(
    ctx: CanvasRenderingContext2D,
    el: T,
    scale: number,
    anim: ElementAnimationContext,
  ): void;
  /** Draws the element onto a PixiJS Graphics object in local ball frame scaled by `scale`. */
  drawPixi(
    g: Graphics,
    el: T,
    localOffsetX: number,
    localOffsetY: number,
    ballAngle: number,
    ballPosX: number,
    ballPosY: number,
    scale: number,
    anim: ElementAnimationContext,
  ): void;
  /** Appends SVG nodes into `parent` in design-space units (viewBox handles framing). */
  appendSvg(parent: SVGGElement, el: T): void;
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) {
    return Math.hypot(px - x1, py - y1);
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function transformPoint(
  localX: number,
  localY: number,
  ballAngle: number,
  ballPosX: number,
  ballPosY: number,
  scale: number,
): { x: number; y: number } {
  const c = Math.cos(ballAngle);
  const s = Math.sin(ballAngle);
  return {
    x: (ballPosX + localX * c - localY * s) * scale,
    y: (ballPosY + localX * s + localY * c) * scale,
  };
}

function getDirectionalTip(
  x: number,
  y: number,
  length: number,
  angleDeg: number,
): { x: number; y: number } {
  const rad = angleDeg * DEG_TO_RAD;
  return {
    x: x + Math.cos(rad) * length,
    y: y + Math.sin(rad) * length,
  };
}

function computeQuadraticMid(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bend: number,
): { cx: number; cy: number } {
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  return {
    cx: mx - dy * bend,
    cy: my + dx * bend,
  };
}

/** Computes a subtle organic swing angle (radians) for legs / antennae during movement. */
function computeWalkSwingRad(
  elY: number,
  anim: ElementAnimationContext,
  amplitudeRad: number,
): number {
  if (anim.moveIntensity <= 0.001) {
    return 0;
  }
  const sidePhase = elY >= 0 ? 0 : Math.PI;
  const indexPhase = (anim.elementIndex % 3) * 0.85;
  return Math.sin(anim.walkPhase + sidePhase + indexPhase) * amplitudeRad * anim.moveIntensity;
}

// ============================================================================
// Registered Element Type Descriptors (add new element kinds here!)
// ============================================================================

const BALL_DESCRIPTOR: ElementTypeDescriptor<BallDesignElement> = {
  kind: 'ball',
  label: 'Boule',
  shortLabel: 'Boule',
  category: 'shape',
  shortcut: 'B',
  description: 'Corps circulaire (clic centre → glisser diamètre en units)',
  getPrimaryColor: (el) => el.fillColor,
  hitTest: (el, px, py, tol) => Math.hypot(px - el.x, py - el.y) <= el.diameter * 0.5 + tol,
  getBounds: (el) => {
    const r = el.diameter * 0.5;
    return { minX: el.x - r, minY: el.y - r, maxX: el.x + r, maxY: el.y + r };
  },
  translate: (el, dx, dy) => {
    el.x += dx;
    el.y += dy;
  },
  mirrorY: (el) => {
    el.y = -el.y;
  },
  drawCanvas2D: (ctx, el, scale) => {
    const cx = el.x * scale;
    const cy = el.y * scale;
    const r = Math.max(0.02, el.diameter * 0.5) * scale;
    const outline = Math.max(0, el.outlineWidth) * scale;
    const innerR = Math.max(1, r - outline);

    if (outline > 0.25) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = el.outlineColor;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, outline > 0.25 ? innerR : r, 0, Math.PI * 2);
    ctx.fillStyle = el.fillColor;
    ctx.fill();
  },
  drawPixi: (g, el, _lx, _ly, _angle, ballPosX, ballPosY, scale) => {
    const cx = ballPosX * scale;
    const cy = ballPosY * scale;
    const r = Math.max(0.02, el.diameter * 0.5) * scale;
    const outline = Math.max(0, el.outlineWidth) * scale;
    const innerR = Math.max(1, r - outline);
    if (outline > 0.25) {
      g.circle(cx, cy, r).fill({ color: hexToNumber(el.outlineColor) });
      g.circle(cx, cy, innerR).fill({ color: hexToNumber(el.fillColor) });
    } else {
      g.circle(cx, cy, r).fill({ color: hexToNumber(el.fillColor) });
    }
  },
  appendSvg: (parent, el) => {
    const r = Math.max(0.02, el.diameter * 0.5);
    const outline = Math.max(0, Math.min(r * 0.9, el.outlineWidth));
    if (outline > 0.005) {
      const outer = document.createElementNS(SVG_NS, 'circle');
      outer.setAttribute('cx', String(el.x));
      outer.setAttribute('cy', String(el.y));
      outer.setAttribute('r', String(r));
      outer.setAttribute('fill', el.outlineColor);
      parent.appendChild(outer);
    }
    const inner = document.createElementNS(SVG_NS, 'circle');
    inner.setAttribute('cx', String(el.x));
    inner.setAttribute('cy', String(el.y));
    inner.setAttribute('r', String(Math.max(0.01, r - outline)));
    inner.setAttribute('fill', el.fillColor);
    parent.appendChild(inner);
  },
};

const STROKE_DESCRIPTOR: ElementTypeDescriptor<StrokeDesignElement> = {
  kind: 'stroke',
  label: 'Trait',
  shortLabel: 'Trait',
  category: 'shape',
  shortcut: 'T',
  description: 'Ligne droite personnalisable (épaisseur en units et couleur)',
  getPrimaryColor: (el) => el.color,
  hitTest: (el, px, py, tol) =>
    pointToSegmentDist(px, py, el.x1, el.y1, el.x2, el.y2) <= el.thickness * 0.5 + tol,
  getBounds: (el) => {
    const pad = el.thickness * 0.5;
    return {
      minX: Math.min(el.x1, el.x2) - pad,
      minY: Math.min(el.y1, el.y2) - pad,
      maxX: Math.max(el.x1, el.x2) + pad,
      maxY: Math.max(el.y1, el.y2) + pad,
    };
  },
  translate: (el, dx, dy) => {
    el.x1 += dx;
    el.y1 += dy;
    el.x2 += dx;
    el.y2 += dy;
  },
  mirrorY: (el) => {
    el.y1 = -el.y1;
    el.y2 = -el.y2;
  },
  drawCanvas2D: (ctx, el, scale) => {
    ctx.beginPath();
    ctx.moveTo(el.x1 * scale, el.y1 * scale);
    ctx.lineTo(el.x2 * scale, el.y2 * scale);
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(1, el.thickness * scale);
    ctx.lineCap = el.cap;
    ctx.stroke();
  },
  drawPixi: (g, el, restX, restY, ballAngle, ballPosX, ballPosY, scale) => {
    const p1 = transformPoint(el.x1 - restX, el.y1 - restY, ballAngle, ballPosX, ballPosY, scale);
    const p2 = transformPoint(el.x2 - restX, el.y2 - restY, ballAngle, ballPosX, ballPosY, scale);
    g.moveTo(p1.x, p1.y)
      .lineTo(p2.x, p2.y)
      .stroke({
        color: hexToNumber(el.color),
        width: Math.max(1, el.thickness * scale),
        cap: el.cap,
      });
  },
  appendSvg: (parent, el) => {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', String(el.x1));
    line.setAttribute('y1', String(el.y1));
    line.setAttribute('x2', String(el.x2));
    line.setAttribute('y2', String(el.y2));
    line.setAttribute('stroke', el.color);
    line.setAttribute('stroke-width', String(el.thickness));
    line.setAttribute('stroke-linecap', el.cap);
    parent.appendChild(line);
  },
};

const EYE_DESCRIPTOR: ElementTypeDescriptor<EyeDesignElement> = {
  kind: 'eye',
  label: 'Œil',
  shortLabel: 'Œil',
  category: 'feature',
  shortcut: 'E',
  description: 'Œil (style chenille/ver ou avec pupille et reflet)',
  getPrimaryColor: (el) => el.color,
  hitTest: (el, px, py, tol) => Math.hypot(px - el.x, py - el.y) <= el.diameter * 0.5 + tol,
  getBounds: (el) => {
    const r = el.diameter * 0.5;
    return { minX: el.x - r, minY: el.y - r, maxX: el.x + r, maxY: el.y + r };
  },
  translate: (el, dx, dy) => {
    el.x += dx;
    el.y += dy;
  },
  mirrorY: (el) => {
    el.y = -el.y;
  },
  drawCanvas2D: (ctx, el, scale) => {
    const cx = el.x * scale;
    const cy = el.y * scale;
    const r = Math.max(1, el.diameter * 0.5 * scale);

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = el.color;
    ctx.fill();

    if (el.pupilRatio > 0.02) {
      const pr = r * Math.min(0.95, el.pupilRatio);
      ctx.beginPath();
      ctx.arc(cx + r * 0.16, cy, pr, 0, Math.PI * 2);
      ctx.fillStyle = el.pupilColor;
      ctx.fill();
    }

    if (el.hasHighlight) {
      ctx.beginPath();
      ctx.arc(cx - r * 0.25, cy - r * 0.25, Math.max(1, r * 0.24), 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  },
  drawPixi: (g, el, restX, restY, ballAngle, ballPosX, ballPosY, scale) => {
    const p = transformPoint(el.x - restX, el.y - restY, ballAngle, ballPosX, ballPosY, scale);
    const r = Math.max(1, el.diameter * 0.5 * scale);
    g.circle(p.x, p.y, r).fill({ color: hexToNumber(el.color) });

    if (el.pupilRatio > 0.02) {
      const pr = r * Math.min(0.95, el.pupilRatio);
      const offsetX = Math.cos(ballAngle) * r * 0.16;
      const offsetY = Math.sin(ballAngle) * r * 0.16;
      g.circle(p.x + offsetX, p.y + offsetY, pr).fill({ color: hexToNumber(el.pupilColor) });
    }

    if (el.hasHighlight) {
      const h = transformPoint(
        el.x - restX - el.diameter * 0.12,
        el.y - restY - el.diameter * 0.12,
        ballAngle,
        ballPosX,
        ballPosY,
        scale,
      );
      g.circle(h.x, h.y, Math.max(1, r * 0.24)).fill({ color: 0xffffff });
    }
  },
  appendSvg: (parent, el) => {
    const r = Math.max(0.01, el.diameter * 0.5);
    const base = document.createElementNS(SVG_NS, 'circle');
    base.setAttribute('cx', String(el.x));
    base.setAttribute('cy', String(el.y));
    base.setAttribute('r', String(r));
    base.setAttribute('fill', el.color);
    parent.appendChild(base);

    if (el.pupilRatio > 0.02) {
      const pupil = document.createElementNS(SVG_NS, 'circle');
      pupil.setAttribute('cx', String(el.x + r * 0.16));
      pupil.setAttribute('cy', String(el.y));
      pupil.setAttribute('r', String(r * Math.min(0.95, el.pupilRatio)));
      pupil.setAttribute('fill', el.pupilColor);
      parent.appendChild(pupil);
    }

    if (el.hasHighlight) {
      const hl = document.createElementNS(SVG_NS, 'circle');
      hl.setAttribute('cx', String(el.x - r * 0.25));
      hl.setAttribute('cy', String(el.y - r * 0.25));
      hl.setAttribute('r', String(r * 0.24));
      hl.setAttribute('fill', '#ffffff');
      parent.appendChild(hl);
    }
  },
};

const MANDIBLE_DESCRIPTOR: ElementTypeDescriptor<MandibleDesignElement> = {
  kind: 'mandible',
  label: 'Mandibule',
  shortLabel: 'Mandibule',
  category: 'feature',
  shortcut: 'M',
  description: 'Pince / mandibule arrondie (style fourmi / acarien)',
  getPrimaryColor: (el) => el.color,
  hitTest: (el, px, py, tol) => {
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);
    const d1 = pointToSegmentDist(px, py, el.x, el.y, cx, cy);
    const d2 = pointToSegmentDist(px, py, cx, cy, tip.x, tip.y);
    return Math.min(d1, d2) <= el.thickness * 0.5 + tol;
  },
  getBounds: (el) => {
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);
    const pad = el.thickness * 0.5;
    return {
      minX: Math.min(el.x, tip.x, cx) - pad,
      minY: Math.min(el.y, tip.y, cy) - pad,
      maxX: Math.max(el.x, tip.x, cx) + pad,
      maxY: Math.max(el.y, tip.y, cy) + pad,
    };
  },
  translate: (el, dx, dy) => {
    el.x += dx;
    el.y += dy;
  },
  mirrorY: (el) => {
    el.y = -el.y;
    el.angle = -el.angle;
    el.curve = -el.curve;
  },
  drawCanvas2D: (ctx, el, scale, anim) => {
    const pinch =
      anim.moveIntensity > 0.001
        ? Math.sin(anim.walkPhase * 1.15) * 4.5 * anim.moveIntensity * (el.y >= 0 ? -1 : 1)
        : 0;
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle + pinch);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);

    ctx.beginPath();
    ctx.moveTo(el.x * scale, el.y * scale);
    ctx.quadraticCurveTo(cx * scale, cy * scale, tip.x * scale, tip.y * scale);
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(1, el.thickness * scale);
    ctx.lineCap = 'round';
    ctx.stroke();
  },
  drawPixi: (g, el, restX, restY, ballAngle, ballPosX, ballPosY, scale, anim) => {
    const pinch =
      anim.moveIntensity > 0.001
        ? Math.sin(anim.walkPhase * 1.15) * 4.5 * anim.moveIntensity * (el.y >= 0 ? -1 : 1)
        : 0;
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle + pinch);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);
    const p1 = transformPoint(el.x - restX, el.y - restY, ballAngle, ballPosX, ballPosY, scale);
    const pc = transformPoint(cx - restX, cy - restY, ballAngle, ballPosX, ballPosY, scale);
    const p2 = transformPoint(tip.x - restX, tip.y - restY, ballAngle, ballPosX, ballPosY, scale);

    g.moveTo(p1.x, p1.y)
      .quadraticCurveTo(pc.x, pc.y, p2.x, p2.y)
      .stroke({
        color: hexToNumber(el.color),
        width: Math.max(1, el.thickness * scale),
        cap: 'round',
      });
  },
  appendSvg: (parent, el) => {
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${el.x} ${el.y} Q ${cx} ${cy} ${tip.x} ${tip.y}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', el.color);
    path.setAttribute('stroke-width', String(el.thickness));
    path.setAttribute('stroke-linecap', 'round');
    parent.appendChild(path);
  },
};

function computeLegJoints(
  el: LegDesignElement,
  anim: ElementAnimationContext,
): { kneeX: number; kneeY: number; tipX: number; tipY: number } {
  const swingDeg = el.animateWalk
    ? (computeWalkSwingRad(el.y, anim, 0.28) * 180) / Math.PI
    : 0;
  const effAngle = el.angle + swingDeg;
  const tip = getDirectionalTip(el.x, el.y, el.length, effAngle);
  const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.bend * 0.42);
  return { kneeX: cx, kneeY: cy, tipX: tip.x, tipY: tip.y };
}

const LEG_DESCRIPTOR: ElementTypeDescriptor<LegDesignElement> = {
  kind: 'leg',
  label: 'Patte',
  shortLabel: 'Patte',
  category: 'feature',
  shortcut: 'P',
  description: 'Patte articulée avec animation de marche automatique',
  getPrimaryColor: (el) => el.color,
  hitTest: (el, px, py, tol) => {
    const { kneeX, kneeY, tipX, tipY } = computeLegJoints(el, STATIC_ANIM_CONTEXT);
    const d1 = pointToSegmentDist(px, py, el.x, el.y, kneeX, kneeY);
    const d2 = pointToSegmentDist(px, py, kneeX, kneeY, tipX, tipY);
    return Math.min(d1, d2) <= el.thickness * 0.5 + tol;
  },
  getBounds: (el) => {
    const { kneeX, kneeY, tipX, tipY } = computeLegJoints(el, STATIC_ANIM_CONTEXT);
    const pad = el.thickness * 0.5;
    return {
      minX: Math.min(el.x, kneeX, tipX) - pad,
      minY: Math.min(el.y, kneeY, tipY) - pad,
      maxX: Math.max(el.x, kneeX, tipX) + pad,
      maxY: Math.max(el.y, kneeY, tipY) + pad,
    };
  },
  translate: (el, dx, dy) => {
    el.x += dx;
    el.y += dy;
  },
  mirrorY: (el) => {
    el.y = -el.y;
    el.angle = -el.angle;
    el.bend = -el.bend;
  },
  drawCanvas2D: (ctx, el, scale, anim) => {
    const { kneeX, kneeY, tipX, tipY } = computeLegJoints(el, anim);
    ctx.beginPath();
    ctx.moveTo(el.x * scale, el.y * scale);
    ctx.lineTo(kneeX * scale, kneeY * scale);
    ctx.lineTo(tipX * scale, tipY * scale);
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(1, el.thickness * scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  },
  drawPixi: (g, el, restX, restY, ballAngle, ballPosX, ballPosY, scale, anim) => {
    const { kneeX, kneeY, tipX, tipY } = computeLegJoints(el, anim);
    const p1 = transformPoint(el.x - restX, el.y - restY, ballAngle, ballPosX, ballPosY, scale);
    const pk = transformPoint(kneeX - restX, kneeY - restY, ballAngle, ballPosX, ballPosY, scale);
    const p2 = transformPoint(tipX - restX, tipY - restY, ballAngle, ballPosX, ballPosY, scale);

    g.moveTo(p1.x, p1.y)
      .lineTo(pk.x, pk.y)
      .lineTo(p2.x, p2.y)
      .stroke({
        color: hexToNumber(el.color),
        width: Math.max(1, el.thickness * scale),
        cap: 'round',
        join: 'round',
      });
  },
  appendSvg: (parent, el) => {
    const { kneeX, kneeY, tipX, tipY } = computeLegJoints(el, STATIC_ANIM_CONTEXT);
    const poly = document.createElementNS(SVG_NS, 'polyline');
    poly.setAttribute('points', `${el.x},${el.y} ${kneeX},${kneeY} ${tipX},${tipY}`);
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', el.color);
    poly.setAttribute('stroke-width', String(el.thickness));
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');
    parent.appendChild(poly);
  },
};

const ANTENNA_DESCRIPTOR: ElementTypeDescriptor<AntennaDesignElement> = {
  kind: 'antenna',
  label: 'Antenne',
  shortLabel: 'Antenne',
  category: 'feature',
  shortcut: 'A',
  description: 'Antenne courbée avec embout arrondi optionnel',
  getPrimaryColor: (el) => el.color,
  hitTest: (el, px, py, tol) => {
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);
    const d1 = pointToSegmentDist(px, py, el.x, el.y, cx, cy);
    const d2 = pointToSegmentDist(px, py, cx, cy, tip.x, tip.y);
    const dTip = Math.hypot(px - tip.x, py - tip.y) - el.tipDiameter * 0.5;
    return Math.min(d1, d2) <= el.thickness * 0.5 + tol || dTip <= tol;
  },
  getBounds: (el) => {
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);
    const pad = Math.max(el.thickness * 0.5, el.tipDiameter * 0.5);
    return {
      minX: Math.min(el.x, tip.x, cx) - pad,
      minY: Math.min(el.y, tip.y, cy) - pad,
      maxX: Math.max(el.x, tip.x, cx) + pad,
      maxY: Math.max(el.y, tip.y, cy) + pad,
    };
  },
  translate: (el, dx, dy) => {
    el.x += dx;
    el.y += dy;
  },
  mirrorY: (el) => {
    el.y = -el.y;
    el.angle = -el.angle;
    el.curve = -el.curve;
  },
  drawCanvas2D: (ctx, el, scale, anim) => {
    const swayDeg =
      anim.moveIntensity > 0.001
        ? Math.sin(anim.walkPhase * 0.8 + anim.elementIndex) * 7 * anim.moveIntensity
        : 0;
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle + swayDeg);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);

    ctx.beginPath();
    ctx.moveTo(el.x * scale, el.y * scale);
    ctx.quadraticCurveTo(cx * scale, cy * scale, tip.x * scale, tip.y * scale);
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(1, el.thickness * scale);
    ctx.lineCap = 'round';
    ctx.stroke();

    if (el.tipDiameter > 0.01) {
      ctx.beginPath();
      ctx.arc(tip.x * scale, tip.y * scale, el.tipDiameter * 0.5 * scale, 0, Math.PI * 2);
      ctx.fillStyle = el.color;
      ctx.fill();
    }
  },
  drawPixi: (g, el, restX, restY, ballAngle, ballPosX, ballPosY, scale, anim) => {
    const swayDeg =
      anim.moveIntensity > 0.001
        ? Math.sin(anim.walkPhase * 0.8 + anim.elementIndex) * 7 * anim.moveIntensity
        : 0;
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle + swayDeg);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);
    const p1 = transformPoint(el.x - restX, el.y - restY, ballAngle, ballPosX, ballPosY, scale);
    const pc = transformPoint(cx - restX, cy - restY, ballAngle, ballPosX, ballPosY, scale);
    const p2 = transformPoint(tip.x - restX, tip.y - restY, ballAngle, ballPosX, ballPosY, scale);

    const colorNum = hexToNumber(el.color);
    g.moveTo(p1.x, p1.y)
      .quadraticCurveTo(pc.x, pc.y, p2.x, p2.y)
      .stroke({
        color: colorNum,
        width: Math.max(1, el.thickness * scale),
        cap: 'round',
      });

    if (el.tipDiameter > 0.01) {
      g.circle(p2.x, p2.y, el.tipDiameter * 0.5 * scale).fill({ color: colorNum });
    }
  },
  appendSvg: (parent, el) => {
    const tip = getDirectionalTip(el.x, el.y, el.length, el.angle);
    const { cx, cy } = computeQuadraticMid(el.x, el.y, tip.x, tip.y, el.curve * 0.45);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${el.x} ${el.y} Q ${cx} ${cy} ${tip.x} ${tip.y}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', el.color);
    path.setAttribute('stroke-width', String(el.thickness));
    path.setAttribute('stroke-linecap', 'round');
    parent.appendChild(path);

    if (el.tipDiameter > 0.01) {
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', String(tip.x));
      dot.setAttribute('cy', String(tip.y));
      dot.setAttribute('r', String(el.tipDiameter * 0.5));
      dot.setAttribute('fill', el.color);
      parent.appendChild(dot);
    }
  },
};

function computeSpikePoints(el: SpikeDesignElement): {
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  tipX: number;
  tipY: number;
} {
  const rad = el.angle * DEG_TO_RAD;
  const dirX = Math.cos(rad);
  const dirY = Math.sin(rad);
  const perpX = -dirY * (el.baseWidth * 0.5);
  const perpY = dirX * (el.baseWidth * 0.5);
  return {
    leftX: el.x + perpX,
    leftY: el.y + perpY,
    rightX: el.x - perpX,
    rightY: el.y - perpY,
    tipX: el.x + dirX * el.length,
    tipY: el.y + dirY * el.length,
  };
}

const SPIKE_DESCRIPTOR: ElementTypeDescriptor<SpikeDesignElement> = {
  kind: 'spike',
  label: 'Pique / Dard',
  shortLabel: 'Pique',
  category: 'feature',
  shortcut: 'K',
  description: 'Corne, épine ou dard triangulaire avec contour',
  getPrimaryColor: (el) => el.fillColor,
  hitTest: (el, px, py, tol) => {
    const pts = computeSpikePoints(el);
    const d1 = pointToSegmentDist(px, py, pts.leftX, pts.leftY, pts.tipX, pts.tipY);
    const d2 = pointToSegmentDist(px, py, pts.rightX, pts.rightY, pts.tipX, pts.tipY);
    const d3 = pointToSegmentDist(px, py, pts.leftX, pts.leftY, pts.rightX, pts.rightY);
    if (Math.min(d1, d2, d3) <= el.outlineWidth * 0.5 + tol) {
      return true;
    }
    // Barycentric inside-triangle check
    const v0x = pts.tipX - pts.leftX;
    const v0y = pts.tipY - pts.leftY;
    const v1x = pts.rightX - pts.leftX;
    const v1y = pts.rightY - pts.leftY;
    const v2x = px - pts.leftX;
    const v2y = py - pts.leftY;
    const dot00 = v0x * v0x + v0y * v0y;
    const dot01 = v0x * v1x + v0y * v1y;
    const dot02 = v0x * v2x + v0y * v2y;
    const dot11 = v1x * v1x + v1y * v1y;
    const dot12 = v1x * v2x + v1y * v2y;
    const denom = dot00 * dot11 - dot01 * dot01;
    if (Math.abs(denom) < 1e-8) return false;
    const inv = 1 / denom;
    const u = (dot11 * dot02 - dot01 * dot12) * inv;
    const v = (dot00 * dot12 - dot01 * dot02) * inv;
    return u >= 0 && v >= 0 && u + v <= 1;
  },
  getBounds: (el) => {
    const pts = computeSpikePoints(el);
    const pad = el.outlineWidth * 0.5;
    return {
      minX: Math.min(pts.leftX, pts.rightX, pts.tipX) - pad,
      minY: Math.min(pts.leftY, pts.rightY, pts.tipY) - pad,
      maxX: Math.max(pts.leftX, pts.rightX, pts.tipX) + pad,
      maxY: Math.max(pts.leftY, pts.rightY, pts.tipY) + pad,
    };
  },
  translate: (el, dx, dy) => {
    el.x += dx;
    el.y += dy;
  },
  mirrorY: (el) => {
    el.y = -el.y;
    el.angle = -el.angle;
  },
  drawCanvas2D: (ctx, el, scale) => {
    const pts = computeSpikePoints(el);
    ctx.beginPath();
    ctx.moveTo(pts.leftX * scale, pts.leftY * scale);
    ctx.lineTo(pts.tipX * scale, pts.tipY * scale);
    ctx.lineTo(pts.rightX * scale, pts.rightY * scale);
    ctx.closePath();
    ctx.fillStyle = el.fillColor;
    ctx.fill();
    if (el.outlineWidth > 0.005) {
      ctx.strokeStyle = el.outlineColor;
      ctx.lineWidth = Math.max(1, el.outlineWidth * scale);
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  },
  drawPixi: (g, el, restX, restY, ballAngle, ballPosX, ballPosY, scale) => {
    const pts = computeSpikePoints(el);
    const pl = transformPoint(pts.leftX - restX, pts.leftY - restY, ballAngle, ballPosX, ballPosY, scale);
    const pt = transformPoint(pts.tipX - restX, pts.tipY - restY, ballAngle, ballPosX, ballPosY, scale);
    const pr = transformPoint(pts.rightX - restX, pts.rightY - restY, ballAngle, ballPosX, ballPosY, scale);

    g.poly([pl.x, pl.y, pt.x, pt.y, pr.x, pr.y]).fill({ color: hexToNumber(el.fillColor) });
    if (el.outlineWidth > 0.005) {
      g.poly([pl.x, pl.y, pt.x, pt.y, pr.x, pr.y]).stroke({
        color: hexToNumber(el.outlineColor),
        width: Math.max(1, el.outlineWidth * scale),
        join: 'round',
      });
    }
  },
  appendSvg: (parent, el) => {
    const pts = computeSpikePoints(el);
    const poly = document.createElementNS(SVG_NS, 'polygon');
    poly.setAttribute(
      'points',
      `${pts.leftX},${pts.leftY} ${pts.tipX},${pts.tipY} ${pts.rightX},${pts.rightY}`,
    );
    poly.setAttribute('fill', el.fillColor);
    if (el.outlineWidth > 0.005) {
      poly.setAttribute('stroke', el.outlineColor);
      poly.setAttribute('stroke-width', String(el.outlineWidth));
      poly.setAttribute('stroke-linejoin', 'round');
    }
    parent.appendChild(poly);
  },
};

export const ELEMENT_REGISTRY: Record<
  EnemyDesignElementKind,
  ElementTypeDescriptor<any>
> = {
  ball: BALL_DESCRIPTOR,
  stroke: STROKE_DESCRIPTOR,
  eye: EYE_DESCRIPTOR,
  mandible: MANDIBLE_DESCRIPTOR,
  leg: LEG_DESCRIPTOR,
  antenna: ANTENNA_DESCRIPTOR,
  spike: SPIKE_DESCRIPTOR,
};

export const ELEMENT_DESCRIPTORS_ORDERED: readonly ElementTypeDescriptor<any>[] = [
  BALL_DESCRIPTOR,
  STROKE_DESCRIPTOR,
  EYE_DESCRIPTOR,
  MANDIBLE_DESCRIPTOR,
  LEG_DESCRIPTOR,
  ANTENNA_DESCRIPTOR,
  SPIKE_DESCRIPTOR,
];

export function getElementDescriptor(
  kind: EnemyDesignElementKind,
): ElementTypeDescriptor<any> {
  return ELEMENT_REGISTRY[kind];
}
