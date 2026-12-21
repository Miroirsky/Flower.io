import { BufferImageSource } from 'pixi.js';
import {
  getMapTilesVersion,
  MAP_GRID_SIZE,
  MAP_TILES,
  TILE_BUSH,
  TILE_ROCK,
} from '../data/map';

/**
 * Shared 64x64 RGBA GPU texture encoding live map tiles for both the ground shader
 * (grass / dirt / rocks) and the bush canopy overlay shader.
 *
 * R channel encoding:
 *   0   -> Grass (normal)
 *   128 -> Rock (solid wall + lighter top)
 *   255 -> Bush (dirt underneath + dark green canopy above)
 */
export class MapTileTexture {
  public readonly source: BufferImageSource;
  private readonly data: Uint8Array;
  private lastVersion = -1;

  constructor() {
    this.data = new Uint8Array(MAP_GRID_SIZE * MAP_GRID_SIZE * 4);
    this.writeTilesToBuffer();

    this.source = new BufferImageSource({
      resource: this.data,
      width: MAP_GRID_SIZE,
      height: MAP_GRID_SIZE,
      format: 'rgba8unorm',
      scaleMode: 'nearest',
      addressMode: 'clamp-to-edge',
      alphaMode: 'no-premultiply-alpha',
    });

    this.lastVersion = getMapTilesVersion();
  }

  /** Uploads updated tile data to the GPU whenever MAP_TILES has changed. */
  public syncIfNeeded(): void {
    const version = getMapTilesVersion();
    if (version === this.lastVersion) {
      return;
    }
    this.writeTilesToBuffer();
    this.source.update();
    this.lastVersion = version;
  }

  public destroy(): void {
    this.source.destroy();
  }

  private writeTilesToBuffer(): void {
    const count = MAP_GRID_SIZE * MAP_GRID_SIZE;
    for (let i = 0; i < count; i++) {
      const tile = MAP_TILES[i];
      const offset = i * 4;
      this.data[offset] =
        tile === TILE_ROCK ? 128 : tile === TILE_BUSH ? 255 : 0;
      this.data[offset + 1] = 0;
      this.data[offset + 2] = 0;
      this.data[offset + 3] = 255;
    }
  }
}
