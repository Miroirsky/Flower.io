import { configStore } from '../data/configStore';
import {
  encodeMapTilesRows,
  MAP_GRID_SIZE,
  MAP_TILES,
  MAP_TILE_SIZE,
  MAP_WORLD_SIZE,
  resolveCircleMapCollision,
  setLiveMapTile,
  TILE_BUSH,
  TILE_GRASS,
  TILE_ROCK,
  tileToWorldCenterX,
  tileToWorldCenterY,
  worldToTileX,
  worldToTileY,
  type MapTileType,
} from '../data/map';
import type { Player } from '../entities/Player';

const TILE_COLORS: Record<MapTileType, [number, number, number]> = {
  [TILE_GRASS]: [0x1e, 0xa7, 0x61], // #1ea761 normal meadow green
  [TILE_ROCK]: [0x8c, 0x64, 0x43], // #8c6443 rock brown
  [TILE_BUSH]: [0x11, 0x6c, 0x3a], // #116c3a dark bush green
};

const BRUSH_OPTIONS: readonly {
  readonly tile: MapTileType;
  readonly label: string;
  readonly swatch: string;
  readonly desc: string;
}[] = [
  {
    tile: TILE_ROCK,
    label: 'Rock',
    swatch: '#8c6443',
    desc: 'Solid walls + collisions',
  },
  {
    tile: TILE_BUSH,
    label: 'Bush',
    swatch: '#116c3a',
    desc: 'Dirt under, reveals around player',
  },
  {
    tile: TILE_GRASS,
    label: 'Grass',
    swatch: '#1ea761',
    desc: 'Normal tile (mobs spawn here)',
  },
];

const BRUSH_SIZES = [1, 2, 3, 5] as const;

export class MapEditorWidget {
  public readonly element: HTMLDivElement;

  private readonly player: Player;
  private readonly pixelCanvas: HTMLCanvasElement;
  private readonly pixelCtx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly overlayCtx: CanvasRenderingContext2D;
  private readonly statusText: HTMLDivElement;
  private readonly countsText: HTMLDivElement;
  private readonly brushButtons = new Map<MapTileType, HTMLButtonElement>();
  private readonly sizeButtons = new Map<number, HTMLButtonElement>();

  private activeBrush: MapTileType = TILE_ROCK;
  private brushSize = 1;
  private isPainting = false;
  private paintTile: MapTileType = TILE_ROCK;
  private lastTx = -1;
  private lastTy = -1;
  private hoverTx = -1;
  private hoverTy = -1;
  private strokeChanged = false;
  private rafId: number | null = null;
  private destroyed = false;

  constructor(player: Player) {
    this.player = player;

    this.element = document.createElement('div');
    this.element.className = 'map-editor-root';

    // Header info
    const infoBar = document.createElement('div');
    infoBar.className = 'map-editor-info outlined-text';
    infoBar.textContent = `${MAP_GRID_SIZE}×${MAP_GRID_SIZE} px • 1 px = ${MAP_TILE_SIZE}×${MAP_TILE_SIZE} units • Map: ${MAP_WORLD_SIZE}×${MAP_WORLD_SIZE} units`;

    // Brush selector row
    const brushRow = document.createElement('div');
    brushRow.className = 'map-editor-brush-row';

    for (const opt of BRUSH_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-editor-brush-btn outlined-text';
      btn.title = opt.desc;

      const swatch = document.createElement('span');
      swatch.className = 'map-editor-swatch';
      swatch.style.backgroundColor = opt.swatch;

      const label = document.createElement('span');
      label.textContent = opt.label;

      btn.append(swatch, label);
      btn.addEventListener('click', () => this.setActiveBrush(opt.tile));
      this.brushButtons.set(opt.tile, btn);
      brushRow.appendChild(btn);
    }

    // Brush size + Clear actions row
    const toolsRow = document.createElement('div');
    toolsRow.className = 'map-editor-tools-row';

    const sizeGroup = document.createElement('div');
    sizeGroup.className = 'map-editor-size-group';

    const sizeLabel = document.createElement('span');
    sizeLabel.className = 'map-editor-size-label outlined-text';
    sizeLabel.textContent = 'Size:';
    sizeGroup.appendChild(sizeLabel);

    for (const sz of BRUSH_SIZES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-editor-size-btn outlined-text';
      btn.textContent = `${sz}×${sz}`;
      btn.addEventListener('click', () => this.setBrushSize(sz));
      this.sizeButtons.set(sz, btn);
      sizeGroup.appendChild(btn);
    }

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'editor-btn editor-btn-sm editor-btn-danger outlined-text';
    clearBtn.textContent = 'Clear Map';
    clearBtn.addEventListener('click', this.handleClearClick);

    toolsRow.append(sizeGroup, clearBtn);

    // 64x64 pixel canvas + overlay wrapper
    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'map-editor-canvas-wrap';

    this.pixelCanvas = document.createElement('canvas');
    this.pixelCanvas.width = MAP_GRID_SIZE;
    this.pixelCanvas.height = MAP_GRID_SIZE;
    this.pixelCanvas.className = 'map-editor-pixel-canvas';

    const pixelCtx = this.pixelCanvas.getContext('2d');
    if (!pixelCtx) {
      throw new Error('Could not acquire 2D context for map editor pixel canvas.');
    }
    this.pixelCtx = pixelCtx;
    this.pixelCtx.imageSmoothingEnabled = false;
    this.imageData = this.pixelCtx.createImageData(MAP_GRID_SIZE, MAP_GRID_SIZE);

    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.width = MAP_GRID_SIZE * 4;
    this.overlayCanvas.height = MAP_GRID_SIZE * 4;
    this.overlayCanvas.className = 'map-editor-overlay-canvas';

    const overlayCtx = this.overlayCanvas.getContext('2d');
    if (!overlayCtx) {
      throw new Error('Could not acquire 2D context for map editor overlay canvas.');
    }
    this.overlayCtx = overlayCtx;

    canvasWrap.append(this.pixelCanvas, this.overlayCanvas);

    // Footer status + legend
    this.statusText = document.createElement('div');
    this.statusText.className = 'map-editor-status outlined-text';
    this.statusText.textContent =
      'Left-drag: paint • Right-drag: grass • Shift+click: teleport';

    this.countsText = document.createElement('div');
    this.countsText.className = 'map-editor-counts outlined-text';

    this.element.append(
      infoBar,
      brushRow,
      toolsRow,
      canvasWrap,
      this.statusText,
      this.countsText,
    );

    this.pixelCanvas.addEventListener('pointerdown', this.handlePointerDown);
    this.pixelCanvas.addEventListener('pointermove', this.handlePointerMove);
    this.pixelCanvas.addEventListener('pointerup', this.handlePointerUp);
    this.pixelCanvas.addEventListener('pointercancel', this.handlePointerUp);
    this.pixelCanvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.pixelCanvas.addEventListener('contextmenu', this.handleContextMenu);

    this.setActiveBrush(TILE_ROCK);
    this.setBrushSize(1);
    this.syncFromLiveMap();
    this.startOverlayLoop();
  }

  /** Re-renders the 64x64 pixel canvas from live MAP_TILES (e.g. after Discard/Reset/Import). */
  public syncFromLiveMap(): void {
    const data = this.imageData.data;
    let rockCount = 0;
    let bushCount = 0;
    let grassCount = 0;

    for (let i = 0; i < MAP_GRID_SIZE * MAP_GRID_SIZE; i++) {
      const tile = MAP_TILES[i] as MapTileType;
      if (tile === TILE_ROCK) rockCount++;
      else if (tile === TILE_BUSH) bushCount++;
      else grassCount++;

      const rgb = TILE_COLORS[tile] ?? TILE_COLORS[TILE_GRASS];
      const offset = i * 4;
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }

    this.pixelCtx.putImageData(this.imageData, 0, 0);
    this.countsText.textContent = `Grass: ${grassCount} • Rock: ${rockCount} • Bush: ${bushCount}`;
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.pixelCanvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.pixelCanvas.removeEventListener('pointermove', this.handlePointerMove);
    this.pixelCanvas.removeEventListener('pointerup', this.handlePointerUp);
    this.pixelCanvas.removeEventListener('pointercancel', this.handlePointerUp);
    this.pixelCanvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.pixelCanvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.element.remove();
  }

  private setActiveBrush(tile: MapTileType): void {
    this.activeBrush = tile;
    for (const [t, btn] of this.brushButtons.entries()) {
      btn.classList.toggle('is-active', t === tile);
    }
  }

  private setBrushSize(size: number): void {
    this.brushSize = size;
    for (const [sz, btn] of this.sizeButtons.entries()) {
      btn.classList.toggle('is-active', sz === size);
    }
  }

  private eventToTile(e: PointerEvent): { tx: number; ty: number } {
    const rect = this.pixelCanvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const ny = (e.clientY - rect.top) / Math.max(rect.height, 1);
    const tx = Math.max(0, Math.min(MAP_GRID_SIZE - 1, Math.floor(nx * MAP_GRID_SIZE)));
    const ty = Math.max(0, Math.min(MAP_GRID_SIZE - 1, Math.floor(ny * MAP_GRID_SIZE)));
    return { tx, ty };
  }

  private paintStamp(cx: number, cy: number, tile: MapTileType): void {
    const halfLow = Math.floor((this.brushSize - 1) / 2);
    const halfHigh = Math.ceil((this.brushSize - 1) / 2);

    for (let dy = -halfLow; dy <= halfHigh; dy++) {
      for (let dx = -halfLow; dx <= halfHigh; dx++) {
        if (setLiveMapTile(cx + dx, cy + dy, tile)) {
          this.strokeChanged = true;
        }
      }
    }
  }

  private paintLine(x0: number, y0: number, x1: number, y1: number, tile: MapTileType): void {
    let cx = x0;
    let cy = y0;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    for (;;) {
      this.paintStamp(cx, cy, tile);
      if (cx === x1 && cy === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        cx += sx;
      }
      if (e2 < dx) {
        err += dx;
        cy += sy;
      }
    }
  }

  private commitToDraft(): void {
    const rows = encodeMapTilesRows(MAP_TILES);
    configStore.updateDraft((draft) => {
      draft.map.tiles = rows;
    });
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();

    const { tx, ty } = this.eventToTile(e);
    this.hoverTx = tx;
    this.hoverTy = ty;

    // Shift+Click teleports the player to the clicked tile center for quick testing
    if (e.shiftKey && e.button === 0) {
      this.player.setPosition(tileToWorldCenterX(tx), tileToWorldCenterY(ty));
      resolveCircleMapCollision(this.player.position, this.player.radius);
      this.statusText.textContent = `Teleported to tile (${tx}, ${ty})`;
      return;
    }

    this.pixelCanvas.setPointerCapture(e.pointerId);
    this.isPainting = true;
    this.strokeChanged = false;
    this.paintTile = e.button === 2 ? TILE_GRASS : this.activeBrush;
    this.lastTx = tx;
    this.lastTy = ty;

    this.paintStamp(tx, ty, this.paintTile);
    if (this.strokeChanged) {
      this.syncFromLiveMap();
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    const { tx, ty } = this.eventToTile(e);
    this.hoverTx = tx;
    this.hoverTy = ty;

    const wx = Math.round(tileToWorldCenterX(tx));
    const wy = Math.round(tileToWorldCenterY(ty));
    this.statusText.textContent = `Tile (${tx}, ${ty}) • World (${wx}, ${wy}) • Shift+click: teleport`;

    if (!this.isPainting) return;
    e.preventDefault();

    this.paintLine(this.lastTx, this.lastTy, tx, ty, this.paintTile);
    this.lastTx = tx;
    this.lastTy = ty;
    if (this.strokeChanged) {
      this.syncFromLiveMap();
    }
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (!this.isPainting) return;
    this.isPainting = false;
    if (this.pixelCanvas.hasPointerCapture(e.pointerId)) {
      this.pixelCanvas.releasePointerCapture(e.pointerId);
    }
    if (this.strokeChanged) {
      this.strokeChanged = false;
      this.commitToDraft();
    }
  };

  private readonly handlePointerLeave = (): void => {
    this.hoverTx = -1;
    this.hoverTy = -1;
    if (!this.isPainting) {
      this.statusText.textContent =
        'Left-drag: paint • Right-drag: grass • Shift+click: teleport';
    }
  };

  private readonly handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly handleClearClick = (): void => {
    let anyChanged = false;
    for (let y = 0; y < MAP_GRID_SIZE; y++) {
      for (let x = 0; x < MAP_GRID_SIZE; x++) {
        if (setLiveMapTile(x, y, TILE_GRASS)) {
          anyChanged = true;
        }
      }
    }
    if (anyChanged) {
      this.syncFromLiveMap();
      this.commitToDraft();
    }
  };

  private startOverlayLoop(): void {
    const drawOverlay = (): void => {
      if (this.destroyed) return;
      this.renderOverlay();
      this.rafId = window.requestAnimationFrame(drawOverlay);
    };
    this.rafId = window.requestAnimationFrame(drawOverlay);
  }

  private renderOverlay(): void {
    const ctx = this.overlayCtx;
    const scale = 4; // 256 / 64
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);

    // Draw brush hover outline
    if (this.hoverTx >= 0 && this.hoverTy >= 0) {
      const halfLow = Math.floor((this.brushSize - 1) / 2);
      const x = (this.hoverTx - halfLow) * scale;
      const y = (this.hoverTy - halfLow) * scale;
      const w = this.brushSize * scale;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, w - 1);
    }

    // Draw live player position dot on the 64x64 minimap
    const ptx = worldToTileX(this.player.position.x);
    const pty = worldToTileY(this.player.position.y);
    const clampedX = Math.max(0, Math.min(MAP_GRID_SIZE - 1, ptx));
    const clampedY = Math.max(0, Math.min(MAP_GRID_SIZE - 1, pty));
    const px = (clampedX + 0.5) * scale;
    const py = (clampedY + 0.5) * scale;

    ctx.beginPath();
    ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe763';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#1e1e1e';
    ctx.stroke();
  }
}
