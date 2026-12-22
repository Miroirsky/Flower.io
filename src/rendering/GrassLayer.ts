import { Container, Sprite, Texture } from 'pixi.js';
import grass0Url from '../../assets/Grass-0.png';
import grass1Url from '../../assets/Grass-1.png';
import grass2Url from '../../assets/Grass-2.png';
import {
  getMapTilesVersion,
  getTileAt,
  MAP_GRID_SIZE,
  MAP_HALF_WORLD_SIZE,
  MAP_TILE_SIZE,
  TILE_GRASS,
  worldToTileX,
  worldToTileY,
} from '../data/map';
import { GAME_CONFIG } from '../game/config';

const GRASS_IMAGE_URLS: readonly string[] = [grass0Url, grass1Url, grass2Url];

let cachedTextures: Texture[] | null = null;
let loadPromise: Promise<Texture[]> | null = null;

function loadImageTexture(url: string): Promise<Texture | null> {
  return new Promise<Texture | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        resolve(Texture.from(img));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Preloads assets/Grass-0.png, Grass-1.png, and Grass-2.png into shared PixiJS Textures.
 * Uses HTMLImageElement so it works identically on dev server, GitHub Pages, and standalone file:// HTML.
 */
export function preloadGrassTextures(): Promise<Texture[]> {
  if (cachedTextures) {
    return Promise.resolve(cachedTextures);
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = Promise.all(GRASS_IMAGE_URLS.map(loadImageTexture)).then(
    (loaded) => {
      cachedTextures = loaded.filter((tex): tex is Texture => tex !== null);
      return cachedTextures;
    },
  );

  return loadPromise;
}

/** Returns the cached grass textures if already loaded, or an empty array while still loading. */
export function getGrassTextures(): readonly Texture[] {
  return cachedTextures ?? [];
}

interface TileGrassData {
  readonly worldX: Float32Array;
  readonly worldY: Float32Array;
  readonly variant: Uint8Array;
  readonly worldSize: Float32Array;
  readonly flipX: Int8Array;
  readonly tint: Uint32Array;
}

/** Fast deterministic 32-bit PRNG (Mulberry32) seeded per tile so tufts stay fixed as the camera moves. */
function createTileRng(seed: number, tx: number, ty: number): () => number {
  let state =
    (seed ^ Math.imul(tx + 1, 0x9e3779b1) ^ Math.imul(ty + 1, 0x85ebca77)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Renders 50 randomly scattered grass tufts per normal grass map tile (on the 64x64 map)
 * using the 3 grass textures with a multiplicative green tint filter.
 * Uses per-tile lazy generation and a pooled Sprite layer so only visible tufts are drawn.
 */
export class GrassLayer {
  public readonly view: Container;

  private readonly seed: number;
  private readonly tileCache = new Map<number, TileGrassData>();
  private readonly spritePool: Sprite[] = [];
  private activeSpriteCount = 0;
  private lastMapVersion = -1;

  constructor() {
    this.view = new Container();
    this.seed = (Math.floor(Math.random() * 0x7fffffff) ^ 0x5f3759df) >>> 0;
    this.lastMapVersion = getMapTilesVersion();
  }

  public update(
    cameraX: number,
    cameraY: number,
    viewportWidth: number,
    viewportHeight: number,
    pixelsPerWorldUnit: number,
  ): void {
    const textures = getGrassTextures();
    if (textures.length === 0 || pixelsPerWorldUnit <= 0) {
      this.hideUnusedSprites(0);
      return;
    }

    const mapVersion = getMapTilesVersion();
    if (mapVersion !== this.lastMapVersion) {
      this.tileCache.clear();
      this.lastMapVersion = mapVersion;
    }

    const cfg = GAME_CONFIG.grass;
    const centerX = viewportWidth * 0.5;
    const centerY = viewportHeight * 0.5;
    const margin = cfg.maxWorldSize;
    const halfWorldW = centerX / pixelsPerWorldUnit + margin;
    const halfWorldH = centerY / pixelsPerWorldUnit + margin;

    const minTx = Math.max(0, worldToTileX(cameraX - halfWorldW));
    const maxTx = Math.min(MAP_GRID_SIZE - 1, worldToTileX(cameraX + halfWorldW));
    const minTy = Math.max(0, worldToTileY(cameraY - halfWorldH));
    const maxTy = Math.min(MAP_GRID_SIZE - 1, worldToTileY(cameraY + halfWorldH));

    const texCount = textures.length;
    const opacity = cfg.opacity;
    let usedCount = 0;

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (getTileAt(tx, ty) !== TILE_GRASS) {
          continue;
        }

        const tileData = this.getOrCreateTileData(tx, ty, texCount);
        const count = tileData.worldX.length;

        for (let i = 0; i < count; i++) {
          const wx = tileData.worldX[i];
          const wy = tileData.worldY[i];
          const dx = wx - cameraX;
          const dy = wy - cameraY;

          if (
            dx < -halfWorldW ||
            dx > halfWorldW ||
            dy < -halfWorldH ||
            dy > halfWorldH
          ) {
            continue;
          }

          const texture = textures[tileData.variant[i] % texCount];
          const sprite = this.acquireSprite(usedCount++, texture);

          if (sprite.texture !== texture) {
            sprite.texture = texture;
          }
          sprite.tint = tileData.tint[i];
          sprite.alpha = opacity;

          const texMaxDim = Math.max(texture.width || 1, texture.height || 1);
          const pixelScale =
            (tileData.worldSize[i] * pixelsPerWorldUnit) / texMaxDim;

          sprite.position.set(
            centerX + dx * pixelsPerWorldUnit,
            centerY + dy * pixelsPerWorldUnit,
          );
          sprite.scale.set(pixelScale * tileData.flipX[i], pixelScale);
          sprite.visible = true;
        }
      }
    }

    this.hideUnusedSprites(usedCount);
  }

  public destroy(): void {
    this.tileCache.clear();
    this.spritePool.length = 0;
    this.activeSpriteCount = 0;
    this.view.destroy({ children: true, texture: false });
  }

  private getOrCreateTileData(
    tx: number,
    ty: number,
    variantCount: number,
  ): TileGrassData {
    const key = ty * MAP_GRID_SIZE + tx;
    const cached = this.tileCache.get(key);
    if (cached) {
      return cached;
    }

    const cfg = GAME_CONFIG.grass;
    const count = cfg.countPerTile;
    const pad = cfg.nonGrassEdgePadding;

    // Keep grass cleanly off Perlin-curved rock/bush edges on neighboring non-grass tiles
    const padLeft = getTileAt(tx - 1, ty) !== TILE_GRASS ? pad : 0;
    const padRight = getTileAt(tx + 1, ty) !== TILE_GRASS ? pad : 0;
    const padTop = getTileAt(tx, ty - 1) !== TILE_GRASS ? pad : 0;
    const padBottom = getTileAt(tx, ty + 1) !== TILE_GRASS ? pad : 0;

    const minX = tx * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE + padLeft;
    const spanX = Math.max(0.1, MAP_TILE_SIZE - padLeft - padRight);
    const minY = ty * MAP_TILE_SIZE - MAP_HALF_WORLD_SIZE + padTop;
    const spanY = Math.max(0.1, MAP_TILE_SIZE - padTop - padBottom);

    const worldX = new Float32Array(count);
    const worldY = new Float32Array(count);
    const variant = new Uint8Array(count);
    const worldSize = new Float32Array(count);
    const flipX = new Int8Array(count);
    const tint = new Uint32Array(count);

    const rng = createTileRng(this.seed, tx, ty);
    const sizeRange = cfg.maxWorldSize - cfg.minWorldSize;
    const tints = cfg.tintColors;
    const tintCount = tints.length;

    for (let i = 0; i < count; i++) {
      worldX[i] = minX + rng() * spanX;
      worldY[i] = minY + rng() * spanY;
      variant[i] = Math.floor(rng() * variantCount);
      worldSize[i] = cfg.minWorldSize + rng() * sizeRange;
      flipX[i] = rng() < 0.5 ? 1 : -1;
      tint[i] = tints[Math.floor(rng() * tintCount)] ?? 0x26b56a;
    }

    const data: TileGrassData = {
      worldX,
      worldY,
      variant,
      worldSize,
      flipX,
      tint,
    };
    this.tileCache.set(key, data);
    return data;
  }

  private acquireSprite(index: number, texture: Texture): Sprite {
    let sprite = this.spritePool[index];
    if (!sprite) {
      sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      this.spritePool[index] = sprite;
      this.view.addChild(sprite);
    }
    return sprite;
  }

  private hideUnusedSprites(usedCount: number): void {
    for (let i = usedCount; i < this.activeSpriteCount; i++) {
      const sprite = this.spritePool[i];
      if (sprite) {
        sprite.visible = false;
      }
    }
    this.activeSpriteCount = usedCount;
  }
}
