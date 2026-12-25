// Extensible data model for reusable enemy designs (all positions and sizes in world units).

export type EnemyDesignId = string;

export type EnemyDesignLinkType = 'rigid' | 'flexible';

export interface BaseDesignElement {
  id: string;
  name: string;
  visible?: boolean;
  locked?: boolean;
}

/** Primary circular body ball (size defined by diameter in world units). */
export interface BallDesignElement extends BaseDesignElement {
  kind: 'ball';
  x: number;
  y: number;
  /** Diameter in world units (radius = diameter / 2). */
  diameter: number;
  fillColor: string;
  outlineColor: string;
  /** Outline thickness in world units. */
  outlineWidth: number;
}

/** Straight customizable stroke / line segment attached to the mob. */
export interface StrokeDesignElement extends BaseDesignElement {
  kind: 'stroke';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Stroke thickness in world units. */
  thickness: number;
  color: string;
  cap: 'round' | 'butt';
  /** Optional ball ID this element rigidly moves and rotates with (auto-resolved if omitted). */
  attachBallId?: string;
}

/** Classic eye element (inspired by Caterpillar / Worm eyes, with optional pupil & highlight). */
export interface EyeDesignElement extends BaseDesignElement {
  kind: 'eye';
  x: number;
  y: number;
  /** Outer eye diameter in world units. */
  diameter: number;
  color: string;
  pupilColor: string;
  /** Pupil diameter ratio relative to eye diameter [0..0.95]. 0 = solid round eye (classic Worm/Caterpillar). */
  pupilRatio: number;
  hasHighlight: boolean;
  attachBallId?: string;
}

/** Classic ant/mite mandible pincer element. */
export interface MandibleDesignElement extends BaseDesignElement {
  kind: 'mandible';
  /** Base anchor position in world units. */
  x: number;
  y: number;
  /** Length from base to tip in world units. */
  length: number;
  /** Stroke thickness in world units. */
  thickness: number;
  /** Direction angle in degrees (0 = +X forward). */
  angle: number;
  /** Curvature bend ratio [-1..1] (0 = straight rounded stroke like classic ant mandibles). */
  curve: number;
  color: string;
  attachBallId?: string;
}

/** Articulated insect/arachnid leg with optional walking animation. */
export interface LegDesignElement extends BaseDesignElement {
  kind: 'leg';
  x: number;
  y: number;
  /** Total reach length in world units. */
  length: number;
  /** Thickness in world units. */
  thickness: number;
  /** Direction angle in degrees. */
  angle: number;
  /** Knee bend offset ratio [-1..1]. */
  bend: number;
  color: string;
  /** When true, smoothly oscillates while the mob moves. */
  animateWalk: boolean;
  attachBallId?: string;
}

/** Curved insect antenna with optional rounded tip bulb. */
export interface AntennaDesignElement extends BaseDesignElement {
  kind: 'antenna';
  x: number;
  y: number;
  length: number;
  thickness: number;
  angle: number;
  curve: number;
  /** Optional bulb diameter at the tip (0 = no bulb). */
  tipDiameter: number;
  color: string;
  attachBallId?: string;
}

/** Pointed horn / stinger / spike with fill and outline. */
export interface SpikeDesignElement extends BaseDesignElement {
  kind: 'spike';
  x: number;
  y: number;
  length: number;
  baseWidth: number;
  angle: number;
  fillColor: string;
  outlineColor: string;
  outlineWidth: number;
  attachBallId?: string;
}

export type EnemyDesignElement =
  | BallDesignElement
  | StrokeDesignElement
  | EyeDesignElement
  | MandibleDesignElement
  | LegDesignElement
  | AntennaDesignElement
  | SpikeDesignElement;

export type EnemyDesignElementKind = EnemyDesignElement['kind'];

/** Structural link connecting two balls: rigid (move together) or flexible (follow chain). */
export interface EnemyDesignLink {
  id: string;
  fromBallId: string;
  toBallId: string;
  type: EnemyDesignLinkType;
}

/** Editable & serializable reusable enemy design (ordered bottom-to-top layers). */
export interface EditableEnemyDesign {
  name: string;
  /** ID of the ball designated as the head that pulls the rest of the mob. */
  headBallId: string | null;
  /** Layer-ordered elements (index 0 = bottom layer, last = top layer). */
  elements: EnemyDesignElement[];
  /** Structural solid/flexible links between ball elements. */
  links: EnemyDesignLink[];
}

export interface EnemyDesign extends EditableEnemyDesign {
  readonly id: EnemyDesignId;
}

export interface DesignBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toFinite(value: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

function toHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

function toNonEmpty(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

export function generateElementId(prefix = 'el'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
}

/** Creates a fresh starter design with a single head ball ready to customize. */
export function createStarterEnemyDesign(name = 'Nouveau design'): EditableEnemyDesign {
  const headId = generateElementId('ball');
  return {
    name,
    headBallId: headId,
    elements: [
      {
        id: headId,
        kind: 'ball',
        name: 'Tête',
        x: 0,
        y: 0,
        diameter: 1.0,
        fillColor: '#6f7d8c',
        outlineColor: '#444e59',
        outlineWidth: 0.1,
      },
    ],
    links: [],
  };
}

/** Deep-clones an EditableEnemyDesign with fresh element/link IDs if requested. */
export function cloneEditableEnemyDesign(
  source: EditableEnemyDesign,
  newName?: string,
  regenerateIds = false,
): EditableEnemyDesign {
  const cloned = JSON.parse(JSON.stringify(source)) as EditableEnemyDesign;
  if (newName !== undefined) {
    cloned.name = newName;
  }
  if (!regenerateIds) {
    return cloned;
  }

  const idMap = new Map<string, string>();
  for (const el of cloned.elements) {
    const nextId = generateElementId(el.kind);
    idMap.set(el.id, nextId);
    el.id = nextId;
  }
  for (const el of cloned.elements) {
    if ('attachBallId' in el && el.attachBallId) {
      el.attachBallId = idMap.get(el.attachBallId);
    }
  }
  cloned.headBallId = cloned.headBallId ? (idMap.get(cloned.headBallId) ?? null) : null;
  for (const link of cloned.links) {
    link.id = generateElementId('link');
    link.fromBallId = idMap.get(link.fromBallId) ?? link.fromBallId;
    link.toBallId = idMap.get(link.toBallId) ?? link.toBallId;
  }
  return cloned;
}

/** Returns all BallDesignElement items in layer order. */
export function getDesignBalls(design: EditableEnemyDesign): BallDesignElement[] {
  const balls: BallDesignElement[] = [];
  for (let i = 0; i < design.elements.length; i++) {
    const el = design.elements[i];
    if (el.kind === 'ball') {
      balls.push(el);
    }
  }
  return balls;
}

/** Returns the effective head ball (explicit headBallId, or first ball as safe fallback). */
export function resolveHeadBall(design: EditableEnemyDesign): BallDesignElement | null {
  const balls = getDesignBalls(design);
  if (balls.length === 0) {
    return null;
  }
  if (design.headBallId) {
    const explicit = balls.find((b) => b.id === design.headBallId);
    if (explicit) {
      return explicit;
    }
  }
  return balls[0];
}

/** Returns the anchor point of a non-ball element used for nearest-ball auto-attachment. */
export function getElementAnchorPoint(el: EnemyDesignElement): { x: number; y: number } {
  if (el.kind === 'stroke') {
    return { x: (el.x1 + el.x2) * 0.5, y: (el.y1 + el.y2) * 0.5 };
  }
  return { x: el.x, y: el.y };
}

/** Finds the closest ball to a design-space point (returns null if no balls exist). */
export function findNearestBallId(
  design: EditableEnemyDesign,
  px: number,
  py: number,
): string | null {
  const balls = getDesignBalls(design);
  if (balls.length === 0) {
    return null;
  }
  let bestId = balls[0].id;
  let bestScore = Infinity;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    const dist = Math.hypot(px - b.x, py - b.y);
    // Prefer balls that contain the point, then closest surface distance
    const surfaceDist = dist - b.diameter * 0.5;
    if (surfaceDist < bestScore) {
      bestScore = surfaceDist;
      bestId = b.id;
    }
  }
  return bestId;
}

/** Resolves which ball a non-ball element moves & rotates with. */
export function resolveElementAttachBallId(
  design: EditableEnemyDesign,
  el: EnemyDesignElement,
): string | null {
  if (el.kind === 'ball') {
    return el.id;
  }
  const balls = getDesignBalls(design);
  if (balls.length === 0) {
    return null;
  }
  if (el.attachBallId && balls.some((b) => b.id === el.attachBallId)) {
    return el.attachBallId;
  }
  const anchor = getElementAnchorPoint(el);
  return findNearestBallId(design, anchor.x, anchor.y);
}

/** Computes the overall head-centered collision/visual bounding radius in world units. */
export function computeDesignBoundingRadius(design: EditableEnemyDesign): number {
  const head = resolveHeadBall(design);
  const originX = head ? head.x : 0;
  const originY = head ? head.y : 0;
  let maxReach = 0.45;

  for (const el of design.elements) {
    if (el.visible === false) continue;
    if (el.kind === 'ball') {
      const reach = Math.hypot(el.x - originX, el.y - originY) + el.diameter * 0.5;
      if (reach > maxReach) maxReach = reach;
    } else if (el.kind === 'stroke') {
      const r1 = Math.hypot(el.x1 - originX, el.y1 - originY) + el.thickness * 0.5;
      const r2 = Math.hypot(el.x2 - originX, el.y2 - originY) + el.thickness * 0.5;
      if (r1 > maxReach) maxReach = r1;
      if (r2 > maxReach) maxReach = r2;
    } else if (el.kind === 'eye') {
      const reach = Math.hypot(el.x - originX, el.y - originY) + el.diameter * 0.5;
      if (reach > maxReach) maxReach = reach;
    } else {
      const rad = (el.angle * Math.PI) / 180;
      const tx = el.x + Math.cos(rad) * el.length;
      const ty = el.y + Math.sin(rad) * el.length;
      const r1 = Math.hypot(el.x - originX, el.y - originY);
      const r2 = Math.hypot(tx - originX, ty - originY);
      const pad = 'thickness' in el ? el.thickness * 0.5 : el.baseWidth * 0.5;
      const reach = Math.max(r1, r2) + pad;
      if (reach > maxReach) maxReach = reach;
    }
  }

  return maxReach;
}

/** Computes the primary head radius (or fallback 0.45) in world units. */
export function computeDesignHeadRadius(design: EditableEnemyDesign | null | undefined): number {
  if (!design) return 0.45;
  const head = resolveHeadBall(design);
  return head ? Math.max(0.08, head.diameter * 0.5) : 0.45;
}

/** Sanitizes an untrusted JSON object into a valid EditableEnemyDesign. */
export function sanitizeEnemyDesign(
  raw: unknown,
  fallbackName = 'Design',
): EditableEnemyDesign {
  if (!isPlainObject(raw)) {
    return createStarterEnemyDesign(fallbackName);
  }

  const name = toNonEmpty(raw.name, fallbackName);
  const elements: EnemyDesignElement[] = [];
  const seenIds = new Set<string>();

  if (Array.isArray(raw.elements)) {
    for (let i = 0; i < raw.elements.length; i++) {
      const item = raw.elements[i];
      if (!isPlainObject(item) || typeof item.kind !== 'string') {
        continue;
      }
      let id = toNonEmpty(item.id, generateElementId(item.kind));
      while (seenIds.has(id)) {
        id = generateElementId(item.kind);
      }
      seenIds.add(id);

      const visible = item.visible === false ? false : undefined;
      const locked = item.locked === true ? true : undefined;
      const attachBallId =
        typeof item.attachBallId === 'string' && item.attachBallId.trim().length > 0
          ? item.attachBallId.trim()
          : undefined;

      switch (item.kind) {
        case 'ball':
          elements.push({
            id,
            kind: 'ball',
            name: toNonEmpty(item.name, `Boule ${elements.length + 1}`),
            x: toFinite(item.x, 0, -50, 50),
            y: toFinite(item.y, 0, -50, 50),
            diameter: toFinite(item.diameter, 1.0, 0.08, 20),
            fillColor: toHex(item.fillColor, '#6f7d8c'),
            outlineColor: toHex(item.outlineColor, '#444e59'),
            outlineWidth: toFinite(item.outlineWidth, 0.1, 0, 4),
            ...(visible === false ? { visible: false } : {}),
            ...(locked ? { locked: true } : {}),
          });
          break;

        case 'stroke':
          elements.push({
            id,
            kind: 'stroke',
            name: toNonEmpty(item.name, `Trait ${elements.length + 1}`),
            x1: toFinite(item.x1, 0, -50, 50),
            y1: toFinite(item.y1, 0, -50, 50),
            x2: toFinite(item.x2, 0.6, -50, 50),
            y2: toFinite(item.y2, 0, -50, 50),
            thickness: toFinite(item.thickness, 0.12, 0.01, 4),
            color: toHex(item.color, '#242424'),
            cap: item.cap === 'butt' ? 'butt' : 'round',
            ...(attachBallId ? { attachBallId } : {}),
            ...(visible === false ? { visible: false } : {}),
            ...(locked ? { locked: true } : {}),
          });
          break;

        case 'eye':
          elements.push({
            id,
            kind: 'eye',
            name: toNonEmpty(item.name, `Œil ${elements.length + 1}`),
            x: toFinite(item.x, 0.2, -50, 50),
            y: toFinite(item.y, -0.2, -50, 50),
            diameter: toFinite(item.diameter, 0.22, 0.02, 10),
            color: toHex(item.color, '#1e1e1e'),
            pupilColor: toHex(item.pupilColor, '#111111'),
            pupilRatio: toFinite(item.pupilRatio, 0, 0, 0.95),
            hasHighlight: item.hasHighlight === true,
            ...(attachBallId ? { attachBallId } : {}),
            ...(visible === false ? { visible: false } : {}),
            ...(locked ? { locked: true } : {}),
          });
          break;

        case 'mandible':
          elements.push({
            id,
            kind: 'mandible',
            name: toNonEmpty(item.name, `Mandibule ${elements.length + 1}`),
            x: toFinite(item.x, 0.25, -50, 50),
            y: toFinite(item.y, -0.18, -50, 50),
            length: toFinite(item.length, 0.42, 0.04, 12),
            thickness: toFinite(item.thickness, 0.14, 0.01, 4),
            angle: toFinite(item.angle, 8, -360, 360),
            curve: toFinite(item.curve, 0.15, -1, 1),
            color: toHex(item.color, '#242424'),
            ...(attachBallId ? { attachBallId } : {}),
            ...(visible === false ? { visible: false } : {}),
            ...(locked ? { locked: true } : {}),
          });
          break;

        case 'leg':
          elements.push({
            id,
            kind: 'leg',
            name: toNonEmpty(item.name, `Patte ${elements.length + 1}`),
            x: toFinite(item.x, 0, -50, 50),
            y: toFinite(item.y, 0.35, -50, 50),
            length: toFinite(item.length, 0.55, 0.05, 12),
            thickness: toFinite(item.thickness, 0.09, 0.01, 3),
            angle: toFinite(item.angle, 95, -360, 360),
            bend: toFinite(item.bend, 0.32, -1, 1),
            color: toHex(item.color, '#2a2a2a'),
            animateWalk: item.animateWalk !== false,
            ...(attachBallId ? { attachBallId } : {}),
            ...(visible === false ? { visible: false } : {}),
            ...(locked ? { locked: true } : {}),
          });
          break;

        case 'antenna':
          elements.push({
            id,
            kind: 'antenna',
            name: toNonEmpty(item.name, `Antenne ${elements.length + 1}`),
            x: toFinite(item.x, 0.3, -50, 50),
            y: toFinite(item.y, -0.18, -50, 50),
            length: toFinite(item.length, 0.55, 0.05, 12),
            thickness: toFinite(item.thickness, 0.06, 0.01, 2),
            angle: toFinite(item.angle, -24, -360, 360),
            curve: toFinite(item.curve, -0.28, -1, 1),
            tipDiameter: toFinite(item.tipDiameter, 0.11, 0, 3),
            color: toHex(item.color, '#2a2a2a'),
            ...(attachBallId ? { attachBallId } : {}),
            ...(visible === false ? { visible: false } : {}),
            ...(locked ? { locked: true } : {}),
          });
          break;

        case 'spike':
          elements.push({
            id,
            kind: 'spike',
            name: toNonEmpty(item.name, `Pique ${elements.length + 1}`),
            x: toFinite(item.x, 0.35, -50, 50),
            y: toFinite(item.y, 0, -50, 50),
            length: toFinite(item.length, 0.45, 0.04, 12),
            baseWidth: toFinite(item.baseWidth, 0.24, 0.02, 8),
            angle: toFinite(item.angle, 0, -360, 360),
            fillColor: toHex(item.fillColor, '#e0d3a8'),
            outlineColor: toHex(item.outlineColor, '#6b5c3b'),
            outlineWidth: toFinite(item.outlineWidth, 0.06, 0, 2),
            ...(attachBallId ? { attachBallId } : {}),
            ...(visible === false ? { visible: false } : {}),
            ...(locked ? { locked: true } : {}),
          });
          break;
      }
    }
  }

  const ballIds = new Set(
    elements.filter((e): e is BallDesignElement => e.kind === 'ball').map((b) => b.id),
  );

  // Clean invalid attachBallId references
  for (const el of elements) {
    if ('attachBallId' in el && el.attachBallId && !ballIds.has(el.attachBallId)) {
      delete el.attachBallId;
    }
  }

  const headBallId =
    typeof raw.headBallId === 'string' && ballIds.has(raw.headBallId)
      ? raw.headBallId
      : (elements.find((e) => e.kind === 'ball')?.id ?? null);

  const links: EnemyDesignLink[] = [];
  const linkPairKeys = new Set<string>();
  if (Array.isArray(raw.links)) {
    for (let i = 0; i < raw.links.length; i++) {
      const l = raw.links[i];
      if (!isPlainObject(l)) continue;
      if (typeof l.fromBallId !== 'string' || typeof l.toBallId !== 'string') continue;
      if (l.fromBallId === l.toBallId) continue;
      if (!ballIds.has(l.fromBallId) || !ballIds.has(l.toBallId)) continue;
      const pairKey =
        l.fromBallId < l.toBallId
          ? `${l.fromBallId}|${l.toBallId}`
          : `${l.toBallId}|${l.fromBallId}`;
      if (linkPairKeys.has(pairKey)) continue;
      linkPairKeys.add(pairKey);

      links.push({
        id: toNonEmpty(l.id, generateElementId('link')),
        fromBallId: l.fromBallId,
        toBallId: l.toBallId,
        type: l.type === 'flexible' ? 'flexible' : 'rigid',
      });
    }
  }

  return {
    name,
    headBallId,
    elements,
    links,
  };
}
