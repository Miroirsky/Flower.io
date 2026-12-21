import { Mesh, MeshGeometry, Shader } from 'pixi.js';
import { MAP_GRID_SIZE, MAP_HALF_WORLD_SIZE, MAP_TILE_SIZE } from '../data/map';
import { GAME_CONFIG } from '../game/config';
import type { MapTileTexture } from './MapTileTexture';
import fragmentShader from './shaders/background.frag?raw';
import vertexShader from './shaders/background.vert?raw';

export class Background {
  public readonly view: Mesh<MeshGeometry, Shader>;
  private readonly shader: Shader;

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
        backgroundUniforms: {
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
          uBaseColor: {
            value: new Float32Array(GAME_CONFIG.background.baseColor),
            type: 'vec3<f32>',
          },
          uDarkTone: {
            value: new Float32Array(GAME_CONFIG.background.darkTone),
            type: 'vec3<f32>',
          },
          uLightTone: {
            value: new Float32Array(GAME_CONFIG.background.lightTone),
            type: 'vec3<f32>',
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

    const uniforms = this.shader.resources.backgroundUniforms.uniforms as {
      uViewportSize: Float32Array;
      uPixelsPerWorldUnit: number;
    };
    uniforms.uViewportSize[0] = width;
    uniforms.uViewportSize[1] = height;
    uniforms.uPixelsPerWorldUnit = pixelsPerWorldUnit;
  }

  public setCameraOffset(x: number, y: number): void {
    const uniforms = this.shader.resources.backgroundUniforms.uniforms as {
      uCameraOffset: Float32Array;
    };
    uniforms.uCameraOffset[0] = x;
    uniforms.uCameraOffset[1] = y;
  }

  public destroy(): void {
    this.view.destroy({ children: true, texture: false });
  }
}
