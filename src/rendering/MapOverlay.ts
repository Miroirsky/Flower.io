import { Mesh, MeshGeometry, Shader } from 'pixi.js';
import { MAP_GRID_SIZE, MAP_HALF_WORLD_SIZE, MAP_TILE_SIZE } from '../data/map';
import type { MapTileTexture } from './MapTileTexture';
import vertexShader from './shaders/background.vert?raw';
import fragmentShader from './shaders/mapOverlay.frag?raw';

/** Radius (in world units = player diameters) of the bush reveal circle around the player. */
const BUSH_REVEAL_RADIUS_WORLD_UNITS = 4.2;
/** Smooth fade speed when entering/exiting bushes. */
const BUSH_REVEAL_LERP_SPEED = 9.0;

/**
 * Fullscreen shader overlay rendered above entities to draw dark-green bush canopies
 * and smoothly reveal the area around the player (including dirt underneath) when inside bushes.
 */
export class MapOverlay {
  public readonly view: Mesh<MeshGeometry, Shader>;
  private readonly shader: Shader;
  private revealStrength = 0;

  constructor(
    width: number,
    height: number,
    pixelsPerWorldUnit: number,
    mapTileTexture: MapTileTexture,
  ) {
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });

    this.shader = Shader.from({
      gl: {
        vertex: vertexShader,
        fragment: fragmentShader,
      },
      resources: {
        uMapTexture: mapTileTexture.source,
        overlayUniforms: {
          uViewportSize: {
            value: new Float32Array([width, height]),
            type: 'vec2<f32>',
          },
          uCameraOffset: {
            value: new Float32Array([0, 0]),
            type: 'vec2<f32>',
          },
          uPixelsPerWorldUnit: {
            value: pixelsPerWorldUnit,
            type: 'f32',
          },
          uMapGridSize: {
            value: MAP_GRID_SIZE,
            type: 'f32',
          },
          uMapTileSize: {
            value: MAP_TILE_SIZE,
            type: 'f32',
          },
          uMapHalfSize: {
            value: MAP_HALF_WORLD_SIZE,
            type: 'f32',
          },
          uPlayerWorldPos: {
            value: new Float32Array([0, 0]),
            type: 'vec2<f32>',
          },
          uRevealStrength: {
            value: 0,
            type: 'f32',
          },
          uRevealRadius: {
            value: BUSH_REVEAL_RADIUS_WORLD_UNITS,
            type: 'f32',
          },
        },
      },
    });

    this.view = new Mesh({
      geometry,
      shader: this.shader,
    });

    this.resize(width, height, pixelsPerWorldUnit);
  }

  public resize(width: number, height: number, pixelsPerWorldUnit: number): void {
    this.view.scale.set(width, height);

    const uniforms = this.shader.resources.overlayUniforms.uniforms as {
      uViewportSize: Float32Array;
      uPixelsPerWorldUnit: number;
    };
    uniforms.uViewportSize[0] = width;
    uniforms.uViewportSize[1] = height;
    uniforms.uPixelsPerWorldUnit = pixelsPerWorldUnit;
  }

  public update(
    cameraX: number,
    cameraY: number,
    playerX: number,
    playerY: number,
    playerInBush: boolean,
    deltaTime: number,
  ): void {
    const target = playerInBush ? 1 : 0;
    const t = Math.min(1, deltaTime * BUSH_REVEAL_LERP_SPEED);
    this.revealStrength += (target - this.revealStrength) * t;
    if (Math.abs(target - this.revealStrength) < 0.002) {
      this.revealStrength = target;
    }

    const uniforms = this.shader.resources.overlayUniforms.uniforms as {
      uCameraOffset: Float32Array;
      uPlayerWorldPos: Float32Array;
      uRevealStrength: number;
    };
    uniforms.uCameraOffset[0] = cameraX;
    uniforms.uCameraOffset[1] = cameraY;
    uniforms.uPlayerWorldPos[0] = playerX;
    uniforms.uPlayerWorldPos[1] = playerY;
    uniforms.uRevealStrength = this.revealStrength;
  }

  public destroy(): void {
    this.view.destroy({ children: true, texture: false });
  }
}
