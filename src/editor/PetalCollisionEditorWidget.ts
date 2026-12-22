import type { EditablePetalConfig, PetalCollisionBox, PetalTypeId } from '../data/petals';
import { getPetalSpriteUrl } from '../rendering/petalSprites';

const CANVAS_CSS_SIZE = 256;
const MIN_DRAG_PIXELS = 4;
const MIN_BOX_WORLD_SIZE = 0.04;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

const imageCache = new Map<string, HTMLImageElement>();

function getOrLoadImage(url: string, onLoad: () => void): HTMLImageElement {
  let img = imageCache.get(url);
  if (!img) {
    img = new Image();
    imageCache.set(url, img);
    img.src = url;
  }
  if (!img.complete) {
    img.addEventListener('load', onLoad, { once: true });
  }
  return img;
}

export interface PetalCollisionEditorOptions {
  petalId: PetalTypeId;
  petal: EditablePetalConfig;
  onChange: (nextBox: PetalCollisionBox) => void;
}

/**
 * Interactive canvas widget in Creative Mode allowing the user to click and drag
 * a rectangular collision box around a petal, with live visual preview and numeric readouts.
 */
export class PetalCollisionEditorWidget {
  public readonly element: HTMLDivElement;

  private readonly petalId: PetalTypeId;
  private petal: EditablePetalConfig;
  private readonly onChange: (nextBox: PetalCollisionBox) => void;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly statusEl: HTMLDivElement;
  private readonly inputOffsetX: HTMLInputElement;
  private readonly inputOffsetY: HTMLInputElement;
  private readonly inputWidth: HTMLInputElement;
  private readonly inputHeight: HTMLInputElement;

  private worldHalfExtent = 1.2;
  private dragging = false;
  private dragStartWorld = { x: 0, y: 0 };
  private dragCurrentWorld = { x: 0, y: 0 };
  private dragStartPx = { x: 0, y: 0 };
  private dragCurrentPx = { x: 0, y: 0 };
  private destroyed = false;

  constructor(options: PetalCollisionEditorOptions) {
    this.petalId = options.petalId;
    this.petal = options.petal;
    this.onChange = options.onChange;

    this.element = document.createElement('div');
    this.element.className = 'petal-hitbox-editor';

    const hint = document.createElement('div');
    hint.className = 'petal-hitbox-hint outlined-text';
    hint.textContent =
      'Click and drag on the canvas to draw the collision rectangle around the petal.';

    const workspace = document.createElement('div');
    workspace.className = 'petal-hitbox-workspace';

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'petal-hitbox-canvas-wrap';

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'petal-hitbox-canvas';
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(CANVAS_CSS_SIZE * dpr);
    this.canvas.height = Math.round(CANVAS_CSS_SIZE * dpr);
    this.canvas.style.width = `${CANVAS_CSS_SIZE}px`;
    this.canvas.style.height = `${CANVAS_CSS_SIZE}px`;
    this.ctx = this.canvas.getContext('2d');
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    canvasWrap.appendChild(this.canvas);

    // Side controls: numeric readouts + Reset button
    const controls = document.createElement('div');
    controls.className = 'petal-hitbox-controls';

    const fieldsGrid = document.createElement('div');
    fieldsGrid.className = 'petal-hitbox-fields';

    const offsetXField = this.buildNumericControl('Offset X', 'wu', (val) => {
      this.commitBox({ ...this.petal.collisionBox, offsetX: round3(val) });
    });
    this.inputOffsetX = offsetXField.input;

    const offsetYField = this.buildNumericControl('Offset Y', 'wu', (val) => {
      this.commitBox({ ...this.petal.collisionBox, offsetY: round3(val) });
    });
    this.inputOffsetY = offsetYField.input;

    const widthField = this.buildNumericControl('Width', 'wu', (val) => {
      this.commitBox({
        ...this.petal.collisionBox,
        width: round3(Math.max(MIN_BOX_WORLD_SIZE, val)),
      });
    }, MIN_BOX_WORLD_SIZE);
    this.inputWidth = widthField.input;

    const heightField = this.buildNumericControl('Height', 'wu', (val) => {
      this.commitBox({
        ...this.petal.collisionBox,
        height: round3(Math.max(MIN_BOX_WORLD_SIZE, val)),
      });
    }, MIN_BOX_WORLD_SIZE);
    this.inputHeight = heightField.input;

    fieldsGrid.append(
      offsetXField.row,
      offsetYField.row,
      widthField.row,
      heightField.row,
    );

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'petal-hitbox-status outlined-text';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'editor-btn editor-btn-secondary petal-hitbox-reset-btn outlined-text';
    resetBtn.textContent = 'Reset Box';
    resetBtn.addEventListener('click', () => {
      const spriteUrl = getPetalSpriteUrl(this.petalId);
      const nextBox: PetalCollisionBox = spriteUrl
        ? {
            offsetX: 0,
            offsetY: 0,
            width: round3(Math.max(MIN_BOX_WORLD_SIZE, this.petal.size * 0.24)),
            height: round3(Math.max(MIN_BOX_WORLD_SIZE, this.petal.size * 0.5)),
          }
        : {
            offsetX: 0,
            offsetY: 0,
            width: round3(Math.max(MIN_BOX_WORLD_SIZE, this.petal.size)),
            height: round3(Math.max(MIN_BOX_WORLD_SIZE, this.petal.size)),
          };
      this.commitBox(nextBox);
    });

    controls.append(fieldsGrid, this.statusEl, resetBtn);
    workspace.append(canvasWrap, controls);
    this.element.append(hint, workspace);

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);

    this.recomputeScale();
    this.syncInputs();
    this.render();
  }

  public updatePetal(petal: EditablePetalConfig): void {
    this.petal = petal;
    if (!this.dragging) {
      this.recomputeScale();
    }
    this.syncInputs();
    this.render();
  }

  public destroy(): void {
    this.destroyed = true;
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
  }

  private buildNumericControl(
    label: string,
    suffix: string,
    onCommit: (val: number) => void,
    min = -5,
  ): { row: HTMLDivElement; input: HTMLInputElement } {
    const row = document.createElement('div');
    row.className = 'editor-field';

    const labelEl = document.createElement('label');
    labelEl.className = 'editor-field-label outlined-text';
    labelEl.textContent = `${label} (${suffix})`;

    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'editor-input editor-number-input';
    input.step = '0.01';
    input.min = String(min);
    input.max = '6';
    input.addEventListener('change', () => {
      const parsed = Number(input.value);
      if (Number.isFinite(parsed)) {
        onCommit(parsed);
      } else {
        this.syncInputs();
      }
    });

    row.append(labelEl, input);
    return { row, input };
  }

  private commitBox(nextBox: PetalCollisionBox): void {
    this.petal = {
      ...this.petal,
      collisionBox: nextBox,
    };
    this.onChange(nextBox);
    this.recomputeScale();
    this.syncInputs();
    this.render();
  }

  private recomputeScale(): void {
    const box = this.petal.collisionBox;
    const maxBoxX = Math.abs(box.offsetX) + box.width * 0.5;
    const maxBoxY = Math.abs(box.offsetY) + box.height * 0.5;
    const visualHalf = Math.max(this.petal.size * 0.5, this.petal.radius);
    const maxRadius = Math.max(visualHalf, maxBoxX, maxBoxY, 0.35);
    this.worldHalfExtent = maxRadius * 1.25;
  }

  private getPixelsPerWorldUnit(): number {
    return (CANVAS_CSS_SIZE * 0.5) / this.worldHalfExtent;
  }

  private canvasToWorld(px: number, py: number): { x: number; y: number } {
    const half = CANVAS_CSS_SIZE * 0.5;
    const ppu = this.getPixelsPerWorldUnit();
    return {
      x: (px - half) / ppu,
      y: (py - half) / ppu,
    };
  }

  private worldToCanvas(wx: number, wy: number): { x: number; y: number } {
    const half = CANVAS_CSS_SIZE * 0.5;
    const ppu = this.getPixelsPerWorldUnit();
    return {
      x: half + wx * ppu,
      y: half + wy * ppu,
    };
  }

  private getCanvasPoint(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(CANVAS_CSS_SIZE, e.clientX - rect.left));
    const y = Math.max(0, Math.min(CANVAS_CSS_SIZE, e.clientY - rect.top));
    return { x, y };
  }

  private getActivePreviewBox(): PetalCollisionBox {
    if (!this.dragging) {
      return this.petal.collisionBox;
    }
    const minX = Math.min(this.dragStartWorld.x, this.dragCurrentWorld.x);
    const maxX = Math.max(this.dragStartWorld.x, this.dragCurrentWorld.x);
    const minY = Math.min(this.dragStartWorld.y, this.dragCurrentWorld.y);
    const maxY = Math.max(this.dragStartWorld.y, this.dragCurrentWorld.y);
    return {
      offsetX: round3((minX + maxX) * 0.5),
      offsetY: round3((minY + maxY) * 0.5),
      width: round3(Math.max(MIN_BOX_WORLD_SIZE, maxX - minX)),
      height: round3(Math.max(MIN_BOX_WORLD_SIZE, maxY - minY)),
    };
  }

  private syncInputs(): void {
    const box = this.getActivePreviewBox();
    this.inputOffsetX.value = String(round3(box.offsetX));
    this.inputOffsetY.value = String(round3(box.offsetY));
    this.inputWidth.value = String(round3(box.width));
    this.inputHeight.value = String(round3(box.height));

    this.statusEl.textContent = this.dragging
      ? `Drawing: ${box.width.toFixed(2)} × ${box.height.toFixed(2)} wu`
      : `Saved: ${box.width.toFixed(2)} × ${box.height.toFixed(2)} wu`;
  }

  private render(): void {
    if (this.destroyed || !this.ctx) {
      return;
    }
    const ctx = this.ctx;
    const size = CANVAS_CSS_SIZE;
    const half = size * 0.5;
    const ppu = this.getPixelsPerWorldUnit();

    // Meadow background
    ctx.fillStyle = '#1ea761';
    ctx.fillRect(0, 0, size, size);

    // Subtle world-unit grid
    const gridStepWorld =
      this.worldHalfExtent > 1.8 ? 0.5 : this.worldHalfExtent > 0.8 ? 0.25 : 0.1;
    const gridStepPx = gridStepWorld * ppu;
    ctx.strokeStyle = 'rgba(21, 139, 78, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = half; x <= size; x += gridStepPx) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
    }
    for (let x = half - gridStepPx; x >= 0; x -= gridStepPx) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
    }
    for (let y = half; y <= size; y += gridStepPx) {
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
    }
    for (let y = half - gridStepPx; y >= 0; y -= gridStepPx) {
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
    }
    ctx.stroke();

    // Center crosshair (petal origin 0, 0)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(half, 0);
    ctx.lineTo(half, size);
    ctx.moveTo(0, half);
    ctx.lineTo(size, half);
    ctx.stroke();

    // Draw the petal visual centered at (0, 0)
    const spriteUrl = getPetalSpriteUrl(this.petalId);
    if (spriteUrl) {
      const img = getOrLoadImage(spriteUrl, () => {
        if (!this.destroyed) {
          this.render();
        }
      });
      if (img.complete && img.naturalWidth > 0) {
        const drawDim = this.petal.size * ppu;
        const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        const drawW = aspect >= 1 ? drawDim : drawDim * aspect;
        const drawH = aspect >= 1 ? drawDim / aspect : drawDim;
        ctx.save();
        ctx.translate(half, half);
        ctx.rotate((this.petal.rotation * Math.PI) / 180);
        ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
        ctx.restore();
      }
    } else {
      const visualR = this.petal.size * 0.5 * ppu;
      const innerR = Math.max(1, visualR - this.petal.outlineWidth * ppu);
      ctx.beginPath();
      ctx.arc(half, half, visualR, 0, Math.PI * 2);
      ctx.fillStyle = this.petal.outlineColor;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(half, half, innerR, 0, Math.PI * 2);
      ctx.fillStyle = this.petal.fillColor;
      ctx.fill();
    }

    // Draw saved collision box (dimmed while actively drawing a new one)
    this.drawBoxRect(
      ctx,
      this.petal.collisionBox,
      this.dragging ? 'rgba(56, 242, 255, 0.08)' : 'rgba(56, 242, 255, 0.22)',
      this.dragging ? 'rgba(56, 242, 255, 0.45)' : '#38f2ff',
      false,
    );

    // Draw active drag preview rectangle
    if (this.dragging) {
      const preview = this.getActivePreviewBox();
      this.drawBoxRect(
        ctx,
        preview,
        'rgba(245, 220, 82, 0.24)',
        '#f5dc52',
        true,
      );
    }

    // Center dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(half, half, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawBoxRect(
    ctx: CanvasRenderingContext2D,
    box: PetalCollisionBox,
    fillStyle: string,
    strokeStyle: string,
    dashed: boolean,
  ): void {
    const ppu = this.getPixelsPerWorldUnit();
    const topLeft = this.worldToCanvas(
      box.offsetX - box.width * 0.5,
      box.offsetY - box.height * 0.5,
    );
    const w = box.width * ppu;
    const h = box.height * ppu;

    ctx.save();
    ctx.fillStyle = fillStyle;
    ctx.fillRect(topLeft.x, topLeft.y, w, h);

    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 2;
    if (dashed) {
      ctx.setLineDash([5, 4]);
    }
    ctx.strokeRect(topLeft.x, topLeft.y, w, h);

    // Corner handles for crisp visual clarity
    ctx.setLineDash([]);
    ctx.fillStyle = strokeStyle;
    const handle = 3;
    ctx.fillRect(topLeft.x - handle, topLeft.y - handle, handle * 2, handle * 2);
    ctx.fillRect(topLeft.x + w - handle, topLeft.y - handle, handle * 2, handle * 2);
    ctx.fillRect(topLeft.x - handle, topLeft.y + h - handle, handle * 2, handle * 2);
    ctx.fillRect(
      topLeft.x + w - handle,
      topLeft.y + h - handle,
      handle * 2,
      handle * 2,
    );
    ctx.restore();
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) {
      return;
    }
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    const pt = this.getCanvasPoint(e);
    const world = this.canvasToWorld(pt.x, pt.y);
    this.dragging = true;
    this.dragStartPx = pt;
    this.dragCurrentPx = pt;
    this.dragStartWorld = world;
    this.dragCurrentWorld = world;
    this.syncInputs();
    this.render();
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (!this.dragging) {
      return;
    }
    e.preventDefault();
    const pt = this.getCanvasPoint(e);
    this.dragCurrentPx = pt;
    this.dragCurrentWorld = this.canvasToWorld(pt.x, pt.y);
    this.syncInputs();
    this.render();
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (!this.dragging) {
      return;
    }
    e.preventDefault();
    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }

    const pt = this.getCanvasPoint(e);
    this.dragCurrentPx = pt;
    this.dragCurrentWorld = this.canvasToWorld(pt.x, pt.y);

    const dxPx = Math.abs(this.dragCurrentPx.x - this.dragStartPx.x);
    const dyPx = Math.abs(this.dragCurrentPx.y - this.dragStartPx.y);
    const nextBox = this.getActivePreviewBox();

    this.dragging = false;
    if (dxPx >= MIN_DRAG_PIXELS || dyPx >= MIN_DRAG_PIXELS) {
      this.commitBox(nextBox);
    } else {
      this.syncInputs();
      this.render();
    }
  };

  private readonly handlePointerCancel = (e: PointerEvent): void => {
    if (!this.dragging) {
      return;
    }
    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }
    this.dragging = false;
    this.syncInputs();
    this.render();
  };
}
