import { UI_MAP_TITLE, UI_MAP_TOGGLE_KEY } from '../../values/ui';
import {
  getMapTilesVersion,
  MAP_GRID_SIZE,
  MAP_HALF_WORLD_SIZE,
  MAP_TILES,
  MAP_WORLD_SIZE,
  TILE_BUSH,
  TILE_GRASS,
  TILE_ROCK,
  type MapTileType,
} from '../data/map';
import { clamp } from '../utils/math';

const TILE_COLORS: Record<MapTileType, readonly [number, number, number]> = {
  [TILE_GRASS]: [0x1e, 0xa7, 0x61], // #1ea761 normal meadow green
  [TILE_ROCK]: [0x8c, 0x64, 0x43], // #8c6443 rock brown
  [TILE_BUSH]: [0x11, 0x6c, 0x3a], // #116c3a dark bush green
};

const MARKER_CANVAS_SIZE = 512;

export class MapUI {
  private readonly mount: HTMLElement;
  private readonly container: HTMLElement;
  private readonly tileCanvas: HTMLCanvasElement;
  private readonly tileCtx: CanvasRenderingContext2D;
  private readonly tileImageData: ImageData;
  private readonly markerCanvas: HTMLCanvasElement;
  private readonly markerCtx: CanvasRenderingContext2D;

  private isOpen = false;
  private renderedMapVersion = -1;
  private lastPlayerX = 0;
  private lastPlayerY = 0;

  constructor(mount: HTMLElement) {
    this.mount = mount;

    this.container = document.createElement('section');
    this.container.className = 'map-overlay';
    this.container.setAttribute('aria-label', UI_MAP_TITLE);
    this.container.hidden = true;

    const frame = document.createElement('div');
    frame.className = 'map-overlay-frame';

    this.tileCanvas = document.createElement('canvas');
    this.tileCanvas.width = MAP_GRID_SIZE;
    this.tileCanvas.height = MAP_GRID_SIZE;
    this.tileCanvas.className = 'map-overlay-tile-canvas';

    const tileCtx = this.tileCanvas.getContext('2d');
    if (!tileCtx) {
      throw new Error('Could not acquire 2D context for map overlay tile canvas.');
    }
    this.tileCtx = tileCtx;
    this.tileCtx.imageSmoothingEnabled = false;
    this.tileImageData = this.tileCtx.createImageData(
      MAP_GRID_SIZE,
      MAP_GRID_SIZE,
    );

    this.markerCanvas = document.createElement('canvas');
    this.markerCanvas.width = MARKER_CANVAS_SIZE;
    this.markerCanvas.height = MARKER_CANVAS_SIZE;
    this.markerCanvas.className = 'map-overlay-marker-canvas';

    const markerCtx = this.markerCanvas.getContext('2d');
    if (!markerCtx) {
      throw new Error('Could not acquire 2D context for map overlay marker canvas.');
    }
    this.markerCtx = markerCtx;

    frame.append(this.tileCanvas, this.markerCanvas);
    this.container.appendChild(frame);
    this.mount.appendChild(this.container);

    window.addEventListener('keydown', this.handleKeyDown);
  }

  public isMapOpen(): boolean {
    return this.isOpen;
  }

  public open(): void {
    if (this.isOpen) {
      return;
    }
    this.isOpen = true;
    this.container.hidden = false;
    this.syncTilesIfNeeded();
    this.renderMarker(this.lastPlayerX, this.lastPlayerY);
  }

  public close(): void {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.container.hidden = true;
  }

  public toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  public update(playerX: number, playerY: number): void {
    this.lastPlayerX = playerX;
    this.lastPlayerY = playerY;

    if (!this.isOpen) {
      return;
    }

    this.syncTilesIfNeeded();
    this.renderMarker(playerX, playerY);
  }

  public refresh(): void {
    if (!this.isOpen) {
      return;
    }
    this.syncTilesIfNeeded();
    this.renderMarker(this.lastPlayerX, this.lastPlayerY);
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.container.remove();
  }

  private syncTilesIfNeeded(): void {
    const version = getMapTilesVersion();
    if (version === this.renderedMapVersion) {
      return;
    }

    const data = this.tileImageData.data;
    const total = MAP_GRID_SIZE * MAP_GRID_SIZE;
    for (let i = 0; i < total; i++) {
      const tile = MAP_TILES[i] as MapTileType;
      const rgb = TILE_COLORS[tile] ?? TILE_COLORS[TILE_GRASS];
      const offset = i * 4;
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }

    this.tileCtx.putImageData(this.tileImageData, 0, 0);
    this.renderedMapVersion = version;
  }

  private renderMarker(playerX: number, playerY: number): void {
    const ctx = this.markerCtx;
    const size = MARKER_CANVAS_SIZE;
    ctx.clearRect(0, 0, size, size);

    const nx = clamp((playerX + MAP_HALF_WORLD_SIZE) / MAP_WORLD_SIZE, 0, 1);
    const ny = clamp((playerY + MAP_HALF_WORLD_SIZE) / MAP_WORLD_SIZE, 0, 1);
    const px = nx * size;
    const py = ny * size;

    // Subtle outer halo for readability over any terrain
    ctx.beginPath();
    ctx.arc(px, py, 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 231, 99, 0.28)';
    ctx.fill();

    // Player dot (matches the yellow flower player)
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe763';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#1e1e1e';
    ctx.stroke();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    if (event.key.toLowerCase() === UI_MAP_TOGGLE_KEY.toLowerCase()) {
      event.preventDefault();
      if (!event.repeat) {
        this.toggle();
      }
    } else if (event.key === 'Escape' && this.isOpen) {
      this.close();
    }
  };
}
